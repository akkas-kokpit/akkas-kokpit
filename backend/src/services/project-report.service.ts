import { AppError } from "../errors/app-error.js";
import type { Prisma, TaskStatus } from "../generated/prisma/client.js";
import {
  OPEN_TASK_STATUSES,
  type ProjectRepository,
} from "../repositories/project.repository.js";
import type {
  ProjectPerson,
  ProjectReport,
  ReportCounts,
  ReportTask,
} from "../types/project.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { fromDateOnly, todayInIstanbul } from "../utils/istanbul-date.js";
import { toPerson } from "./project.service.js";

export type ProjectReportFilter = {
  /** "2026-12" */
  month: string;
  projectId?: number;
  teamId?: number;
  userId?: number;
};

const istanbulDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" });

function emptyCounts(): ReportCounts {
  return {
    open: 0,
    todo: 0,
    inProgress: 0,
    inReview: 0,
    overdue: 0,
    completed: 0,
    completedOnTime: 0,
    completedWithDue: 0,
    dueInMonth: 0,
  };
}

type ReportRow = Awaited<ReturnType<ProjectRepository["findReportTasks"]>>[number];

/** Bir görevi sayaçlara ekler */
function count(counts: ReportCounts, task: ReportTask, month: string, today: string): void {
  const open = OPEN_TASK_STATUSES.includes(task.status);
  if (open) {
    counts.open += 1;
    if (task.status === "TODO") counts.todo += 1;
    if (task.status === "IN_PROGRESS") counts.inProgress += 1;
    if (task.status === "IN_REVIEW") counts.inReview += 1;
    if (task.dueDate && task.dueDate < today) counts.overdue += 1;
  }
  if (task.dueDate?.startsWith(month)) counts.dueInMonth += 1;
  if (task.status === "DONE" && task.completedOn?.startsWith(month)) {
    counts.completed += 1;
    if (task.dueDate) {
      counts.completedWithDue += 1;
      if (task.completedOn <= task.dueDate) counts.completedOnTime += 1;
    }
  }
}

/**
 * Proje raporu ("Proje raporu" izni): bütün aktif projelerdeki görevlerin
 * kişi ve proje bazında durumu, seçilen ayın görev takvimi. Yalnızca okur.
 *
 * Tanımlar:
 * - Açık: Yapılacak, Devam ediyor, İncelemede
 * - Geciken: açık ve son tarihi bugünden önce
 * - Ayda tamamlanan: durumu Tamamlandı ve kapanış günü seçilen ayda
 * - Zamanında: kapanış günü son tarihe eşit ya da önce (son tarihi olmayanlar oranda sayılmaz)
 * - Takvim hücresi: o kişinin son tarihi o gün olan görevleri
 */
export class ProjectReportService {
  constructor(private readonly repository: ProjectRepository) {}

  async report(filter: ProjectReportFilter): Promise<ProjectReport> {
    const today = todayInIstanbul();
    const [projects, teams, people] = await this.repository.findReportFilters();

    const team = filter.teamId ? teams.find((item) => item.id === filter.teamId) : undefined;
    if (filter.teamId && !team) {
      throw new AppError("Ekip bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "TEAM_NOT_FOUND" });
    }
    const teamUserIds = team ? [team.managerId, ...team.members.map((item) => item.userId)] : null;

    // Arşivdeki projeler yalnızca açıkça seçilirse rapora girer
    const where: Prisma.TaskWhereInput = {
      project: filter.projectId ? { id: filter.projectId } : { status: "ACTIVE" },
      ...(filter.userId
        ? { assigneeId: filter.userId }
        : teamUserIds
          ? { assigneeId: { in: teamUserIds } }
          : {}),
    };

    const rows = await this.repository.findReportTasks(where);
    const tasks = rows.map((row) => ({ row, task: toReportTask(row, today) }));

    // Özet
    const summary = { ...emptyCounts(), unassignedOpen: 0 };
    for (const { row, task } of tasks) {
      count(summary, task, filter.month, today);
      if (row.assigneeId === null && OPEN_TASK_STATUSES.includes(task.status)) summary.unassignedOpen += 1;
    }

    // Kişiler: görevi olanlar; ekip seçiliyse görevi olmayan ekip üyeleri de
    const personRows = new Map<number, ProjectReport["people"][number]>();
    const ensurePerson = (person: ProjectPerson) => {
      let item = personRows.get(person.id);
      if (!item) {
        item = { ...emptyCounts(), person, days: {} };
        personRows.set(person.id, item);
      }
      return item;
    };

    if (teamUserIds && !filter.userId) {
      for (const person of people) if (teamUserIds.includes(person.id)) ensurePerson(toPerson(person));
    }

    for (const { row, task } of tasks) {
      if (!row.assignee) continue;
      const item = ensurePerson(toPerson(row.assignee));
      count(item, task, filter.month, today);
      if (task.dueDate?.startsWith(filter.month)) {
        (item.days[task.dueDate] ??= []).push(task);
      }
    }

    // Projeler
    const projectRows = new Map<number, ProjectReport["projects"][number]>();
    for (const { row, task } of tasks) {
      let item = projectRows.get(row.projectId);
      if (!item) {
        const project = projects.find((p) => p.id === row.projectId);
        item = {
          ...emptyCounts(),
          id: row.projectId,
          key: project?.key ?? row.project.key,
          name: project?.name ?? row.project.key,
          progress: 0,
          lastActivityAt: null,
        };
        projectRows.set(row.projectId, item);
      }
      count(item, task, filter.month, today);
      const activity = row.lastActivityAt.toISOString();
      if (!item.lastActivityAt || activity > item.lastActivityAt) item.lastActivityAt = activity;
    }

    // İlerleme: kapanan / (toplam - iptal)
    for (const item of projectRows.values()) {
      const scoped = tasks.filter(({ row }) => row.projectId === item.id && row.status !== "CANCELLED");
      const done = scoped.filter(({ row }) => row.status === "DONE").length;
      item.progress = scoped.length === 0 ? 0 : Math.round((done / scoped.length) * 100);
    }

    const byName = (a: ProjectPerson, b: ProjectPerson) =>
      `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "tr");

    return {
      month: filter.month,
      today,
      filters: {
        projects: projects.map(({ id, key, name }) => ({ id, key, name })),
        teams: teams.map(({ id, name }) => ({ id, name })),
        people: people.map(toPerson),
      },
      summary,
      people: [...personRows.values()].sort(
        (a, b) => b.overdue - a.overdue || b.open - a.open || byName(a.person, b.person),
      ),
      projects: [...projectRows.values()].sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name, "tr")),
    };
  }
}

function toReportTask(row: ReportRow, today: string): ReportTask {
  const dueDate = row.dueDate ? fromDateOnly(row.dueDate) : null;
  const open = OPEN_TASK_STATUSES.includes(row.status as TaskStatus);
  return {
    id: row.id,
    projectId: row.projectId,
    code: `${row.project.key}-${row.number}`,
    title: row.title,
    status: row.status,
    priority: row.priority,
    dueDate,
    isOverdue: open && dueDate !== null && dueDate < today,
    completedOn: row.completedAt ? istanbulDay.format(row.completedAt) : null,
  };
}
