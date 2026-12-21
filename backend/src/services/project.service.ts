import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import type {
  Prisma,
  ProjectMemberRole,
  TaskPriority,
  TaskStatus,
} from "../generated/prisma/client.js";
import {
  OPEN_TASK_STATUSES,
  POSITION_STEP,
  roleIn,
  type ProjectAccessRow,
  type ProjectDetailRow,
  type ProjectListRow,
  type ProjectPersonRow,
  type ProjectRepository,
  type TaskAccessRow,
  type TaskEventInput,
  type TaskListRow,
} from "../repositories/project.repository.js";
import type {
  MyTaskItem,
  MyTasksResponse,
  ProjectDetail,
  ProjectListItem,
  ProjectListResponse,
  ProjectMemberItem,
  ProjectOptionsResponse,
  ProjectPerson,
  ProjectSummary,
  ProjectTasksResponse,
  TaskDetail,
  TaskListItem,
} from "../types/project.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { fromDateOnly, todayInIstanbul, toDateOnly } from "../utils/istanbul-date.js";
import {
  cleanFileName,
  isInlineViewable,
  mimeForFile,
  removeStoredFile,
  storedFilePath,
} from "../utils/report-storage.js";
import {
  createTaskAttachmentUrl,
  verifyTaskAttachmentToken,
} from "../utils/task-attachment-url.js";
import {
  AUDIT_ROLE_LABELS,
  AUDIT_STATUS_LABELS,
  describeTaskChanges,
  writeProjectAudit,
  type ProjectAuditModule,
} from "./project-audit.js";
import type { ProjectNotifier } from "./project-notifications.js";

/** İsteği yapan kişi: id ve izinleri (oturumdan), IP adresi (denetim kaydı için) */
export type ProjectViewer = {
  id: number;
  permissions: readonly Permission[];
  ip?: string | null;
};

export const TASK_ATTACHMENT_MAX = 10;

/** Sıralar arasındaki aralık bundan küçülürse sütun yeniden numaralanır */
const MIN_POSITION_GAP = 1e-6;

export type CreateProjectInput = {
  key: string;
  name: string;
  description: string;
  memberIds: number[];
  teamIds: number[];
};

export type CreateTaskInput = {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: number | null;
  startDate: string | null;
  dueDate: string | null;
  labelIds: number[];
  parentId: number | null;
};

export type UpdateTaskInput = {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  assigneeId?: number | null;
  startDate?: string | null;
  dueDate?: string | null;
  labelIds?: number[];
};

/** Projeye bakan kişinin yetkileri */
type ProjectRights = {
  role: ProjectMemberRole | null;
  canView: boolean;
  canManage: boolean;
  canWork: boolean;
};

/**
 * Proje yönetimi. Kurallar:
 * - "Proje Yönetimi" izni (projects:view) olan kişi yalnızca üyesi olduğu projeleri görür.
 *   Üyelik: projeye tek tek eklenmek ya da projeye bağlı bir ekibin üyesi olmak.
 * - "Proje oluştur" (projects:create) izni olan yeni proje açar ve projenin yöneticisi olur.
 * - Proje yöneticisi projeyi, üyeleri, ekipleri ve etiketleri düzenler; projeyi arşivler.
 * - Üyeler görev açar, düzenler, panoda taşır, yorum ve dosya ekler.
 * - Görevi açan kişi ve proje yöneticisi görevi siler.
 * - "Tüm projeleri yönet" (projects:admin) izni olanlar bütün projelerde yöneticidir.
 * - "Proje raporu" (projects:report) izni olanlar bütün projeleri salt okunur görür.
 * - Arşivlenmiş proje salt okunurdur; yalnızca yönetici arşivden çıkarabilir.
 */
export class ProjectService {
  constructor(
    private readonly repository: ProjectRepository,
    private readonly notifier: ProjectNotifier,
  ) {}

  /* ================================================================
   * Projeler
   * ================================================================ */

  async listProjects(viewer: ProjectViewer): Promise<ProjectListResponse> {
    const canAdmin = this.canSeeAll(viewer);
    const rows = await this.repository.findProjects(
      this.repository.visibleProjectsWhere(viewer.id, canAdmin),
    );

    return {
      projects: rows.map((row) => this.toProjectListItem(viewer, row)),
      canCreate: this.canCreate(viewer),
      canAdmin,
    };
  }

  async getProject(viewer: ProjectViewer, id: number): Promise<ProjectDetail> {
    const row = await this.repository.findProjectDetail(id);
    if (!row) throw this.projectNotFound();

    const rights = this.rightsFor(viewer, row);
    if (!rights.canView) throw this.projectNotFound();

    return this.toProjectDetail(viewer, row, rights);
  }

  async options(): Promise<ProjectOptionsResponse> {
    const [people, teams] = await Promise.all([
      this.repository.findActivePeople(),
      this.repository.findTeams(),
    ]);

    return {
      people: people.map(toPerson),
      teams: teams.map((team) => ({
        id: team.id,
        name: team.name,
        memberCount: team._count.members,
      })),
    };
  }

  async createProject(viewer: ProjectViewer, input: CreateProjectInput): Promise<ProjectDetail> {
    if (!this.canCreate(viewer)) {
      throw this.forbidden("Proje oluşturmak için “Proje oluştur” yetkisi gerekiyor.");
    }
    if (await this.repository.findProjectByKey(input.key)) {
      throw this.invalid(`“${input.key}” kodu başka bir projede kullanılıyor.`, "key");
    }

    const memberIds = [...new Set(input.memberIds)];
    const teamIds = [...new Set(input.teamIds)];

    if ((await this.repository.countActivePeople(memberIds)) !== memberIds.length) {
      throw this.invalid("Seçilen kişilerden biri bulunamadı ya da pasif.", "memberIds");
    }
    if ((await this.repository.countTeams(teamIds)) !== teamIds.length) {
      throw this.invalid("Seçilen ekiplerden biri bulunamadı.", "teamIds");
    }

    const project = await this.repository.createProject({
      key: input.key,
      name: input.name,
      description: input.description || null,
      createdById: viewer.id,
      memberIds,
      teamIds,
    });

    for (const userId of memberIds) {
      if (userId !== viewer.id) this.notifier.memberAdded(project.id, userId, viewer.id);
    }

    const detail = await this.getProject(viewer, project.id);
    await this.audit(viewer, "CREATE", "PROJECT", project.id, "Proje",
      `${detail.key} · ${detail.name} oluşturuldu. ` +
      `Eklenen kişi: ${memberIds.length}, eklenen ekip: ${teamIds.length}.`);
    return detail;
  }

  async updateProject(
    viewer: ProjectViewer,
    id: number,
    input: { name?: string; description?: string },
  ): Promise<ProjectDetail> {
    const project = await this.manageAccess(viewer, id, { allowArchived: false });
    const before = await this.repository.findProjectDetail(id);

    await this.repository.updateProject(id, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description || null } : {}),
    });

    const changes = [
      ...(input.name !== undefined && input.name !== project.name
        ? [`Ad (${project.name} → ${input.name})`]
        : []),
      ...(input.description !== undefined && (input.description || null) !== (before?.description ?? null)
        ? ["Açıklama"]
        : []),
    ];
    if (changes.length > 0) {
      await this.audit(viewer, "UPDATE", "PROJECT", id, "Proje",
        `${project.key} · ${project.name} düzenlendi. Değişenler: ${changes.join(", ")}.`);
    }

    return this.getProject(viewer, id);
  }

  async setArchived(viewer: ProjectViewer, id: number, archived: boolean): Promise<ProjectDetail> {
    const project = await this.manageAccess(viewer, id, { allowArchived: true });

    if ((project.status === "ARCHIVED") === archived) {
      throw this.invalid(archived ? "Proje zaten arşivde." : "Proje zaten aktif.");
    }

    await this.repository.updateProject(id, {
      status: archived ? "ARCHIVED" : "ACTIVE",
      archivedAt: archived ? new Date() : null,
    });

    await this.audit(viewer, "UPDATE", "PROJECT", id, "Proje",
      `${project.key} · ${project.name} ${archived ? "arşivlendi" : "arşivden çıkarıldı (aktife alındı)"}.`);

    return this.getProject(viewer, id);
  }

  /* ---------------- Üyeler ---------------- */

  async addMember(
    viewer: ProjectViewer,
    id: number,
    userId: number,
    role: ProjectMemberRole,
  ): Promise<ProjectDetail> {
    const project = await this.manageAccess(viewer, id, { allowArchived: false });

    if (project.members.some((member) => member.userId === userId)) {
      throw this.invalid("Bu kişi projede zaten var.", "userId");
    }
    if ((await this.repository.countActivePeople([userId])) !== 1) {
      throw this.invalid("Seçilen kişi bulunamadı ya da pasif.", "userId");
    }

    const alreadyViaTeam = roleIn(project, userId) !== null;
    await this.repository.upsertMember(id, userId, role);

    if (!alreadyViaTeam && userId !== viewer.id) {
      this.notifier.memberAdded(id, userId, viewer.id);
    }

    await this.audit(viewer, "CREATE", "PROJECT", id, "Üyeler",
      `${project.key} · ${await this.personName(userId)} projeye eklendi. ` +
      `Rol: ${AUDIT_ROLE_LABELS[role]}.`);

    return this.getProject(viewer, id);
  }

  async updateMember(
    viewer: ProjectViewer,
    id: number,
    userId: number,
    role: ProjectMemberRole,
  ): Promise<ProjectDetail> {
    const project = await this.manageAccess(viewer, id, { allowArchived: false });
    const current = project.members.find((member) => member.userId === userId);

    if (!current) {
      // Yalnızca ekipten gelen kişi yönetici yapılırsa projeye ayrıca eklenir
      if (roleIn(project, userId) === null) {
        throw this.invalid("Bu kişi projenin üyesi değil.", "userId");
      }
    } else if (current.role === role) {
      throw this.invalid("Kişinin rolü zaten bu.");
    }

    if (current?.role === "MANAGER" && role === "MEMBER") {
      this.ensureAnotherManager(project, userId);
    }

    await this.repository.upsertMember(id, userId, role);

    await this.audit(viewer, "UPDATE", "PROJECT", id, "Üyeler",
      `${project.key} · ${await this.personName(userId)} kişisinin rolü değişti ` +
      `(${current ? AUDIT_ROLE_LABELS[current.role] : "Ekipten üye"} → ${AUDIT_ROLE_LABELS[role]}).`);

    return this.getProject(viewer, id);
  }

  async removeMember(viewer: ProjectViewer, id: number, userId: number): Promise<ProjectDetail> {
    const project = await this.manageAccess(viewer, id, { allowArchived: false });
    const current = project.members.find((member) => member.userId === userId);

    if (!current) {
      throw this.invalid(
        "Bu kişi projeye bir ekip üzerinden geliyor; çıkarmak için ekibi projeden kaldırın.",
      );
    }
    if (current.role === "MANAGER") {
      this.ensureAnotherManager(project, userId);
    }

    await this.repository.removeMember(id, userId);

    await this.audit(viewer, "DELETE", "PROJECT", id, "Üyeler",
      `${project.key} · ${await this.personName(userId)} projeden çıkarıldı.`);

    return this.getProject(viewer, id);
  }

  /* ---------------- Ekipler ---------------- */

  async addTeam(viewer: ProjectViewer, id: number, teamId: number): Promise<ProjectDetail> {
    const project = await this.manageAccess(viewer, id, { allowArchived: false });

    if ((await this.repository.countTeams([teamId])) !== 1) {
      throw this.invalid("Seçilen ekip bulunamadı.", "teamId");
    }

    const detail = await this.repository.findProjectDetail(id);
    if (detail?.teams.some((item) => item.team.id === teamId)) {
      throw this.invalid("Bu ekip projede zaten var.", "teamId");
    }

    await this.repository.addTeam(project.id, teamId);

    await this.audit(viewer, "CREATE", "PROJECT", id, "Ekipler",
      `${project.key} · “${await this.teamName(teamId)}” ekibi projeye eklendi.`);

    return this.getProject(viewer, id);
  }

  async removeTeam(viewer: ProjectViewer, id: number, teamId: number): Promise<ProjectDetail> {
    const project = await this.manageAccess(viewer, id, { allowArchived: false });
    await this.repository.removeTeam(id, teamId);

    await this.audit(viewer, "DELETE", "PROJECT", id, "Ekipler",
      `${project.key} · “${await this.teamName(teamId)}” ekibi projeden çıkarıldı.`);

    return this.getProject(viewer, id);
  }

  /* ---------------- Etiketler ---------------- */

  async createLabel(
    viewer: ProjectViewer,
    id: number,
    name: string,
    color: string,
  ): Promise<ProjectDetail> {
    const project = await this.manageAccess(viewer, id, { allowArchived: false });

    if (await this.repository.findLabelByName(id, name)) {
      throw this.invalid("Bu adda bir etiket zaten var.", "name");
    }

    await this.repository.createLabel(id, name, color);

    await this.audit(viewer, "CREATE", "PROJECT", id, "Etiketler",
      `${project.key} · “${name}” etiketi eklendi.`);

    return this.getProject(viewer, id);
  }

  async updateLabel(
    viewer: ProjectViewer,
    labelId: number,
    name: string,
    color: string,
  ): Promise<ProjectDetail> {
    const label = await this.repository.findLabel(labelId);
    if (!label) throw this.labelNotFound();

    const project = await this.manageAccess(viewer, label.projectId, { allowArchived: false });

    const sameName = await this.repository.findLabelByName(label.projectId, name);
    if (sameName && sameName.id !== labelId) {
      throw this.invalid("Bu adda bir etiket zaten var.", "name");
    }

    await this.repository.updateLabel(labelId, name, color);

    await this.audit(viewer, "UPDATE", "PROJECT", label.projectId, "Etiketler",
      label.name === name
        ? `${project.key} · “${name}” etiketi düzenlendi.`
        : `${project.key} · “${label.name}” etiketinin adı “${name}” oldu.`);

    return this.getProject(viewer, label.projectId);
  }

  async deleteLabel(viewer: ProjectViewer, labelId: number): Promise<ProjectDetail> {
    const label = await this.repository.findLabel(labelId);
    if (!label) throw this.labelNotFound();

    const project = await this.manageAccess(viewer, label.projectId, { allowArchived: false });
    await this.repository.deleteLabel(labelId);

    await this.audit(viewer, "DELETE", "PROJECT", label.projectId, "Etiketler",
      `${project.key} · “${label.name}” etiketi silindi.`);

    return this.getProject(viewer, label.projectId);
  }

  /* ================================================================
   * Görevler
   * ================================================================ */

  async listTasks(viewer: ProjectViewer, projectId: number): Promise<ProjectTasksResponse> {
    await this.viewAccess(viewer, projectId);

    const rows = await this.repository.findTasks(viewer.id, { projectId });
    const today = todayInIstanbul();

    return { tasks: rows.map((row) => this.toTaskListItem(viewer, row, today)) };
  }

  /** Görevlerim: görebildiğim projelerde bana atanmış görevler */
  async myTasks(viewer: ProjectViewer): Promise<MyTasksResponse> {
    const rows = await this.repository.findTasks(viewer.id, {
      assigneeId: viewer.id,
      project: this.repository.visibleProjectsWhere(viewer.id, this.canSeeAll(viewer)),
    });
    const today = todayInIstanbul();

    return {
      tasks: rows.map(
        (row): MyTaskItem => ({
          ...this.toTaskListItem(viewer, row, today),
          project: { id: row.project.id, key: row.project.key, name: row.project.name },
        }),
      ),
    };
  }

  /** Menü rozeti ve Bildirimler */
  async summary(viewer: ProjectViewer): Promise<ProjectSummary> {
    const rows = await this.repository.findWatchedOpenTasks(
      viewer.id,
      this.repository.visibleProjectsWhere(viewer.id, this.canSeeAll(viewer)),
    );

    return {
      unseen: rows.filter((row) =>
        isUnseen(viewer.id, row.lastActivityAt, row.lastActivityById, row.views[0]?.seenAt),
      ).length,
      assignedOpen: rows.filter((row) => row.assigneeId === viewer.id).length,
    };
  }

  async getTask(viewer: ProjectViewer, taskId: number, markSeen = false): Promise<TaskDetail> {
    const access = await this.taskAccess(viewer, taskId);

    if (markSeen) await this.repository.markSeen(taskId, viewer.id);

    const row = await this.repository.findTaskDetail(taskId, viewer.id);
    if (!row) throw this.taskNotFound();

    const rights = this.rightsFor(viewer, access.project);
    const today = todayInIstanbul();
    const isManager = rights.canManage;

    const [ancestors, subtaskRows, descendantIds] = await Promise.all([
      this.repository.findAncestors(taskId),
      this.repository.findTasks(viewer.id, { parentId: taskId }),
      this.repository.findDescendantIds(taskId),
    ]);

    return {
      ...this.toTaskListItem(viewer, row, today),
      description: row.description,
      ancestors: ancestors.map((item) => ({
        id: item.id,
        code: `${row.project.key}-${item.number}`,
        title: item.title,
      })),
      subtasks: subtaskRows
        .map((item) => this.toTaskListItem(viewer, item, today))
        .sort((a, b) => a.id - b.id),
      descendantCount: descendantIds.length,
      project: {
        id: row.project.id,
        key: row.project.key,
        name: row.project.name,
        status: row.project.status,
      },
      attachments: row.attachments.map((item) => ({
        id: item.id,
        fileName: item.fileName,
        mimeType: item.mimeType,
        size: item.size,
        uploadedBy: item.uploadedBy,
        createdAt: item.createdAt.toISOString(),
        url: createTaskAttachmentUrl(item.id, viewer.id),
        canDelete: rights.canWork && (isManager || item.uploadedById === viewer.id),
      })),
      comments: row.comments.map((item) => ({
        id: item.id,
        author: item.author,
        body: item.body,
        createdAt: item.createdAt.toISOString(),
        canDelete: rights.canWork && (isManager || item.authorId === viewer.id),
      })),
      events: row.events.map((item) => ({
        id: item.id,
        type: item.type,
        actor: item.actor,
        fromValue: item.fromValue,
        toValue: item.toValue,
        createdAt: item.createdAt.toISOString(),
      })),
      permissions: {
        canEdit: rights.canWork,
        canDelete: rights.canWork && (isManager || row.reporterId === viewer.id),
      },
    };
  }

  async createTask(
    viewer: ProjectViewer,
    projectId: number,
    input: CreateTaskInput,
  ): Promise<TaskDetail> {
    const project = await this.workAccess(viewer, projectId);

    if (input.assigneeId !== null) await this.ensureAssignable(project, input.assigneeId);
    await this.ensureLabels(projectId, input.labelIds);
    this.ensureDateOrder(input.startDate, input.dueDate);

    // Alt görev: üst görev aynı projede olmalı
    let parent: { id: number; code: string } | null = null;
    if (input.parentId !== null) {
      const parentTask = await this.repository.findTaskAccess(input.parentId);
      if (!parentTask || parentTask.projectId !== projectId) {
        throw this.invalid("Üst iş paketi bu projede bulunamadı.", "parentId");
      }
      parent = { id: parentTask.id, code: `${parentTask.project.key}-${parentTask.number}` };
    }

    const task = await this.repository.createTask({
      projectId,
      title: input.title,
      description: input.description,
      status: input.status,
      priority: input.priority,
      reporterId: viewer.id,
      assigneeId: input.assigneeId,
      startDate: input.startDate ? toDateOnly(input.startDate) : null,
      dueDate: input.dueDate ? toDateOnly(input.dueDate) : null,
      labelIds: [...new Set(input.labelIds)],
      parent,
    });

    if (input.assigneeId !== null && input.assigneeId !== viewer.id) {
      this.notifier.assigned(task.id, viewer.id);
    }

    const detail = await this.getTask(viewer, task.id);
    await this.audit(viewer, "CREATE", "PROJECT_TASK", task.id, parent ? "Alt iş paketi" : "İş paketi",
      `${detail.code} · ${detail.title} oluşturuldu` +
      `${parent ? ` (${parent.code} iş paketinin altında)` : ""}. ` +
      `Durum: ${AUDIT_STATUS_LABELS[detail.status]}, atanan: ` +
      `${detail.assignee ? `${detail.assignee.firstName} ${detail.assignee.lastName}` : "Atanmadı"}.`);
    return detail;
  }

  async updateTask(
    viewer: ProjectViewer,
    taskId: number,
    input: UpdateTaskInput,
  ): Promise<TaskDetail> {
    const task = await this.taskAccess(viewer, taskId);
    this.ensureWork(viewer, task.project);

    const data: Prisma.TaskUncheckedUpdateInput = {};
    const events: TaskEventInput[] = [];
    let labelIds: number[] | undefined;
    let newAssignee = false;

    if (input.title !== undefined && input.title !== task.title) {
      data.title = input.title;
      events.push({
        type: "TITLE_CHANGED",
        actorId: viewer.id,
        fromValue: task.title,
        toValue: input.title,
      });
    }

    if (input.description !== undefined && input.description !== task.description) {
      data.description = input.description;
      // Açıklamanın kendisi hareket geçmişine yazılmaz; yalnızca değiştiği
      events.push({ type: "DESCRIPTION_CHANGED", actorId: viewer.id });
    }

    if (input.priority !== undefined && input.priority !== task.priority) {
      data.priority = input.priority;
      events.push({
        type: "PRIORITY_CHANGED",
        actorId: viewer.id,
        fromValue: task.priority,
        toValue: input.priority,
      });
    }

    if (input.assigneeId !== undefined && input.assigneeId !== task.assigneeId) {
      if (input.assigneeId !== null) await this.ensureAssignable(task.project, input.assigneeId);
      data.assigneeId = input.assigneeId;
      events.push({
        type: "ASSIGNED",
        actorId: viewer.id,
        fromValue: task.assigneeId === null ? null : String(task.assigneeId),
        toValue: input.assigneeId === null ? null : String(input.assigneeId),
      });
      newAssignee = input.assigneeId !== null && input.assigneeId !== viewer.id;
    }

    // Başlangıç son tarihten sonra olamaz (değişmeyen taraf mevcut değerdir)
    const currentStart = task.startDate ? fromDateOnly(task.startDate) : null;
    const currentDue = task.dueDate ? fromDateOnly(task.dueDate) : null;
    this.ensureDateOrder(
      input.startDate !== undefined ? input.startDate : currentStart,
      input.dueDate !== undefined ? input.dueDate : currentDue,
    );

    if (input.startDate !== undefined && input.startDate !== currentStart) {
      data.startDate = input.startDate ? toDateOnly(input.startDate) : null;
      events.push({
        type: "START_DATE_CHANGED",
        actorId: viewer.id,
        fromValue: currentStart,
        toValue: input.startDate,
      });
    }

    if (input.dueDate !== undefined) {
      const current = currentDue;
      if (input.dueDate !== current) {
        data.dueDate = input.dueDate ? toDateOnly(input.dueDate) : null;
        // Son tarih değişti: hatırlatmalar yeniden gönderilebilir
        data.dueSoonMailedAt = null;
        data.overdueMailedAt = null;
        events.push({
          type: "DUE_DATE_CHANGED",
          actorId: viewer.id,
          fromValue: current,
          toValue: input.dueDate,
        });
      }
    }

    if (input.labelIds !== undefined) {
      const next = [...new Set(input.labelIds)].sort((a, b) => a - b);
      const current = task.labels.map((item) => item.labelId).sort((a, b) => a - b);
      if (next.join(",") !== current.join(",")) {
        await this.ensureLabels(task.projectId, next);
        labelIds = next;
        events.push({
          type: "LABELS_CHANGED",
          actorId: viewer.id,
          fromValue: current.join(","),
          toValue: next.join(","),
        });
      }
    }

    if (events.length === 0) {
      return this.getTask(viewer, taskId);
    }

    await this.repository.updateTask(taskId, viewer.id, data, events, labelIds);

    if (newAssignee) this.notifier.assigned(taskId, viewer.id);

    const assigneeChanged = events.some((event) => event.type === "ASSIGNED");
    await this.audit(viewer, "UPDATE", "PROJECT_TASK", taskId, "İş paketi",
      `${this.taskCode(task)} · ${task.title} düzenlendi. ` +
      describeTaskChanges(events, {
        from: assigneeChanged && task.assigneeId !== null ? await this.personName(task.assigneeId) : null,
        to: assigneeChanged && input.assigneeId ? await this.personName(input.assigneeId) : null,
      }));

    return this.getTask(viewer, taskId);
  }

  /**
   * Panoda taşıma: sütun (durum) ve sıra değişir. Durum değiştiyse hareket
   * yazılır ve ilgili kişilere bildirilir; yalnızca sıra değiştiyse sessizdir.
   */
  async moveTask(
    viewer: ProjectViewer,
    taskId: number,
    status: TaskStatus,
    afterTaskId: number | null,
  ): Promise<TaskDetail> {
    const task = await this.taskAccess(viewer, taskId);
    this.ensureWork(viewer, task.project);

    if (afterTaskId === taskId) {
      throw this.invalid("İş paketi kendi altına taşınamaz.");
    }

    const position = await this.positionAfter(task.projectId, status, taskId, afterTaskId);

    if (status === task.status) {
      await this.repository.setPosition(taskId, position);
      return this.getTask(viewer, taskId);
    }

    const wasOpen = OPEN_TASK_STATUSES.includes(task.status);
    const isOpen = OPEN_TASK_STATUSES.includes(status);

    await this.repository.updateTask(
      taskId,
      viewer.id,
      {
        status,
        position,
        ...(wasOpen && !isOpen ? { completedAt: new Date() } : {}),
        ...(!wasOpen && isOpen ? { completedAt: null } : {}),
      },
      [{ type: "STATUS_CHANGED", actorId: viewer.id, fromValue: task.status, toValue: status }],
    );

    this.notifier.statusChanged(taskId, viewer.id, status);

    await this.audit(viewer, "UPDATE", "PROJECT_TASK", taskId, "İş paketi",
      `${this.taskCode(task)} · ${task.title} durumu değişti ` +
      `(${AUDIT_STATUS_LABELS[task.status]} → ${AUDIT_STATUS_LABELS[status]}).`);

    return this.getTask(viewer, taskId);
  }

  async deleteTask(viewer: ProjectViewer, taskId: number): Promise<void> {
    const task = await this.taskAccess(viewer, taskId);
    const rights = this.ensureWork(viewer, task.project);

    if (!rights.canManage && task.reporterId !== viewer.id) {
      throw this.forbidden("İş paketini yalnızca açan kişi ve proje yöneticisi silebilir.");
    }

    // Alt görevler (bütün seviyeler) veritabanında görevle birlikte silinir;
    // diskteki dosyaları da temizlenir
    const ids = [taskId, ...(await this.repository.findDescendantIds(taskId))];
    const files = await this.repository.findStoredFiles(ids);
    await this.repository.deleteTask(taskId);

    for (const file of files) {
      await removeStoredFile(file.storedName);
    }

    const subtasks = ids.length - 1;
    await this.audit(viewer, "DELETE", "PROJECT_TASK", taskId, "İş paketi",
      `${this.taskCode(task)} · ${task.title} silindi` +
      `${subtasks > 0 ? ` (${subtasks} alt iş paketiyle birlikte)` : ""}.`);
  }

  /* ---------------- Yorumlar ---------------- */

  async addComment(viewer: ProjectViewer, taskId: number, body: string): Promise<TaskDetail> {
    const task = await this.taskAccess(viewer, taskId);
    this.ensureWork(viewer, task.project);

    await this.repository.addComment(taskId, viewer.id, body);
    this.notifier.commented(taskId, viewer.id, body);

    // Yorumun metni kayda yazılmaz; görevin kendisinde durur
    await this.audit(viewer, "CREATE", "PROJECT_TASK", taskId, "Yorumlar",
      `${this.taskCode(task)} · ${task.title} iş paketine yorum yazıldı.`);

    return this.getTask(viewer, taskId);
  }

  async deleteComment(viewer: ProjectViewer, commentId: number): Promise<TaskDetail> {
    const comment = await this.repository.findComment(commentId);
    if (!comment) {
      throw new AppError("Yorum bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "COMMENT_NOT_FOUND",
      });
    }

    const task = await this.taskAccess(viewer, comment.taskId);
    const rights = this.ensureWork(viewer, task.project);

    if (!rights.canManage && comment.authorId !== viewer.id) {
      throw this.forbidden("Yorumu yalnızca yazan kişi ve proje yöneticisi silebilir.");
    }

    await this.repository.deleteComment(commentId);

    await this.audit(viewer, "DELETE", "PROJECT_TASK", comment.taskId, "Yorumlar",
      `${this.taskCode(task)} · ${task.title} iş paketinden bir yorum silindi. ` +
      `Yorum ID: ${commentId}` +
      `${comment.authorId === viewer.id ? "" : `, yazan: ${await this.personName(comment.authorId)}`}.`);

    return this.getTask(viewer, comment.taskId);
  }

  /* ---------------- Dosyalar ---------------- */

  async addAttachment(
    viewer: ProjectViewer,
    taskId: number,
    file: Express.Multer.File,
  ): Promise<TaskDetail> {
    let audit: { code: string; title: string; fileName: string };

    try {
      const task = await this.taskAccess(viewer, taskId);
      this.ensureWork(viewer, task.project);

      if ((await this.repository.countAttachments(taskId)) >= TASK_ATTACHMENT_MAX) {
        throw this.invalid(`Bir iş paketine en fazla ${TASK_ATTACHMENT_MAX} dosya eklenebilir.`);
      }

      const fileName = cleanFileName(file.originalname);
      audit = { code: this.taskCode(task), title: task.title, fileName };
      await this.repository.createAttachment({
        taskId,
        fileName,
        storedName: file.filename,
        mimeType: mimeForFile(fileName) ?? "application/octet-stream",
        size: file.size,
        uploadedById: viewer.id,
      });
    } catch (error) {
      await removeStoredFile(file.filename);
      throw error;
    }

    await this.audit(viewer, "CREATE", "PROJECT_TASK", taskId, "Dosyalar",
      `${audit.code} · ${audit.title} iş paketine “${audit.fileName}” dosyası yüklendi.`);

    return this.getTask(viewer, taskId);
  }

  async deleteAttachment(viewer: ProjectViewer, attachmentId: number): Promise<TaskDetail> {
    const attachment = await this.repository.findAttachment(attachmentId);
    const rights = attachment ? this.rightsFor(viewer, attachment.task.project) : null;

    if (!attachment || !rights?.canView) throw this.attachmentNotFound();

    this.ensureWork(viewer, attachment.task.project);

    if (!rights.canManage && attachment.uploadedById !== viewer.id) {
      throw this.forbidden("Dosyayı yalnızca yükleyen kişi ve proje yöneticisi silebilir.");
    }

    await this.repository.deleteAttachment(
      attachment.id,
      attachment.taskId,
      attachment.fileName,
      viewer.id,
    );
    await removeStoredFile(attachment.storedName);

    await this.audit(viewer, "DELETE", "PROJECT_TASK", attachment.taskId, "Dosyalar",
      `${this.taskCode(attachment.task)} · ${attachment.task.title} iş paketinden ` +
      `“${attachment.fileName}” dosyası silindi.`);

    return this.getTask(viewer, attachment.taskId);
  }

  /** Bağlantıdaki anahtarla dosyayı açma (oturum başlığı olmadan) */
  async getAttachmentFile(attachmentId: number, token: string) {
    const viewerId = verifyTaskAttachmentToken(token, attachmentId);

    if (!viewerId) {
      throw new AppError("Dosya bağlantısının süresi dolmuş. Sayfayı yenileyip tekrar deneyin.", {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "FILE_LINK_EXPIRED",
      });
    }

    const attachment = await this.repository.findAttachment(attachmentId);
    const viewer: ProjectViewer = {
      id: viewerId,
      permissions: await this.repository.findPermissions(viewerId),
    };

    if (
      !attachment ||
      !viewer.permissions.includes("projects:view") ||
      !this.rightsFor(viewer, attachment.task.project).canView
    ) {
      throw this.attachmentNotFound();
    }

    return {
      path: storedFilePath(attachment.storedName),
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      inline: isInlineViewable(attachment.mimeType),
    };
  }

  /* ================================================================
   * Denetim kaydı (AuditLog)
   * ================================================================ */

  private audit(
    viewer: ProjectViewer,
    action: "CREATE" | "UPDATE" | "DELETE",
    module: ProjectAuditModule,
    entityId: number,
    section: string,
    description: string,
  ): Promise<void> {
    return writeProjectAudit({
      actorId: viewer.id,
      ip: viewer.ip,
      action,
      module,
      entityId,
      section,
      description,
    });
  }

  private taskCode(task: { number: number; project: { key: string } }): string {
    return `${task.project.key}-${task.number}`;
  }

  private async personName(userId: number): Promise<string> {
    return (await this.repository.findUserName(userId)) ?? `Kişi #${userId}`;
  }

  private async teamName(teamId: number): Promise<string> {
    return (await this.repository.findTeamName(teamId)) ?? `Ekip #${teamId}`;
  }

  /* ================================================================
   * Yetki yardımcıları
   * ================================================================ */

  private canAdmin(viewer: ProjectViewer): boolean {
    return viewer.permissions.includes("projects:admin");
  }

  /** Bütün projeleri görür: "Tüm projeleri yönet" ya da "Proje raporu" (salt okunur) */
  private canSeeAll(viewer: ProjectViewer): boolean {
    return this.canAdmin(viewer) || viewer.permissions.includes("projects:report");
  }

  private canCreate(viewer: ProjectViewer): boolean {
    return this.canAdmin(viewer) || viewer.permissions.includes("projects:create");
  }

  private rightsFor(
    viewer: ProjectViewer,
    project: Pick<ProjectAccessRow, "status" | "members" | "teams">,
  ): ProjectRights {
    const role = roleIn(project, viewer.id);
    const admin = this.canAdmin(viewer);
    // "Proje raporu" izni olan, üyesi olmadığı projeleri yalnızca görür
    const canView = this.canSeeAll(viewer) || role !== null;
    const active = project.status === "ACTIVE";

    return {
      role,
      canView,
      canManage: admin || role === "MANAGER",
      canWork: (admin || role !== null) && active,
    };
  }

  private async viewAccess(viewer: ProjectViewer, id: number): Promise<ProjectAccessRow> {
    const project = await this.repository.findProjectAccess(id);
    if (!project || !this.rightsFor(viewer, project).canView) throw this.projectNotFound();
    return project;
  }

  private async workAccess(viewer: ProjectViewer, id: number): Promise<ProjectAccessRow> {
    const project = await this.viewAccess(viewer, id);
    this.ensureWork(viewer, project);
    return project;
  }

  private async manageAccess(
    viewer: ProjectViewer,
    id: number,
    options: { allowArchived: boolean },
  ): Promise<ProjectAccessRow> {
    const project = await this.viewAccess(viewer, id);

    if (!this.rightsFor(viewer, project).canManage) {
      throw this.forbidden("Bu işlemi yalnızca proje yöneticisi yapabilir.");
    }
    if (!options.allowArchived && project.status === "ARCHIVED") {
      throw this.invalid("Proje arşivde. Değişiklik için önce arşivden çıkarın.");
    }

    return project;
  }

  private ensureWork(viewer: ProjectViewer, project: ProjectAccessRow): ProjectRights {
    const rights = this.rightsFor(viewer, project);
    if (!rights.canView) throw this.taskNotFound();
    if (!rights.canWork) {
      if (project.status === "ARCHIVED") {
        throw this.invalid("Proje arşivde; iş paketleri değiştirilemez.");
      }
      // Üye değil, "Proje raporu" izniyle yalnızca görüntülüyor
      throw this.forbidden("Bu projede yalnızca görüntüleme yetkiniz var.");
    }
    return rights;
  }

  private async taskAccess(viewer: ProjectViewer, taskId: number): Promise<TaskAccessRow> {
    const task = await this.repository.findTaskAccess(taskId);
    if (!task || !this.rightsFor(viewer, task.project).canView) throw this.taskNotFound();
    return task;
  }

  /** Görev yalnızca projenin aktif bir üyesine atanabilir */
  private async ensureAssignable(project: ProjectAccessRow, userId: number): Promise<void> {
    if (roleIn(project, userId) === null) {
      throw this.invalid("İş paketi yalnızca projenin üyelerine atanabilir.", "assigneeId");
    }
    if ((await this.repository.countActivePeople([userId])) !== 1) {
      throw this.invalid("Seçilen kişi pasif.", "assigneeId");
    }
  }

  private async ensureLabels(projectId: number, labelIds: number[]): Promise<void> {
    const unique = [...new Set(labelIds)];
    if (unique.length === 0) return;
    if ((await this.repository.countLabelsIn(projectId, unique)) !== unique.length) {
      throw this.invalid("Seçilen etiketlerden biri bu projeye ait değil.", "labelIds");
    }
  }

  /** Başlangıç tarihi son tarihten sonra olamaz */
  private ensureDateOrder(startDate: string | null, dueDate: string | null): void {
    if (startDate && dueDate && startDate > dueDate) {
      throw this.invalid("Başlangıç tarihi son tarihten sonra olamaz.", "startDate");
    }
  }

  /** Projede en az bir yönetici kalmalı */
  private ensureAnotherManager(project: ProjectAccessRow, leavingUserId: number): void {
    const others = project.members.filter(
      (member) => member.role === "MANAGER" && member.userId !== leavingUserId,
    );
    if (others.length === 0) {
      throw this.invalid("Projede en az bir yönetici kalmalı. Önce başka birini yönetici yapın.");
    }
  }

  /** Bırakılan yerin sırası: afterTaskId'nin hemen altı (null: sütunun en üstü) */
  private async positionAfter(
    projectId: number,
    status: TaskStatus,
    taskId: number,
    afterTaskId: number | null,
  ): Promise<number> {
    let column = await this.repository.findColumn(projectId, status, taskId);
    let index = afterTaskId === null ? -1 : column.findIndex((item) => item.id === afterTaskId);

    if (afterTaskId !== null && index === -1) {
      throw this.invalid("İş paketinin bırakıldığı yer bulunamadı. Panoyu yenileyip tekrar deneyin.");
    }

    const compute = () => {
      const prev = index >= 0 ? column[index]!.position : null;
      const next = column[index + 1]?.position ?? null;
      if (prev !== null && next !== null) return { value: (prev + next) / 2, gap: next - prev };
      if (prev !== null) return { value: prev + POSITION_STEP, gap: Infinity };
      if (next !== null) return { value: next - POSITION_STEP, gap: Infinity };
      return { value: POSITION_STEP, gap: Infinity };
    };

    let result = compute();
    if (result.gap < MIN_POSITION_GAP) {
      await this.repository.renumberColumn(projectId, status);
      column = await this.repository.findColumn(projectId, status, taskId);
      index = afterTaskId === null ? -1 : column.findIndex((item) => item.id === afterTaskId);
      result = compute();
    }

    return result.value;
  }

  /* ================================================================
   * Dönüştürme
   * ================================================================ */

  private toProjectListItem(viewer: ProjectViewer, row: ProjectListRow): ProjectListItem {
    const memberIds = new Set<number>([
      ...row.members.map((member) => member.userId),
      ...row.teams.flatMap((item) => item.team.members.map((member) => member.userId)),
    ]);

    return {
      ...projectCounts(viewer.id, row.tasks),
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      status: row.status,
      myRole: roleIn(row, viewer.id),
      memberCount: memberIds.size,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toProjectDetail(
    viewer: ProjectViewer,
    row: ProjectDetailRow,
    rights: ProjectRights,
  ): ProjectDetail {
    const members = new Map<number, ProjectMemberItem>();

    for (const member of row.members) {
      if (!member.user.isActive) continue;
      members.set(member.userId, {
        ...toPerson(member.user),
        role: member.role,
        direct: true,
        teams: [],
      });
    }

    for (const { team } of row.teams) {
      for (const { user } of team.members) {
        if (!user.isActive) continue;
        const existing = members.get(user.id);
        if (existing) existing.teams.push(team.name);
        else members.set(user.id, { ...toPerson(user), role: "MEMBER", direct: false, teams: [team.name] });
      }
    }

    return {
      ...projectCounts(viewer.id, row.tasks),
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      status: row.status,
      myRole: rights.role,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      createdBy: row.createdBy,
      members: [...members.values()].sort(
        (a, b) =>
          Number(b.role === "MANAGER") - Number(a.role === "MANAGER") ||
          `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "tr"),
      ),
      teams: row.teams.map(({ team }) => ({
        id: team.id,
        name: team.name,
        memberCount: team.members.length,
      })),
      labels: row.labels,
      permissions: {
        canManage: rights.canManage,
        canWork: rights.canWork,
      },
    };
  }

  private toTaskListItem(viewer: ProjectViewer, row: TaskListRow, today: string): TaskListItem {
    const dueDate = row.dueDate ? fromDateOnly(row.dueDate) : null;
    const startDate = row.startDate ? fromDateOnly(row.startDate) : null;
    const open = OPEN_TASK_STATUSES.includes(row.status);
    const watching = row.assigneeId === viewer.id || row.reporterId === viewer.id;

    return {
      id: row.id,
      projectId: row.projectId,
      code: `${row.project.key}-${row.number}`,
      title: row.title,
      parent: row.parent ? { id: row.parent.id, code: `${row.project.key}-${row.parent.number}` } : null,
      subtaskCount: row.subtasks.length,
      subtaskDoneCount: row.subtasks.filter((item) => item.status === "DONE" || item.status === "CANCELLED").length,
      status: row.status,
      priority: row.priority,
      assignee: row.assignee ? toPerson(row.assignee) : null,
      reporter: toPerson(row.reporter),
      startDate,
      dueDate,
      isOverdue: open && dueDate !== null && dueDate < today,
      position: row.position,
      labels: row.labels.map((item) => item.label),
      commentCount: row._count.comments,
      attachmentCount: row._count.attachments,
      completedAt: row.completedAt?.toISOString() ?? null,
      lastActivityAt: row.lastActivityAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      hasUnseen:
        watching &&
        open &&
        isUnseen(viewer.id, row.lastActivityAt, row.lastActivityById, row.views[0]?.seenAt),
    };
  }

  /* ---------------- Hatalar ---------------- */

  private projectNotFound(): AppError {
    return new AppError("Proje bulunamadı.", {
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: "PROJECT_NOT_FOUND",
    });
  }

  private taskNotFound(): AppError {
    return new AppError("İş paketi bulunamadı.", {
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: "TASK_NOT_FOUND",
    });
  }

  private labelNotFound(): AppError {
    return new AppError("Etiket bulunamadı.", {
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: "LABEL_NOT_FOUND",
    });
  }

  private attachmentNotFound(): AppError {
    return new AppError("Dosya bulunamadı.", {
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: "ATTACHMENT_NOT_FOUND",
    });
  }

  private forbidden(message: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.FORBIDDEN, code: "FORBIDDEN" });
  }

  private invalid(message: string, field?: string): AppError {
    return new AppError(message, {
      statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: "PROJECT_INVALID",
      errors: field ? [{ field, message }] : undefined,
    });
  }
}

/* ---------------- Yardımcılar ---------------- */

export function toPerson(row: ProjectPersonRow): ProjectPerson {
  const parts = [row.profile?.jobTitle?.nameTr, row.profile?.company?.name].filter(
    (value): value is string => Boolean(value),
  );

  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    subtitle: parts.length > 0 ? parts.join(" · ") : null,
    extension: row.profile?.extension ?? null,
  };
}

function projectCounts(viewerId: number, tasks: { status: TaskStatus; assigneeId: number | null }[]) {
  const open = tasks.filter((task) => OPEN_TASK_STATUSES.includes(task.status));
  return {
    openTaskCount: open.length,
    doneTaskCount: tasks.filter((task) => task.status === "DONE").length,
    myOpenTaskCount: open.filter((task) => task.assigneeId === viewerId).length,
  };
}

/** Başkasının yaptığı ve kişinin henüz görmediği bir hareket var mı */
function isUnseen(
  viewerId: number,
  lastActivityAt: Date,
  lastActivityById: number | null,
  seenAt: Date | undefined,
): boolean {
  if (lastActivityById === viewerId) return false;
  return !seenAt || seenAt.getTime() < lastActivityAt.getTime();
}
