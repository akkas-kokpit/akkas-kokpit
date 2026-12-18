import { prisma } from "../config/env.js";
import type { Permission } from "../constants/permissions.js";
import type {
  Prisma,
  ProjectMemberRole,
  TaskEventType,
  TaskStatus,
} from "../generated/prisma/client.js";
import {
  collectPermissions,
  PERMISSION_SOURCES,
} from "../utils/effective-permissions.js";

/** Kişi bilgisi: ad, unvan ve şirket (kişi kartından) */
export const projectPersonSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  isActive: true,
  profile: {
    select: {
      extension: true,
      jobTitle: { select: { nameTr: true } },
      company: { select: { name: true } },
    },
  },
} satisfies Prisma.UserSelect;

export type ProjectPersonRow = Prisma.UserGetPayload<{
  select: typeof projectPersonSelect;
}>;

const smallPersonSelect = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;

export const OPEN_TASK_STATUSES: TaskStatus[] = ["TODO", "IN_PROGRESS", "IN_REVIEW"];

/* ---------------- Yetki için üyelik bilgisi ---------------- */

/** Projenin üyelik bilgisi: tek tek eklenenler ve ekiplerin güncel üyeleri */
const accessSelect = {
  id: true,
  key: true,
  name: true,
  status: true,
  members: { select: { userId: true, role: true } },
  teams: { select: { team: { select: { members: { select: { userId: true } } } } } },
} satisfies Prisma.ProjectSelect;

export type ProjectAccessRow = Prisma.ProjectGetPayload<{ select: typeof accessSelect }>;

/* ---------------- Proje ---------------- */

const projectListInclude = {
  members: { select: { userId: true, role: true } },
  teams: { select: { team: { select: { members: { select: { userId: true } } } } } },
  tasks: { select: { status: true, assigneeId: true } },
} satisfies Prisma.ProjectInclude;

export type ProjectListRow = Prisma.ProjectGetPayload<{
  include: typeof projectListInclude;
}>;

const projectDetailInclude = {
  createdBy: { select: smallPersonSelect },
  members: {
    select: { userId: true, role: true, user: { select: projectPersonSelect } },
  },
  teams: {
    select: {
      team: {
        select: {
          id: true,
          name: true,
          // userId: yetki kontrolü (roleIn) ekip üyeliğine buradan bakar
          members: { select: { userId: true, user: { select: projectPersonSelect } } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  },
  labels: { select: { id: true, name: true, color: true }, orderBy: { name: "asc" } },
  tasks: { select: { status: true, assigneeId: true } },
} satisfies Prisma.ProjectInclude;

export type ProjectDetailRow = Prisma.ProjectGetPayload<{
  include: typeof projectDetailInclude;
}>;

/* ---------------- Görev ---------------- */

function taskListInclude(viewerId: number) {
  return {
    project: { select: { id: true, key: true, name: true, status: true } },
    reporter: { select: projectPersonSelect },
    assignee: { select: projectPersonSelect },
    labels: { select: { label: { select: { id: true, name: true, color: true } } } },
    views: { where: { userId: viewerId }, select: { seenAt: true } },
    parent: { select: { id: true, number: true } },
    subtasks: { select: { status: true } },
    _count: { select: { comments: true, attachments: true } },
  } satisfies Prisma.TaskInclude;
}

export type TaskListRow = Prisma.TaskGetPayload<{
  include: ReturnType<typeof taskListInclude>;
}>;

function taskDetailInclude(viewerId: number) {
  return {
    ...taskListInclude(viewerId),
    attachments: {
      include: { uploadedBy: { select: smallPersonSelect } },
      orderBy: { createdAt: "asc" },
    },
    comments: {
      include: { author: { select: smallPersonSelect } },
      orderBy: { createdAt: "asc" },
    },
    events: {
      include: { actor: { select: smallPersonSelect } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    },
  } satisfies Prisma.TaskInclude;
}

export type TaskDetailRow = Prisma.TaskGetPayload<{
  include: ReturnType<typeof taskDetailInclude>;
}>;

/** Görev üzerinde yetki kontrolü için hafif sorgu */
const taskAccessSelect = {
  id: true,
  projectId: true,
  parentId: true,
  number: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  reporterId: true,
  assigneeId: true,
  startDate: true,
  dueDate: true,
  position: true,
  labels: { select: { labelId: true } },
  project: { select: accessSelect },
} satisfies Prisma.TaskSelect;

export type TaskAccessRow = Prisma.TaskGetPayload<{ select: typeof taskAccessSelect }>;

/** Bildirim e-postası için */
const taskNotificationInclude = {
  project: {
    select: {
      id: true,
      key: true,
      name: true,
      members: { where: { role: "MANAGER" }, select: { user: { select: projectPersonSelect } } },
    },
  },
  reporter: { select: projectPersonSelect },
  assignee: { select: projectPersonSelect },
  comments: { select: { author: { select: projectPersonSelect } } },
} satisfies Prisma.TaskInclude;

export type TaskNotificationRow = Prisma.TaskGetPayload<{
  include: typeof taskNotificationInclude;
}>;

export type TaskEventInput = {
  type: TaskEventType;
  actorId: number | null;
  fromValue?: string | null;
  toValue?: string | null;
};

/** Panoda iki görev arasındaki aralık */
export const POSITION_STEP = 1024;

export class ProjectRepository {
  /* ---------------- Görünürlük ---------------- */

  /** Kişinin görebildiği projeler: yönetici (projects:admin) hepsini, diğerleri üyesi olduklarını */
  visibleProjectsWhere(viewerId: number, canAdmin: boolean): Prisma.ProjectWhereInput {
    if (canAdmin) return {};

    return {
      OR: [
        { members: { some: { userId: viewerId } } },
        { teams: { some: { team: { members: { some: { userId: viewerId } } } } } },
      ],
    };
  }

  /* ---------------- Proje okuma ---------------- */

  findProjects(where: Prisma.ProjectWhereInput): Promise<ProjectListRow[]> {
    return prisma.project.findMany({
      where,
      include: projectListInclude,
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    });
  }

  findProjectDetail(id: number): Promise<ProjectDetailRow | null> {
    return prisma.project.findUnique({ where: { id }, include: projectDetailInclude });
  }

  findProjectAccess(id: number): Promise<ProjectAccessRow | null> {
    return prisma.project.findUnique({ where: { id }, select: accessSelect });
  }

  findProjectByKey(key: string) {
    return prisma.project.findUnique({ where: { key }, select: { id: true } });
  }

  /* ---------------- Proje yazma ---------------- */

  createProject(input: {
    key: string;
    name: string;
    description: string | null;
    createdById: number;
    memberIds: number[];
    teamIds: number[];
  }) {
    return prisma.project.create({
      data: {
        key: input.key,
        name: input.name,
        description: input.description,
        createdById: input.createdById,
        members: {
          create: [
            { userId: input.createdById, role: "MANAGER" },
            ...input.memberIds
              .filter((userId) => userId !== input.createdById)
              .map((userId) => ({ userId, role: "MEMBER" as const })),
          ],
        },
        teams: { create: input.teamIds.map((teamId) => ({ teamId })) },
      },
      select: { id: true },
    });
  }

  updateProject(id: number, data: Prisma.ProjectUncheckedUpdateInput) {
    return prisma.project.update({ where: { id }, data });
  }

  upsertMember(projectId: number, userId: number, role: ProjectMemberRole) {
    return prisma.projectMember.upsert({
      where: { projectId_userId: { projectId, userId } },
      create: { projectId, userId, role },
      update: { role },
    });
  }

  removeMember(projectId: number, userId: number) {
    return prisma.projectMember.deleteMany({ where: { projectId, userId } });
  }

  addTeam(projectId: number, teamId: number) {
    return prisma.projectTeam.upsert({
      where: { projectId_teamId: { projectId, teamId } },
      create: { projectId, teamId },
      update: {},
    });
  }

  removeTeam(projectId: number, teamId: number) {
    return prisma.projectTeam.deleteMany({ where: { projectId, teamId } });
  }

  /* ---------------- Etiketler ---------------- */

  findLabel(id: number) {
    return prisma.projectLabel.findUnique({
      where: { id },
      select: { id: true, projectId: true, name: true },
    });
  }

  findLabelByName(projectId: number, name: string) {
    return prisma.projectLabel.findFirst({
      where: { projectId, name: { equals: name, mode: "insensitive" } },
      select: { id: true },
    });
  }

  countLabelsIn(projectId: number, ids: number[]): Promise<number> {
    return prisma.projectLabel.count({ where: { projectId, id: { in: ids } } });
  }

  createLabel(projectId: number, name: string, color: string) {
    return prisma.projectLabel.create({ data: { projectId, name, color } });
  }

  updateLabel(id: number, name: string, color: string) {
    return prisma.projectLabel.update({ where: { id }, data: { name, color } });
  }

  deleteLabel(id: number) {
    return prisma.projectLabel.delete({ where: { id } });
  }

  /* ---------------- Görev okuma ---------------- */

  findTasks(viewerId: number, where: Prisma.TaskWhereInput): Promise<TaskListRow[]> {
    return prisma.task.findMany({
      where,
      include: taskListInclude(viewerId),
      orderBy: [{ position: "asc" }, { id: "asc" }],
    });
  }

  findTaskDetail(id: number, viewerId: number): Promise<TaskDetailRow | null> {
    return prisma.task.findUnique({ where: { id }, include: taskDetailInclude(viewerId) });
  }

  findTaskAccess(id: number): Promise<TaskAccessRow | null> {
    return prisma.task.findUnique({ where: { id }, select: taskAccessSelect });
  }

  findTaskForNotification(id: number): Promise<TaskNotificationRow | null> {
    return prisma.task.findUnique({ where: { id }, include: taskNotificationInclude });
  }

  /** Görevi açan kişi görevi gördü sayılır */
  markSeen(taskId: number, userId: number) {
    return prisma.taskView.upsert({
      where: { taskId_userId: { taskId, userId } },
      create: { taskId, userId },
      update: { seenAt: new Date() },
    });
  }

  /** Görmediğim hareketi olan açık görevlerim (bana atanmış ya da açtığım) */
  findWatchedOpenTasks(viewerId: number, projectWhere: Prisma.ProjectWhereInput) {
    return prisma.task.findMany({
      where: {
        status: { in: OPEN_TASK_STATUSES },
        project: { AND: [projectWhere, { status: "ACTIVE" }] },
        OR: [{ assigneeId: viewerId }, { reporterId: viewerId }],
      },
      select: {
        assigneeId: true,
        lastActivityAt: true,
        lastActivityById: true,
        views: { where: { userId: viewerId }, select: { seenAt: true } },
      },
    });
  }

  /* ---------------- Görev yazma ---------------- */

  /** Sütundaki görevlerin sırası (taşınan görev hariç) */
  findColumn(projectId: number, status: TaskStatus, excludeTaskId?: number) {
    return prisma.task.findMany({
      where: { projectId, status, ...(excludeTaskId ? { id: { not: excludeTaskId } } : {}) },
      select: { id: true, position: true },
      orderBy: [{ position: "asc" }, { id: "asc" }],
    });
  }

  /** Sütundaki sıraları baştan dağıtır (aralık çok daraldığında) */
  async renumberColumn(projectId: number, status: TaskStatus): Promise<void> {
    const column = await this.findColumn(projectId, status);
    await prisma.$transaction(
      column.map((task, index) =>
        prisma.task.update({
          where: { id: task.id },
          data: { position: (index + 1) * POSITION_STEP },
        }),
      ),
    );
  }

  /** Görev numarası projeden alınır; görev, etiketleri ve ilk hareketleri tek işlemde yazılır */
  createTask(input: {
    projectId: number;
    title: string;
    description: string;
    status: TaskStatus;
    priority: Prisma.TaskUncheckedCreateInput["priority"];
    reporterId: number;
    assigneeId: number | null;
    startDate: Date | null;
    dueDate: Date | null;
    labelIds: number[];
    /** Alt görevse üst görev ve kodu (üst göreve hareket yazılır) */
    parent: { id: number; code: string } | null;
  }) {
    return prisma.$transaction(async (tx) => {
      const project = await tx.project.update({
        where: { id: input.projectId },
        data: { taskSeq: { increment: 1 } },
        select: { taskSeq: true },
      });

      const last = await tx.task.findFirst({
        where: { projectId: input.projectId, status: input.status },
        orderBy: { position: "desc" },
        select: { position: true },
      });

      const now = new Date();
      const done = input.status === "DONE" || input.status === "CANCELLED";

      const task = await tx.task.create({
        data: {
          projectId: input.projectId,
          parentId: input.parent?.id ?? null,
          number: project.taskSeq,
          title: input.title,
          description: input.description,
          status: input.status,
          priority: input.priority,
          reporterId: input.reporterId,
          assigneeId: input.assigneeId,
          startDate: input.startDate,
          dueDate: input.dueDate,
          position: (last?.position ?? 0) + POSITION_STEP,
          completedAt: done ? now : null,
          lastActivityAt: now,
          lastActivityById: input.reporterId,
          labels: { create: input.labelIds.map((labelId) => ({ labelId })) },
          // Açan kişi görevi görmüş sayılır
          views: { create: { userId: input.reporterId, seenAt: now } },
        },
        select: { id: true },
      });

      await tx.taskEvent.create({
        data: { taskId: task.id, actorId: input.reporterId, type: "CREATED" },
      });

      if (input.assigneeId) {
        await tx.taskEvent.create({
          data: {
            taskId: task.id,
            actorId: input.reporterId,
            type: "ASSIGNED",
            toValue: String(input.assigneeId),
          },
        });
      }

      // Üst göreve "alt görev eklendi" hareketi
      if (input.parent) {
        const projectKey = await tx.project.findUniqueOrThrow({
          where: { id: input.projectId },
          select: { key: true },
        });
        await tx.taskEvent.create({
          data: {
            taskId: input.parent.id,
            actorId: input.reporterId,
            type: "SUBTASK_ADDED",
            toValue: `${projectKey.key}-${project.taskSeq}`,
          },
        });
        await tx.task.update({
          where: { id: input.parent.id },
          data: { lastActivityAt: now, lastActivityById: input.reporterId },
        });
      }

      await tx.project.update({ where: { id: input.projectId }, data: { updatedAt: now } });

      return task;
    });
  }

  /** Görevi günceller; hareketleri ve (verildiyse) etiketleri aynı işlemde yazar */
  updateTask(
    id: number,
    actorId: number,
    data: Prisma.TaskUncheckedUpdateInput,
    events: TaskEventInput[],
    labelIds?: number[],
  ) {
    return prisma.$transaction(async (tx) => {
      const now = new Date();
      const task = await tx.task.update({
        where: { id },
        data: { ...data, lastActivityAt: now, lastActivityById: actorId },
        select: { projectId: true },
      });

      if (labelIds) {
        await tx.taskLabel.deleteMany({ where: { taskId: id } });
        if (labelIds.length > 0) {
          await tx.taskLabel.createMany({
            data: labelIds.map((labelId) => ({ taskId: id, labelId })),
          });
        }
      }

      for (const event of events) {
        await tx.taskEvent.create({
          data: {
            taskId: id,
            actorId: event.actorId,
            type: event.type,
            fromValue: event.fromValue ?? null,
            toValue: event.toValue ?? null,
          },
        });
      }

      // İşlemi yapan kişi görevi görmüş sayılır
      await tx.taskView.upsert({
        where: { taskId_userId: { taskId: id, userId: actorId } },
        create: { taskId: id, userId: actorId, seenAt: now },
        update: { seenAt: now },
      });

      await tx.project.update({ where: { id: task.projectId }, data: { updatedAt: now } });
    });
  }

  /** Yalnızca panodaki sırayı değiştirir (hareket ve bildirim yok) */
  setPosition(id: number, position: number) {
    return prisma.task.update({ where: { id }, data: { position } });
  }

  deleteTask(id: number) {
    return prisma.task.delete({ where: { id } });
  }

  addComment(taskId: number, authorId: number, body: string) {
    const now = new Date();
    return prisma.$transaction([
      prisma.taskComment.create({ data: { taskId, authorId, body, createdAt: now } }),
      prisma.task.update({
        where: { id: taskId },
        data: { lastActivityAt: now, lastActivityById: authorId },
      }),
      prisma.taskView.upsert({
        where: { taskId_userId: { taskId, userId: authorId } },
        create: { taskId, userId: authorId, seenAt: now },
        update: { seenAt: now },
      }),
    ]);
  }

  findComment(id: number) {
    return prisma.taskComment.findUnique({
      where: { id },
      select: { id: true, taskId: true, authorId: true },
    });
  }

  deleteComment(id: number) {
    return prisma.taskComment.delete({ where: { id } });
  }

  /* ---------------- Alt görevler ---------------- */

  /** Üst görev zinciri: en üstten doğrudan üst göreve */
  async findAncestors(taskId: number) {
    const chain: { id: number; number: number; title: string }[] = [];
    const seen = new Set<number>([taskId]);
    let current = await prisma.task.findUnique({ where: { id: taskId }, select: { parentId: true } });

    while (current?.parentId && !seen.has(current.parentId)) {
      seen.add(current.parentId);
      const parent = await prisma.task.findUnique({
        where: { id: current.parentId },
        select: { id: true, number: true, title: true, parentId: true },
      });
      if (!parent) break;
      chain.unshift({ id: parent.id, number: parent.number, title: parent.title });
      current = parent;
    }

    return chain;
  }

  /** Bütün seviyelerdeki alt görevlerin id'leri */
  async findDescendantIds(taskId: number): Promise<number[]> {
    const result: number[] = [];
    let level = [taskId];

    while (level.length > 0) {
      const children = await prisma.task.findMany({
        where: { parentId: { in: level } },
        select: { id: true },
      });
      level = children.map((child) => child.id).filter((id) => !result.includes(id));
      result.push(...level);
    }

    return result;
  }

  /** Görevlerin dosyaları (silmeden önce diskteki dosyaları temizlemek için) */
  findStoredFiles(taskIds: number[]) {
    return prisma.taskAttachment.findMany({
      where: { taskId: { in: taskIds } },
      select: { storedName: true },
    });
  }

  /* ---------------- Dosyalar ---------------- */

  countAttachments(taskId: number): Promise<number> {
    return prisma.taskAttachment.count({ where: { taskId } });
  }

  createAttachment(data: Prisma.TaskAttachmentUncheckedCreateInput) {
    return prisma.$transaction(async (tx) => {
      const now = new Date();
      const attachment = await tx.taskAttachment.create({ data });
      await tx.taskEvent.create({
        data: {
          taskId: data.taskId,
          actorId: data.uploadedById,
          type: "ATTACHMENT_ADDED",
          toValue: data.fileName,
        },
      });
      await tx.task.update({
        where: { id: data.taskId },
        data: { lastActivityAt: now, lastActivityById: data.uploadedById },
      });
      return attachment;
    });
  }

  findAttachment(id: number) {
    return prisma.taskAttachment.findUnique({
      where: { id },
      include: {
        task: {
          select: {
            id: true,
            number: true,
            title: true,
            reporterId: true,
            project: { select: accessSelect },
          },
        },
      },
    });
  }

  deleteAttachment(id: number, taskId: number, fileName: string, actorId: number) {
    return prisma.$transaction([
      prisma.taskAttachment.delete({ where: { id } }),
      prisma.taskEvent.create({
        data: { taskId, actorId, type: "ATTACHMENT_REMOVED", fromValue: fileName },
      }),
    ]);
  }

  /* ---------------- Kişiler ve ekipler ---------------- */

  findActivePeople(): Promise<ProjectPersonRow[]> {
    return prisma.user.findMany({
      where: { isActive: true },
      select: projectPersonSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  countActivePeople(ids: number[]): Promise<number> {
    return prisma.user.count({ where: { id: { in: ids }, isActive: true } });
  }

  findTeams() {
    return prisma.team.findMany({
      select: { id: true, name: true, _count: { select: { members: true } } },
      orderBy: { name: "asc" },
    });
  }

  countTeams(ids: number[]): Promise<number> {
    return prisma.team.count({ where: { id: { in: ids } } });
  }

  /** Denetim kaydı için kişinin adı soyadı (kayıt yoksa null) */
  async findUserName(id: number): Promise<string | null> {
    const user = await prisma.user.findUnique({
      where: { id },
      select: { firstName: true, lastName: true },
    });
    return user ? `${user.firstName} ${user.lastName}` : null;
  }

  /** Denetim kaydı için ekibin adı (ekip tablosu yalnızca okunur) */
  async findTeamName(id: number): Promise<string | null> {
    const team = await prisma.team.findUnique({ where: { id }, select: { name: true } });
    return team?.name ?? null;
  }

  /** "Projeye eklendiniz" e-postası için */
  findMemberNotification(projectId: number, userId: number, actorId: number) {
    return Promise.all([
      prisma.project.findUnique({
        where: { id: projectId },
        select: { id: true, key: true, name: true, description: true },
      }),
      prisma.user.findFirst({ where: { id: userId, isActive: true }, select: projectPersonSelect }),
      prisma.user.findUnique({ where: { id: actorId }, select: smallPersonSelect }),
    ]);
  }

  /* ---------------- Hatırlatmalar ---------------- */

  /** Son tarihi bugün olan, henüz hatırlatılmamış açık görevler */
  findDueToday(today: Date) {
    return prisma.task.findMany({
      where: {
        status: { in: OPEN_TASK_STATUSES },
        project: { status: "ACTIVE" },
        dueSoonMailedAt: null,
        dueDate: today,
      },
      select: { id: true },
    });
  }

  /** Son tarihi geçmiş, henüz bildirilmemiş açık görevler */
  findNewlyOverdue(today: Date) {
    return prisma.task.findMany({
      where: {
        status: { in: OPEN_TASK_STATUSES },
        project: { status: "ACTIVE" },
        overdueMailedAt: null,
        dueDate: { lt: today },
      },
      select: { id: true },
    });
  }

  /**
   * Hatırlatmayı "gönderildi" olarak işaretler. Birden fazla sunucu çalışıyorsa
   * yalnızca biri işaretleyebilir (true döner); aynı e-posta iki kez gitmez.
   */
  async claimReminder(id: number, field: "dueSoonMailedAt" | "overdueMailedAt"): Promise<boolean> {
    const result = await prisma.task.updateMany({
      where: { id, [field]: null },
      data: { [field]: new Date() },
    });
    return result.count === 1;
  }

  /* ---------------- Proje raporu ---------------- */

  /** Rapordaki görevler: kişi ve proje bilgisiyle (yalnızca okunur) */
  findReportTasks(where: Prisma.TaskWhereInput) {
    return prisma.task.findMany({
      where,
      select: {
        id: true,
        projectId: true,
        number: true,
        title: true,
        status: true,
        priority: true,
        assigneeId: true,
        dueDate: true,
        completedAt: true,
        lastActivityAt: true,
        project: { select: { key: true } },
        assignee: { select: projectPersonSelect },
      },
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    });
  }

  /** Rapor süzgeçleri: projeler, ekipler (üyeleriyle) ve aktif kişiler. Ekip tabloları yalnızca okunur. */
  findReportFilters() {
    return Promise.all([
      prisma.project.findMany({
        select: { id: true, key: true, name: true, status: true },
        orderBy: [{ status: "asc" }, { name: "asc" }],
      }),
      prisma.team.findMany({
        select: { id: true, name: true, managerId: true, members: { select: { userId: true } } },
        orderBy: { name: "asc" },
      }),
      this.findActivePeople(),
    ]);
  }

  /** Dosya bağlantısını açan kişinin güncel izinleri (oturum başlığı olmadığı için) */
  async findPermissions(userId: number): Promise<Permission[]> {
    const user = await prisma.user.findFirst({
      where: { id: userId, isActive: true },
      select: PERMISSION_SOURCES,
    });
    return user ? collectPermissions(user) : [];
  }
}

/** Kişinin projedeki rolü: tek tek eklendiyse kendi rolü, ekipten geliyorsa üye, değilse null */
export function roleIn(
  project: Pick<ProjectAccessRow, "members" | "teams">,
  userId: number,
): ProjectMemberRole | null {
  const direct = project.members.find((member) => member.userId === userId);
  if (direct) return direct.role;

  const viaTeam = project.teams.some((item) =>
    item.team.members.some((member) => member.userId === userId),
  );
  return viaTeam ? "MEMBER" : null;
}
