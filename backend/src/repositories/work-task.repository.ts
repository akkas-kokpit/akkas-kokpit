import { prisma } from "../config/env.js";
import type { Prisma, TaskEventType, TaskStatus } from "../generated/prisma/client.js";
import { projectPersonSelect } from "./project.repository.js";

const smallPersonSelect = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;

/** Bildirim için kişi: e-posta ve aktiflik */
const recipientSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  isActive: true,
} satisfies Prisma.UserSelect;

export const OPEN_WORK_TASK_STATUSES: TaskStatus[] = ["TODO", "IN_PROGRESS", "IN_REVIEW"];

const projectSelect = { id: true, key: true, name: true } satisfies Prisma.ProjectSelect;

/** Talepten oluşan görevde talep numarası için */
const requestLinkSelect = { id: true, createdAt: true } satisfies Prisma.RequestSelect;

export type WorkTaskEventInput = {
  type: TaskEventType;
  fromValue?: string | null;
  toValue?: string | null;
};

const listInclude = (viewerId: number) =>
  ({
    assignee: { select: projectPersonSelect },
    createdBy: { select: projectPersonSelect },
    project: { select: projectSelect },
    request: { select: requestLinkSelect },
    _count: { select: { comments: true, attachments: true } },
    views: { where: { userId: viewerId }, select: { seenAt: true } },
  }) satisfies Prisma.WorkTaskInclude;

export type WorkTaskListRow = Prisma.WorkTaskGetPayload<{
  include: ReturnType<typeof listInclude>;
}>;

const detailInclude = (viewerId: number) =>
  ({
    ...listInclude(viewerId),
    comments: {
      orderBy: { createdAt: "asc" },
      include: { author: { select: smallPersonSelect } },
    },
    attachments: {
      orderBy: { createdAt: "asc" },
      include: { uploadedBy: { select: smallPersonSelect } },
    },
    events: {
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { actor: { select: smallPersonSelect } },
    },
  }) satisfies Prisma.WorkTaskInclude;

export type WorkTaskDetailRow = Prisma.WorkTaskGetPayload<{
  include: ReturnType<typeof detailInclude>;
}>;

/** Yetki kontrolü için görevin taraflarının bilgisi */
const accessSelect = {
  id: true,
  title: true,
  status: true,
  assigneeId: true,
  createdById: true,
  dueDate: true,
  priority: true,
  description: true,
  projectId: true,
  requestId: true,
} satisfies Prisma.WorkTaskSelect;

export type WorkTaskAccessRow = Prisma.WorkTaskGetPayload<{ select: typeof accessSelect }>;

const notificationSelect = {
  id: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  dueDate: true,
  assignee: { select: recipientSelect },
  createdBy: { select: recipientSelect },
} satisfies Prisma.WorkTaskSelect;

export type WorkTaskNotificationRow = Prisma.WorkTaskGetPayload<{
  select: typeof notificationSelect;
}>;

const boardSelect = {
  id: true,
  title: true,
  status: true,
  priority: true,
  assigneeId: true,
  createdById: true,
  dueDate: true,
  createdAt: true,
  closedAt: true,
  requestId: true,
  request: { select: requestLinkSelect },
  createdBy: { select: smallPersonSelect },
  project: { select: projectSelect },
  _count: { select: { comments: true, attachments: true } },
} satisfies Prisma.WorkTaskSelect;

export type WorkTaskBoardRow = Prisma.WorkTaskGetPayload<{ select: typeof boardSelect }>;

export class WorkTaskRepository {
  /* ---------------- Ekipler ve kişiler ---------------- */

  /** Kişinin yönettiği ekipler ve bu ekiplerin üyeleri (yöneticinin kapsamı) */
  findManagedTeams(managerId: number) {
    return prisma.team.findMany({
      where: { managerId },
      select: {
        id: true,
        name: true,
        members: { select: { userId: true } },
      },
      orderBy: { name: "asc" },
    });
  }

  /** Kişinin üyesi olduğu ekipler ve üyeleri (raporda görme kapsamı) */
  findMemberTeams(userId: number) {
    return prisma.team.findMany({
      where: { members: { some: { userId } } },
      select: {
        id: true,
        name: true,
        members: { select: { userId: true } },
      },
      orderBy: { name: "asc" },
    });
  }

  /** Bütün ekipler ve üyeleri (Bütün görevleri yönet) */
  findAllTeams() {
    return prisma.team.findMany({
      select: {
        id: true,
        name: true,
        members: { select: { userId: true } },
      },
      orderBy: { name: "asc" },
    });
  }

  /** Aktif kişiler; ids verilirse yalnızca onlar */
  findActivePeople(ids?: number[]) {
    return prisma.user.findMany({
      where: { isActive: true, ...(ids ? { id: { in: ids } } : {}) },
      select: projectPersonSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  /** Görevle ilişkilendirilebilecek aktif projeler (where: kişinin görebildikleri) */
  findSelectableProjects(where: Prisma.ProjectWhereInput) {
    return prisma.project.findMany({
      where: { AND: [{ status: "ACTIVE" }, where] },
      select: projectSelect,
      orderBy: { name: "asc" },
    });
  }

  findProject(id: number) {
    return prisma.project.findUnique({ where: { id }, select: { ...projectSelect, status: true } });
  }

  isActiveUser(id: number): Promise<boolean> {
    return prisma.user.count({ where: { id, isActive: true } }).then((count) => count > 0);
  }

  findUserName(id: number): Promise<{ firstName: string; lastName: string } | null> {
    return prisma.user.findUnique({ where: { id }, select: { firstName: true, lastName: true } });
  }

  /* ---------------- Görevler ---------------- */

  findAccess(taskId: number): Promise<WorkTaskAccessRow | null> {
    return prisma.workTask.findUnique({ where: { id: taskId }, select: accessSelect });
  }

  /** Görevlerim: bana atananlar ve benim atadıklarım */
  findMine(viewerId: number) {
    return prisma.workTask.findMany({
      where: { OR: [{ assigneeId: viewerId }, { createdById: viewerId }] },
      include: listInclude(viewerId),
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    });
  }

  /** Görevlerim → Tüm görevler: herkesin görevleri ya da (assigneeIds) bu kişilere atananlar */
  findAll(viewerId: number, assigneeIds?: number[]) {
    return prisma.workTask.findMany({
      ...(assigneeIds ? { where: { assigneeId: { in: assigneeIds } } } : {}),
      include: listInclude(viewerId),
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    });
  }

  /** Menü rozeti: kişinin atanan ya da atayan olduğu açık görevler */
  findWatchedOpen(viewerId: number) {
    return prisma.workTask.findMany({
      where: {
        status: { in: OPEN_WORK_TASK_STATUSES },
        OR: [{ assigneeId: viewerId }, { createdById: viewerId }],
      },
      select: {
        assigneeId: true,
        lastActivityAt: true,
        lastActivityById: true,
        views: { where: { userId: viewerId }, select: { seenAt: true } },
      },
    });
  }

  findDetail(taskId: number, viewerId: number): Promise<WorkTaskDetailRow | null> {
    return prisma.workTask.findUnique({ where: { id: taskId }, include: detailInclude(viewerId) });
  }

  async create(input: {
    title: string;
    description: string;
    priority: Prisma.WorkTaskCreateInput["priority"];
    assigneeId: number;
    createdById: number;
    dueDate: Date | null;
    projectId: number | null;
    requestId?: number | null;
  }): Promise<{ id: number }> {
    const now = new Date();

    return prisma.workTask.create({
      data: {
        title: input.title,
        description: input.description,
        priority: input.priority,
        assigneeId: input.assigneeId,
        createdById: input.createdById,
        dueDate: input.dueDate,
        projectId: input.projectId,
        requestId: input.requestId ?? null,
        lastActivityAt: now,
        lastActivityById: input.createdById,
        events: { create: { actorId: input.createdById, type: "CREATED" } },
        // Atayan kişi kendi açtığı görevi görmüş sayılır
        views: { create: { userId: input.createdById, seenAt: now } },
      },
      select: { id: true },
    });
  }

  /** Alanları günceller, hareketleri yazar, son hareketi işler */
  async update(
    taskId: number,
    actorId: number,
    data: Prisma.WorkTaskUncheckedUpdateInput,
    events: WorkTaskEventInput[],
  ): Promise<void> {
    const now = new Date();

    await prisma.$transaction([
      prisma.workTask.update({
        where: { id: taskId },
        data: { ...data, lastActivityAt: now, lastActivityById: actorId },
      }),
      ...(events.length > 0
        ? [
            prisma.workTaskEvent.createMany({
              data: events.map((event) => ({
                taskId,
                actorId,
                type: event.type,
                fromValue: event.fromValue ?? null,
                toValue: event.toValue ?? null,
              })),
            }),
          ]
        : []),
      // İşlemi yapan kişi kendi hareketini görmüş sayılır
      prisma.workTaskView.upsert({
        where: { taskId_userId: { taskId, userId: actorId } },
        create: { taskId, userId: actorId, seenAt: now },
        update: { seenAt: now },
      }),
    ]);
  }

  delete(taskId: number): Promise<unknown> {
    return prisma.workTask.delete({ where: { id: taskId } });
  }

  markSeen(taskId: number, userId: number): Promise<unknown> {
    return prisma.workTaskView.upsert({
      where: { taskId_userId: { taskId, userId } },
      create: { taskId, userId },
      update: { seenAt: new Date() },
    });
  }

  findStoredFiles(taskId: number) {
    return prisma.workTaskAttachment.findMany({ where: { taskId }, select: { storedName: true } });
  }

  /* ---------------- Yorumlar ---------------- */

  async addComment(taskId: number, authorId: number, body: string): Promise<void> {
    await prisma.$transaction([
      prisma.workTaskComment.create({ data: { taskId, authorId, body } }),
      prisma.workTask.update({
        where: { id: taskId },
        data: { lastActivityAt: new Date(), lastActivityById: authorId },
      }),
      prisma.workTaskView.upsert({
        where: { taskId_userId: { taskId, userId: authorId } },
        create: { taskId, userId: authorId },
        update: { seenAt: new Date() },
      }),
    ]);
  }

  findComment(commentId: number) {
    return prisma.workTaskComment.findUnique({
      where: { id: commentId },
      select: { id: true, taskId: true, authorId: true },
    });
  }

  deleteComment(commentId: number): Promise<unknown> {
    return prisma.workTaskComment.delete({ where: { id: commentId } });
  }

  /* ---------------- Dosyalar ---------------- */

  countAttachments(taskId: number): Promise<number> {
    return prisma.workTaskAttachment.count({ where: { taskId } });
  }

  async createAttachment(input: {
    taskId: number;
    fileName: string;
    storedName: string;
    mimeType: string;
    size: number;
    uploadedById: number;
  }): Promise<void> {
    await this.recordFileEvent(input.taskId, input.uploadedById, "ATTACHMENT_ADDED", input.fileName, [
      prisma.workTaskAttachment.create({ data: input }),
    ]);
  }

  findAttachment(attachmentId: number) {
    return prisma.workTaskAttachment.findUnique({ where: { id: attachmentId } });
  }

  async deleteAttachment(attachmentId: number, taskId: number, actorId: number, fileName: string) {
    await this.recordFileEvent(taskId, actorId, "ATTACHMENT_REMOVED", fileName, [
      prisma.workTaskAttachment.delete({ where: { id: attachmentId } }),
    ]);
  }

  private async recordFileEvent(
    taskId: number,
    actorId: number,
    type: TaskEventType,
    fileName: string,
    operations: Prisma.PrismaPromise<unknown>[],
  ): Promise<void> {
    const now = new Date();
    await prisma.$transaction([
      ...operations,
      prisma.workTaskEvent.create({
        data: {
          taskId,
          actorId,
          type,
          ...(type === "ATTACHMENT_ADDED" ? { toValue: fileName } : { fromValue: fileName }),
        },
      }),
      prisma.workTask.update({
        where: { id: taskId },
        data: { lastActivityAt: now, lastActivityById: actorId },
      }),
    ]);
  }

  /* ---------------- Bildirim ---------------- */

  findForNotification(taskId: number): Promise<WorkTaskNotificationRow | null> {
    return prisma.workTask.findUnique({ where: { id: taskId }, select: notificationSelect });
  }

  /* ---------------- Rapor ---------------- */

  /**
   * Pano görevleri: kişilerin açık görevleri ve seçilen ayda kapananlar
   * (Tamamlandı ya da İptal). assigneeIds null ise herkes.
   */
  findBoardTasks(assigneeIds: number[] | null, monthStart: Date, monthEnd: Date) {
    return prisma.workTask.findMany({
      where: {
        ...(assigneeIds ? { assigneeId: { in: assigneeIds } } : {}),
        OR: [
          { status: { in: OPEN_WORK_TASK_STATUSES } },
          { closedAt: { gte: monthStart, lt: monthEnd } },
        ],
      },
      select: boardSelect,
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    });
  }

  /* ---------------- Yazılım talepleri ---------------- */

  /** Talepten oluşan görev */
  findByRequest(requestId: number) {
    return prisma.workTask.findUnique({
      where: { requestId },
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        assigneeId: true,
        dueDate: true,
        createdAt: true,
      },
    });
  }

  /** Görevle eşlenecek talep bilgileri */
  findRequestForTask(requestId: number) {
    return prisma.request.findUnique({
      where: { id: requestId },
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        priority: true,
        assigneeId: true,
        dueAt: true,
        createdAt: true,
      },
    });
  }

  /** Ekibin (adıyla) yöneticisi */
  async findTeamManagerId(teamName: string): Promise<number | null> {
    const team = await prisma.team.findUnique({ where: { name: teamName }, select: { managerId: true } });
    return team?.managerId ?? null;
  }
}
