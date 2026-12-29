import { AppError } from "../errors/app-error.js";
import {
  OPEN_WORK_TASK_STATUSES,
  type WorkTaskBoardRow,
  type WorkTaskRepository,
} from "../repositories/work-task.repository.js";
import type {
  WorkTaskBoard,
  WorkTaskBoardColumn,
  WorkTaskBoardCounts,
  WorkTaskBoardTask,
} from "../types/work-task.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { fromDateOnly, istanbulDayStart, todayInIstanbul } from "../utils/istanbul-date.js";
import { toPerson } from "./project.service.js";
import {
  requestLink,
  workTaskCode,
  type WorkTaskScope,
  type WorkTaskService,
  type WorkTaskViewer,
} from "./work-task.service.js";

function emptyCounts(): WorkTaskBoardCounts {
  return { open: 0, todo: 0, inProgress: 0, inReview: 0, overdue: 0, done: 0, cancelled: 0 };
}

function count(counts: WorkTaskBoardCounts, task: WorkTaskBoardTask): void {
  switch (task.status) {
    case "TODO":
      counts.todo += 1;
      break;
    case "IN_PROGRESS":
      counts.inProgress += 1;
      break;
    case "IN_REVIEW":
      counts.inReview += 1;
      break;
    case "DONE":
      counts.done += 1;
      break;
    case "CANCELLED":
      counts.cancelled += 1;
      break;
  }
  if (OPEN_WORK_TASK_STATUSES.includes(task.status)) counts.open += 1;
  if (task.isOverdue) counts.overdue += 1;
}

/** "2026-12" → sonraki ay "2027-01" */
function nextMonth(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return m === 12 ? `${year! + 1}-01` : `${year}-${String(m! + 1).padStart(2, "0")}`;
}

/**
 * Görev Dashboard: kişi panosu. Her sütun bir kişi; sütunda kişinin açık
 * görevleri ve seçilen ayda kapananları (Tamamlandı, İptal) durur.
 * - "Görev Dashboard: kendi işleri" (sayfa izni): yalnız kendi sütunu.
 * - "Görev Dashboard: ekibinin işleri": ekip yöneticisi yönettiği ekipleri görür
 *   ve aktarır; yönetici olmayan üyesi olduğu ekipleri salt okunur görür.
 * - "Bütün görevleri yönet" (tasks:manage-all) bütün ekipleri görür; ekipsiz
 *   ama görevi olan kişiler de sütun olarak gelir.
 * Kart başka sütuna sürüklenince görev o kişiye aktarılır (PATCH /work-tasks/:id).
 */
export class WorkTaskReportService {
  constructor(
    private readonly repository: WorkTaskRepository,
    private readonly tasks: WorkTaskService,
  ) {}

  async board(viewer: WorkTaskViewer, filter: { month: string; teamId?: number }): Promise<WorkTaskBoard> {
    // Atama/aktarma kapsamı (yönettiği ekipler) ve görme kapsamı (+ üyesi olduğu ekipler)
    const scope = await this.tasks.scopeOf(viewer);
    const viewScope = await this.tasks.viewScopeOf(viewer);

    if (viewScope.kind === "managed" && viewScope.memberIds.size === 0) {
      throw new AppError(
        "Görev Dashboard'da görebileceğiniz kimse yok.",
        { statusCode: HTTP_STATUS.FORBIDDEN, code: "FORBIDDEN" },
      );
    }

    const teams = await this.teamsOf(viewScope);
    const scopeIds = new Set(teams.flatMap((team) => team.memberIds));
    const team = filter.teamId ? teams.find((item) => item.id === filter.teamId) : undefined;
    // Ekip seçilmediyse: hepsini görende herkes (ekipsizler dahil), yöneticide kendi ekipleri
    const everyone = viewScope.kind === "all" && !filter.teamId;
    // Ekip seçilmediyse görebildiği herkes ("kendi işleri" izniyle kendisi de)
    const selectedIds = filter.teamId
      ? (team?.memberIds ?? [])
      : [...new Set([...scopeIds, ...(viewScope.kind === "managed" ? viewScope.memberIds : [])])];

    const rows = await this.repository.findBoardTasks(
      everyone ? null : selectedIds,
      istanbulDayStart(`${filter.month}-01`),
      istanbulDayStart(`${nextMonth(filter.month)}-01`),
    );

    const today = todayInIstanbul();
    const tasks = rows.map((row) => this.toBoardTask(viewer, scope, row, today));

    // Sütunlar: seçilen kişiler + (hepsini görende) görevi olan ekipsizler
    const columnIds = new Set(selectedIds);
    if (everyone) for (const task of tasks) columnIds.add(task.assigneeId);
    const people = await this.repository.findActivePeople([...columnIds]);

    const columns = new Map<number, WorkTaskBoardColumn>();
    for (const person of people) {
      columns.set(person.id, {
        person: toPerson(person),
        teams: teams.filter((item) => item.memberIds.includes(person.id)).map((item) => item.name),
        canReceive: this.tasks.canAssignTo(scope, person.id),
        counts: emptyCounts(),
        tasks: [],
      });
    }

    const summary = emptyCounts();
    for (const task of tasks) {
      const column = columns.get(task.assigneeId);
      if (!column) continue; // pasif kişi
      column.tasks.push(task);
      count(column.counts, task);
      count(summary, task);
    }

    const name = (column: WorkTaskBoardColumn) => `${column.person.firstName} ${column.person.lastName}`;

    return {
      month: filter.month,
      today,
      scope: viewScope.kind,
      teams: teams.map(({ id, name: teamName }) => ({ id, name: teamName })),
      summary,
      // En çok geciken, sonra en çok açık işi olan önde
      columns: [...columns.values()].sort(
        (a, b) =>
          b.counts.overdue - a.counts.overdue ||
          b.counts.open - a.counts.open ||
          name(a).localeCompare(name(b), "tr"),
      ),
    };
  }

  private async teamsOf(scope: WorkTaskScope) {
    if (scope.kind === "managed") return scope.teams;
    return (await this.repository.findAllTeams()).map((team) => ({
      id: team.id,
      name: team.name,
      memberIds: team.members.map((member) => member.userId),
    }));
  }

  private toBoardTask(
    viewer: WorkTaskViewer,
    scope: WorkTaskScope,
    row: WorkTaskBoardRow,
    today: string,
  ): WorkTaskBoardTask {
    const dueDate = row.dueDate ? fromDateOnly(row.dueDate) : null;
    const open = OPEN_WORK_TASK_STATUSES.includes(row.status);

    return {
      id: row.id,
      code: workTaskCode(row.id),
      title: row.title,
      status: row.status,
      priority: row.priority,
      assigneeId: row.assigneeId,
      createdBy: row.createdBy,
      project: row.project,
      request: requestLink(row.request),
      dueDate,
      isOverdue: open && dueDate !== null && dueDate < today,
      createdAt: row.createdAt.toISOString(),
      closedAt: row.closedAt?.toISOString() ?? null,
      commentCount: row._count.comments,
      attachmentCount: row._count.attachments,
      // Talepten gelen görev sürüklenince talep de yönlendirilir: talebi yönlendirebilen sürükler
      canMove:
        open &&
        this.tasks.canEditTask(viewer, scope, row) &&
        (row.requestId === null || this.tasks.canReassignRequest(viewer, row.assigneeId)),
    };
  }
}
