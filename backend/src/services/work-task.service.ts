import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import type { Prisma, TaskPriority, TaskStatus } from "../generated/prisma/client.js";
import {
  OPEN_WORK_TASK_STATUSES,
  type WorkTaskAccessRow,
  type WorkTaskEventInput,
  type WorkTaskListRow,
  type WorkTaskRepository,
} from "../repositories/work-task.repository.js";
import type {
  WorkTaskAssigneeOption,
  WorkTaskDetail,
  WorkTaskListItem,
  WorkTaskOptionsResponse,
  WorkTaskAllResponse,
  WorkTaskRequestLink,
  WorkTasksResponse,
} from "../types/work-task.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { fromDateOnly, todayInIstanbul, toDateOnly } from "../utils/istanbul-date.js";
import { requestNumber } from "../utils/request-sla.js";
import {
  cleanFileName,
  isInlineViewable,
  mimeForFile,
  removeStoredFile,
  storedFilePath,
} from "../utils/report-storage.js";
import {
  createWorkTaskAttachmentUrl,
  verifyWorkTaskAttachmentToken,
} from "../utils/work-task-attachment-url.js";
import { toPerson } from "./project.service.js";
import { auditLogService } from "./audit-log.service.js";
import { AUDIT_PRIORITY_LABELS, AUDIT_STATUS_LABELS } from "./project-audit.js";
import type { WorkTaskNotifier } from "./work-task-notifications.js";

/** Bir göreve eklenebilecek en fazla dosya */
export const WORK_TASK_ATTACHMENT_MAX = 10;

/** Talep yöneticisi: talepleri herkese yönlendirir */
const REQUESTS_MANAGE: Permission = "requests:manage";

/** Talebi başka kişiye yönlendirir (Yazılım Talepleri servisi) */
export type RequestReassigner = (
  viewer: WorkTaskViewer,
  requestId: number,
  assigneeId: number,
) => Promise<unknown>;

/** "Bütün görevleri yönet": herkese görev atar, bütün görevleri ve raporları görür */
export const WORK_TASKS_MANAGE_ALL: Permission = "tasks:manage-all";

/** Görev Dashboard sayfası: panoda kendi işleri */
export const TASK_REPORTS_OWN: Permission = "task-reports:view";

/** Görevlerim: ekibinin görevleri (yönettiği ekiplerin üyelerine atanmış görevler listede) */
export const TASKS_VIEW_TEAM: Permission = "tasks:view-team";

/** Görevlerim: tüm görevler (herkesin görevlerini salt okunur görür) */
export const TASKS_VIEW_ALL: Permission = "tasks:view-all";

/** Görev Dashboard: tüm ekipler (panoda herkesi salt okunur görür) */
export const TASK_REPORTS_ALL: Permission = "task-reports:all";

/**
 * Görev Dashboard: ekibinin işleri. Yönetici yönettiği ekipleri görür ve aktarır;
 * yönetici olmayan üyesi olduğu ekipleri salt okunur görür.
 */
export const TASK_REPORTS_TEAM: Permission = "task-reports:team";

/** İsteği yapan kişi: id ve izinleri (oturumdan), IP adresi (denetim kaydı için) */
export type WorkTaskViewer = { id: number; permissions: readonly Permission[]; ip?: string | null };

/** Kişinin kapsamı: bütün çalışanlar ya da yönettiği ekiplerin üyeleri */
export type WorkTaskScope =
  | { kind: "all" }
  | { kind: "managed"; memberIds: Set<number>; teams: { id: number; name: string; memberIds: number[] }[] };

type Rights = {
  canView: boolean;
  /** Atayan taraf: başlık, açıklama, kişi, son tarih, öncelik; silme */
  canEdit: boolean;
  /** Durum değiştirme (atanan kişi ve atayan taraf) */
  canWork: boolean;
};

type CreateInput = {
  title: string;
  description: string;
  priority: TaskPriority;
  assigneeId: number;
  dueDate: string | null;
  projectId: number | null;
};

type UpdateInput = {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  assigneeId?: number;
  dueDate?: string | null;
  projectId?: number | null;
};

/**
 * Görev Yönetimi: projelerden bağımsız görevler.
 *
 * Kurallar:
 * - Ekip yöneticisi yalnızca yönettiği ekiplerin üyelerine görev atar ve
 *   onların bütün görevlerini görür (kimin atadığından bağımsız).
 * - "Bütün görevleri yönet" (tasks:manage-all) izni olan herkese görev atar,
 *   bütün görevleri görür ve düzenler.
 * - Atanan kişi görevini görür, durumunu değiştirir, yorum ve dosya ekler;
 *   başlık, kişi, son tarih ve öncelik atayan tarafta kalır.
 * - Görevi atayan kişi, atanan başka bir ekibe geçse de görevi görmeye ve
 *   düzenlemeye devam eder.
 */
export class WorkTaskService {
  constructor(
    private readonly repository: WorkTaskRepository,
    private readonly notifier: WorkTaskNotifier,
    /**
     * Talepten gelen görev başka kişiye aktarılınca talebi o kişiye yönlendirir
     * (talebin kuralları, e-postası ve geçmişiyle; görev talepten eşlenir).
     */
    private readonly reassignRequest?: RequestReassigner,
  ) {}

  /* ================================================================
   * Kapsam
   * ================================================================ */

  /**
   * Görme kapsamı (Görev Dashboard ve salt okunur görev):
   * - "Bütün görevleri yönet" ya da "tüm ekipler": herkes
   * - "ekibinin işleri": yönettiği ve üyesi olduğu ekipler
   * - "kendi işleri" (sayfa izni): kendisi
   * Görev atama ve düzenleme kapsamı (scopeOf) yalnızca yönettiği ekiplerdir.
   */
  async viewScopeOf(viewer: WorkTaskViewer): Promise<WorkTaskScope> {
    const scope = await this.scopeOf(viewer);
    if (scope.kind === "all" || viewer.permissions.includes(TASK_REPORTS_ALL)) return { kind: "all" };

    const seesTeams = viewer.permissions.includes(TASK_REPORTS_TEAM);
    const memberTeams = seesTeams ? await this.repository.findMemberTeams(viewer.id) : [];
    const teams = seesTeams ? [...scope.teams] : [];
    for (const team of memberTeams) {
      if (!teams.some((item) => item.id === team.id)) {
        teams.push({ id: team.id, name: team.name, memberIds: team.members.map((member) => member.userId) });
      }
    }
    teams.sort((a, b) => a.name.localeCompare(b.name, "tr"));

    const memberIds = new Set(teams.flatMap((team) => team.memberIds));
    // Yalnız "kendi işleri": kendi sütunu (ekip görende eskisi gibi yalnız ekipler)
    if (!seesTeams && viewer.permissions.includes(TASK_REPORTS_OWN)) memberIds.add(viewer.id);

    return { kind: "managed", memberIds, teams };
  }

  canManageAll(viewer: WorkTaskViewer): boolean {
    return viewer.permissions.includes(WORK_TASKS_MANAGE_ALL);
  }

  async scopeOf(viewer: WorkTaskViewer): Promise<WorkTaskScope> {
    if (this.canManageAll(viewer)) return { kind: "all" };

    const teams = await this.repository.findManagedTeams(viewer.id);
    return {
      kind: "managed",
      memberIds: new Set(teams.flatMap((team) => team.members.map((member) => member.userId))),
      teams: teams.map((team) => ({
        id: team.id,
        name: team.name,
        memberIds: team.members.map((member) => member.userId),
      })),
    };
  }

  private covers(scope: WorkTaskScope, userId: number): boolean {
    return scope.kind === "all" || scope.memberIds.has(userId);
  }

  private canAssign(scope: WorkTaskScope): boolean {
    return scope.kind === "all" || scope.memberIds.size > 0;
  }

  /** Atayan taraf mı: görevi atayan, atananın ekip yöneticisi ya da hepsini yöneten */
  canEditTask(
    viewer: WorkTaskViewer,
    scope: WorkTaskScope,
    task: { assigneeId: number; createdById: number },
  ): boolean {
    return task.createdById === viewer.id || this.covers(scope, task.assigneeId);
  }

  /**
   * Talepten gelen görevi aktarabilir mi: talebi yönlendirebilen kişi
   * (talep yöneticisi ya da talebin şu anki sahibi).
   */
  canReassignRequest(viewer: WorkTaskViewer, currentAssigneeId: number): boolean {
    return (
      this.reassignRequest !== undefined &&
      (viewer.permissions.includes(REQUESTS_MANAGE) || currentAssigneeId === viewer.id)
    );
  }

  /** Kişiye görev atanabilir/aktarılabilir mi (izleyenin kapsamında mı) */
  canAssignTo(scope: WorkTaskScope, userId: number): boolean {
    return this.covers(scope, userId);
  }

  private rightsFor(
    viewer: WorkTaskViewer,
    scope: WorkTaskScope,
    task: WorkTaskAccessRow,
    viewScope?: WorkTaskScope,
  ): Rights {
    const isAssignee = task.assigneeId === viewer.id;
    const canEdit = this.canEditTask(viewer, scope, task);
    const canWork = isAssignee || canEdit;
    // "tüm görevler" herkesin görevini, Dashboard izni kapsamındaki görevleri salt okunur görür
    const canView =
      canWork ||
      viewer.permissions.includes(TASKS_VIEW_ALL) ||
      (viewScope !== undefined &&
        viewer.permissions.includes("task-reports:view") &&
        this.covers(viewScope, task.assigneeId));

    // Talepten gelen görevin bilgileri ve kişisi talepten yönetilir; durumu çalışılabilir
    return { canView, canEdit: canEdit && task.requestId === null, canWork };
  }

  /* ================================================================
   * Okuma
   * ================================================================ */

  async listMine(viewer: WorkTaskViewer): Promise<WorkTasksResponse> {
    const [rows, scope] = await Promise.all([
      this.repository.findMine(viewer.id),
      this.scopeOf(viewer),
    ]);
    const today = todayInIstanbul();

    return {
      assigned: rows
        .filter((row) => row.assigneeId === viewer.id)
        .map((row) => this.toListItem(viewer, row, today)),
      created: rows
        .filter((row) => row.createdById === viewer.id && row.assigneeId !== viewer.id)
        .map((row) => this.toListItem(viewer, row, today)),
      canAssign: this.canAssign(scope),
    };
  }

  /**
   * Görevlerim → Tüm görevler (kim atamış olursa olsun):
   * - "tüm görevler": herkesin görevleri (salt okunur; düzenleme kuralları değişmez)
   * - "ekibinin görevleri": yönettiği ekiplerin üyelerine atanmış görevler
   * Ekip süzgeci için ekipler de döner.
   */
  async listAll(viewer: WorkTaskViewer): Promise<WorkTaskAllResponse> {
    const today = todayInIstanbul();

    if (viewer.permissions.includes(TASKS_VIEW_ALL)) {
      const [rows, teams] = await Promise.all([this.repository.findAll(viewer.id), this.repository.findAllTeams()]);
      return {
        scope: "all",
        tasks: rows.map((row) => this.toListItem(viewer, row, today)),
        teams: teams.map((team) => ({
          id: team.id,
          name: team.name,
          memberIds: team.members.map((member) => member.userId),
        })),
      };
    }

    if (!viewer.permissions.includes(TASKS_VIEW_TEAM)) {
      throw this.forbidden("Bu listeyi görmek için \"ekibinin görevleri\" ya da \"tüm görevler\" izni gerekir.");
    }

    const teams = await this.repository.findManagedTeams(viewer.id);
    const memberIds = [...new Set(teams.flatMap((team) => team.members.map((member) => member.userId)))];
    const rows = memberIds.length > 0 ? await this.repository.findAll(viewer.id, memberIds) : [];
    return {
      scope: "team",
      tasks: rows.map((row) => this.toListItem(viewer, row, today)),
      teams: teams.map((team) => ({
        id: team.id,
        name: team.name,
        memberIds: team.members.map((member) => member.userId),
      })),
    };
  }

  /** Görev atanabilecek kişiler */
  async options(viewer: WorkTaskViewer): Promise<WorkTaskOptionsResponse> {
    const scope = await this.scopeOf(viewer);
    const teams =
      scope.kind === "all"
        ? (await this.repository.findAllTeams()).map((team) => ({
            name: team.name,
            memberIds: team.members.map((member) => member.userId),
          }))
        : scope.teams;

    const [people, projects] = await Promise.all([
      this.repository.findActivePeople(scope.kind === "all" ? undefined : [...scope.memberIds]),
      this.repository.findSelectableProjects(this.projectsWhere(viewer)),
    ]);

    const assignees: WorkTaskAssigneeOption[] = people.map((row) => ({
      ...toPerson(row),
      teams: teams.filter((team) => team.memberIds.includes(row.id)).map((team) => team.name),
    }));

    return { assignees, projects };
  }

  /** Menü rozeti: görmediği hareket olan açık görevler */
  async summary(viewer: WorkTaskViewer): Promise<{ unseen: number; assignedOpen: number }> {
    const rows = await this.repository.findWatchedOpen(viewer.id);

    return {
      unseen: rows.filter((row) =>
        isUnseen(viewer.id, row.lastActivityAt, row.lastActivityById, row.views[0]?.seenAt),
      ).length,
      assignedOpen: rows.filter((row) => row.assigneeId === viewer.id).length,
    };
  }

  async getTask(viewer: WorkTaskViewer, taskId: number, markSeen = false): Promise<WorkTaskDetail> {
    const { rights } = await this.access(viewer, taskId);

    if (markSeen) await this.repository.markSeen(taskId, viewer.id);

    const row = await this.repository.findDetail(taskId, viewer.id);
    if (!row) throw this.taskNotFound();

    const today = todayInIstanbul();

    return {
      ...this.toListItem(viewer, row, today),
      // Az önce açıldıysa görülmüş say
      ...(markSeen ? { hasUnseen: false } : {}),
      description: row.description,
      comments: row.comments.map((comment) => ({
        id: comment.id,
        author: comment.author,
        body: comment.body,
        createdAt: comment.createdAt.toISOString(),
        canDelete: comment.authorId === viewer.id || rights.canEdit,
      })),
      attachments: row.attachments.map((file) => ({
        id: file.id,
        fileName: file.fileName,
        mimeType: file.mimeType,
        size: file.size,
        uploadedBy: file.uploadedBy,
        createdAt: file.createdAt.toISOString(),
        url: createWorkTaskAttachmentUrl(file.id, viewer.id),
        canDelete: file.uploadedById === viewer.id || rights.canEdit,
      })),
      events: row.events.map((event) => ({
        id: event.id,
        type: event.type,
        actor: event.actor,
        fromValue: event.fromValue,
        toValue: event.toValue,
        createdAt: event.createdAt.toISOString(),
      })),
      canEdit: rights.canEdit,
      canWork: rights.canWork,
      canDelete: rights.canEdit,
    };
  }

  /* ================================================================
   * Yazma
   * ================================================================ */

  async create(viewer: WorkTaskViewer, input: CreateInput): Promise<WorkTaskDetail> {
    const scope = await this.scopeOf(viewer);
    await this.ensureAssignable(scope, input.assigneeId);
    if (input.projectId !== null) await this.ensureProject(viewer, input.projectId);

    const task = await this.repository.create({
      title: input.title,
      description: input.description,
      priority: input.priority,
      assigneeId: input.assigneeId,
      createdById: viewer.id,
      dueDate: input.dueDate ? toDateOnly(input.dueDate) : null,
      projectId: input.projectId,
    });

    if (input.assigneeId !== viewer.id) this.notifier.assigned(task.id, viewer.id);

    const detail = await this.getTask(viewer, task.id);
    await this.audit(viewer, "CREATE", task.id,
      `${detail.code} · ${detail.title} atandı. ` +
      `Atanan: ${detail.assignee.firstName} ${detail.assignee.lastName}, ` +
      `öncelik: ${AUDIT_PRIORITY_LABELS[detail.priority]}, ` +
      `son tarih: ${auditDate(detail.dueDate)}` +
      `${detail.project ? `, proje: ${detail.project.name}` : ""}.`);
    return detail;
  }

  async update(viewer: WorkTaskViewer, taskId: number, input: UpdateInput): Promise<WorkTaskDetail> {
    const { task, scope } = await this.access(viewer, taskId);
    const rights = this.rightsFor(viewer, scope, task);

    if (task.requestId !== null) return this.moveRequestTask(viewer, scope, task, input);
    if (!rights.canEdit) {
      throw this.forbidden("Görevin bilgilerini yalnızca görevi atayan taraf değiştirebilir.");
    }

    const data: Prisma.WorkTaskUncheckedUpdateInput = {};
    const events: WorkTaskEventInput[] = [];

    if (input.title !== undefined && input.title !== task.title) {
      data.title = input.title;
      events.push({ type: "TITLE_CHANGED", fromValue: task.title, toValue: input.title });
    }

    if (input.description !== undefined && input.description !== task.description) {
      data.description = input.description;
      events.push({ type: "DESCRIPTION_CHANGED" });
    }

    if (input.priority !== undefined && input.priority !== task.priority) {
      data.priority = input.priority;
      events.push({ type: "PRIORITY_CHANGED", fromValue: task.priority, toValue: input.priority });
    }

    const currentDue = task.dueDate ? fromDateOnly(task.dueDate) : null;
    if (input.dueDate !== undefined && input.dueDate !== currentDue) {
      data.dueDate = input.dueDate ? toDateOnly(input.dueDate) : null;
      events.push({ type: "DUE_DATE_CHANGED", fromValue: currentDue, toValue: input.dueDate });
    }

    // Proje değişikliği hareket geçmişine yazılmaz (olay türleri Proje Yönetimi ile ortak)
    let projectChange: string | null = null;
    if (input.projectId !== undefined && input.projectId !== task.projectId) {
      if (input.projectId !== null) await this.ensureProject(viewer, input.projectId);
      data.projectId = input.projectId;
      const [from, to] = await Promise.all([
        task.projectId ? this.repository.findProject(task.projectId) : null,
        input.projectId ? this.repository.findProject(input.projectId) : null,
      ]);
      projectChange = `Proje (${from?.name ?? "Yok"} → ${to?.name ?? "Yok"})`;
    }

    let newAssignee = false;
    if (input.assigneeId !== undefined && input.assigneeId !== task.assigneeId) {
      await this.ensureAssignable(scope, input.assigneeId);
      const [from, to] = await Promise.all([
        this.repository.findUserName(task.assigneeId),
        this.repository.findUserName(input.assigneeId),
      ]);
      data.assigneeId = input.assigneeId;
      events.push({
        type: "ASSIGNED",
        fromValue: from ? `${from.firstName} ${from.lastName}` : null,
        toValue: to ? `${to.firstName} ${to.lastName}` : null,
      });
      newAssignee = input.assigneeId !== viewer.id;
    }

    if (events.length === 0 && !projectChange) return this.getTask(viewer, taskId);

    await this.repository.update(taskId, viewer.id, data, events);
    if (newAssignee) this.notifier.assigned(taskId, viewer.id);

    const changes = [...events.map(describeEvent), ...(projectChange ? [projectChange] : [])];
    await this.audit(viewer, "UPDATE", taskId,
      `${workTaskCode(taskId)} · ${task.title} düzenlendi. Değişenler: ${changes.join(", ")}.`);

    return this.getTask(viewer, taskId);
  }

  async changeStatus(viewer: WorkTaskViewer, taskId: number, status: TaskStatus): Promise<WorkTaskDetail> {
    const { task, scope } = await this.access(viewer, taskId);
    const rights = this.rightsFor(viewer, scope, task);

    if (!rights.canWork) throw this.forbidden("Bu görevin durumunu değiştiremezsiniz.");
    if (status === task.status) return this.getTask(viewer, taskId);
    // Talepten gelen görevde de bütün durumlar seçilir; talebin durumu değişmez
    // (talep, Yazılım Talepleri ekranından ayrıca çözülür ya da reddedilir)

    await this.repository.update(
      taskId,
      viewer.id,
      {
        status,
        completedAt: status === "DONE" ? new Date() : null,
        closedAt: status === "DONE" || status === "CANCELLED" ? new Date() : null,
      },
      [{ type: "STATUS_CHANGED", fromValue: task.status, toValue: status }],
    );

    if (status === "DONE") this.notifier.completed(taskId, viewer.id);

    await this.audit(viewer, "UPDATE", taskId,
      `${workTaskCode(taskId)} · ${task.title} durumu değişti ` +
      `(${AUDIT_STATUS_LABELS[task.status]} → ${AUDIT_STATUS_LABELS[status]}).`);

    return this.getTask(viewer, taskId);
  }

  async remove(viewer: WorkTaskViewer, taskId: number): Promise<void> {
    const { task, scope } = await this.access(viewer, taskId);
    if (task.requestId !== null) throw this.fromRequest();
    if (!this.rightsFor(viewer, scope, task).canEdit) {
      throw this.forbidden("Görevi yalnızca görevi atayan taraf silebilir.");
    }

    const files = await this.repository.findStoredFiles(taskId);
    const assignee = await this.repository.findUserName(task.assigneeId);
    await this.repository.delete(taskId);
    for (const file of files) await removeStoredFile(file.storedName);

    await this.audit(viewer, "DELETE", taskId,
      `${workTaskCode(taskId)} · ${task.title} silindi. ` +
      `Atanan: ${assignee ? `${assignee.firstName} ${assignee.lastName}` : `Kişi #${task.assigneeId}`}, ` +
      `durum: ${AUDIT_STATUS_LABELS[task.status]}.`);
  }

  /* ---------------- Yorumlar ---------------- */

  async addComment(viewer: WorkTaskViewer, taskId: number, body: string): Promise<WorkTaskDetail> {
    const { task, rights } = await this.access(viewer, taskId);
    this.ensureWork(rights);
    await this.repository.addComment(taskId, viewer.id, body);
    // Yorumun metni kayda yazılmaz; görevin kendisinde durur
    await this.audit(viewer, "CREATE", taskId, `${workTaskCode(taskId)} · ${task.title} görevine yorum yazıldı.`, "Yorumlar");
    return this.getTask(viewer, taskId);
  }

  async deleteComment(viewer: WorkTaskViewer, commentId: number): Promise<WorkTaskDetail> {
    const comment = await this.repository.findComment(commentId);
    if (!comment) throw this.notFound("Yorum bulunamadı.");

    const { task, scope } = await this.access(viewer, comment.taskId);
    if (comment.authorId !== viewer.id && !this.rightsFor(viewer, scope, task).canEdit) {
      throw this.forbidden("Yorumu yalnızca yazan kişi ve görevi atayan taraf silebilir.");
    }

    await this.repository.deleteComment(commentId);
    await this.audit(viewer, "DELETE", comment.taskId,
      `${workTaskCode(comment.taskId)} · ${task.title} görevinden bir yorum silindi. Yorum ID: ${commentId}.`, "Yorumlar");
    return this.getTask(viewer, comment.taskId);
  }

  /* ---------------- Dosyalar ---------------- */

  async addAttachment(
    viewer: WorkTaskViewer,
    taskId: number,
    file: Express.Multer.File,
  ): Promise<WorkTaskDetail> {
    let audit: { title: string; fileName: string };

    try {
      const { task, rights } = await this.access(viewer, taskId);
      this.ensureWork(rights);

      if ((await this.repository.countAttachments(taskId)) >= WORK_TASK_ATTACHMENT_MAX) {
        throw this.invalid(`Bir göreve en fazla ${WORK_TASK_ATTACHMENT_MAX} dosya eklenebilir.`);
      }

      const fileName = cleanFileName(file.originalname);
      audit = { title: task.title, fileName };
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

    await this.audit(viewer, "CREATE", taskId,
      `${workTaskCode(taskId)} · ${audit.title} görevine “${audit.fileName}” dosyası yüklendi.`, "Dosyalar");

    return this.getTask(viewer, taskId);
  }

  async deleteAttachment(viewer: WorkTaskViewer, attachmentId: number): Promise<WorkTaskDetail> {
    const attachment = await this.repository.findAttachment(attachmentId);
    if (!attachment) throw this.notFound("Dosya bulunamadı.");

    const { task, scope } = await this.access(viewer, attachment.taskId);
    if (attachment.uploadedById !== viewer.id && !this.rightsFor(viewer, scope, task).canEdit) {
      throw this.forbidden("Dosyayı yalnızca yükleyen kişi ve görevi atayan taraf silebilir.");
    }

    await this.repository.deleteAttachment(attachmentId, attachment.taskId, viewer.id, attachment.fileName);
    await removeStoredFile(attachment.storedName);

    await this.audit(viewer, "DELETE", attachment.taskId,
      `${workTaskCode(attachment.taskId)} · ${task.title} görevinden “${attachment.fileName}” dosyası silindi.`, "Dosyalar");

    return this.getTask(viewer, attachment.taskId);
  }

  /** Dosya bağlantısı: anahtar kontrol edilir, kişinin görevi görme hakkı yeniden sınanır */
  async getAttachmentFile(attachmentId: number, token: string, permissionsOf: (id: number) => Promise<Permission[]>) {
    const viewerId = verifyWorkTaskAttachmentToken(token, attachmentId);

    if (!viewerId) {
      throw new AppError("Dosya bağlantısının süresi dolmuş. Sayfayı yenileyip tekrar deneyin.", {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "FILE_LINK_EXPIRED",
      });
    }

    const attachment = await this.repository.findAttachment(attachmentId);
    if (!attachment) throw this.notFound("Dosya bulunamadı.");

    const viewer: WorkTaskViewer = { id: viewerId, permissions: await permissionsOf(viewerId) };
    await this.access(viewer, attachment.taskId).catch(() => {
      throw this.notFound("Dosya bulunamadı.");
    });

    return {
      path: storedFilePath(attachment.storedName),
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      inline: isInlineViewable(attachment.mimeType),
    };
  }

  /* ================================================================
   * Yardımcılar
   * ================================================================ */

  /**
   * Denetim kaydı (AuditLog, modül WORK_TASK, entityId = görev id). Kişi kartı
   * ve proje kayıtlarıyla aynı biçim: "Bölüm: açıklama". Yazılamazsa işlem durmaz.
   */
  private async audit(
    viewer: WorkTaskViewer,
    action: "CREATE" | "UPDATE" | "DELETE",
    taskId: number,
    description: string,
    section = "Görev",
  ): Promise<void> {
    try {
      await auditLogService.create({
        userId: viewer.id,
        action,
        module: "WORK_TASK",
        entityId: taskId,
        details: `${section}: ${description}`,
        ipAddress: viewer.ip ?? null,
      });
    } catch (error) {
      console.error("Görev audit log kaydedilemedi:", error);
    }
  }

  /** Görev var mı ve kişi görebilir mi; göremiyorsa "bulunamadı" (varlığı sızmasın) */
  private async access(viewer: WorkTaskViewer, taskId: number) {
    const task = await this.repository.findAccess(taskId);
    if (!task) throw this.taskNotFound();

    const scope = await this.scopeOf(viewer);
    let rights = this.rightsFor(viewer, scope, task);
    if (!rights.canView && viewer.permissions.includes("task-reports:view")) {
      rights = this.rightsFor(viewer, scope, task, await this.viewScopeOf(viewer));
    }
    if (!rights.canView) throw this.taskNotFound();

    return { task, scope, rights };
  }

  /** Yorum ve dosya: atanan kişi ve atayan taraf (salt okunur görenler değil) */
  private ensureWork(rights: Rights): void {
    if (!rights.canWork) throw this.forbidden("Bu görevi yalnızca görüntüleme yetkiniz var.");
  }

  /**
   * Görevle ilişkilendirilebilecek projeler: kişinin görebildiği aktif projeler.
   * Bütün projeleri görenler (Tüm projeleri yönet, Proje raporu) ve "Bütün
   * görevleri yönet" izni olanlar bütün aktif projeleri seçebilir.
   */
  private projectsWhere(viewer: WorkTaskViewer): Prisma.ProjectWhereInput {
    const seesAll = (["projects:admin", "projects:report", WORK_TASKS_MANAGE_ALL] as Permission[]).some(
      (permission) => viewer.permissions.includes(permission),
    );
    if (seesAll) return {};

    return {
      OR: [
        { members: { some: { userId: viewer.id } } },
        { teams: { some: { team: { members: { some: { userId: viewer.id } } } } } },
      ],
    };
  }

  private async ensureProject(viewer: WorkTaskViewer, projectId: number): Promise<void> {
    const allowed = await this.repository.findSelectableProjects({
      AND: [{ id: projectId }, this.projectsWhere(viewer)],
    });
    if (allowed.length === 0) {
      throw this.invalid("Seçilen proje bulunamadı, arşivde ya da bu projeyi göremiyorsunuz.", "projectId");
    }
  }

  private async ensureAssignable(scope: WorkTaskScope, assigneeId: number): Promise<void> {
    if (!this.canAssign(scope)) {
      throw this.forbidden("Görev atamak için bir ekibin yöneticisi olmanız gerekir.");
    }
    if (!this.covers(scope, assigneeId)) {
      throw this.invalid("Yalnızca yönettiğiniz ekiplerin üyelerine görev atayabilirsiniz.", "assigneeId");
    }
    if (!(await this.repository.isActiveUser(assigneeId))) {
      throw this.invalid("Seçilen kişi bulunamadı ya da aktif değil.", "assigneeId");
    }
  }

  private toListItem(viewer: WorkTaskViewer, row: WorkTaskListRow, today: string): WorkTaskListItem {
    const dueDate = row.dueDate ? fromDateOnly(row.dueDate) : null;
    const open = OPEN_WORK_TASK_STATUSES.includes(row.status);
    const watching = row.assigneeId === viewer.id || row.createdById === viewer.id;

    return {
      id: row.id,
      code: workTaskCode(row.id),
      title: row.title,
      status: row.status,
      priority: row.priority,
      assignee: toPerson(row.assignee),
      createdBy: toPerson(row.createdBy),
      project: row.project,
      request: requestLink(row.request),
      dueDate,
      isOverdue: open && dueDate !== null && dueDate < today,
      commentCount: row._count.comments,
      attachmentCount: row._count.attachments,
      completedAt: row.completedAt?.toISOString() ?? null,
      closedAt: row.closedAt?.toISOString() ?? null,
      lastActivityAt: row.lastActivityAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      hasUnseen:
        watching &&
        open &&
        isUnseen(viewer.id, row.lastActivityAt, row.lastActivityById, row.views[0]?.seenAt),
    };
  }

  /**
   * Talepten gelen görev: yalnızca kişi değişir (panoda sürükleme) ve talep o
   * kişiye yönlendirilir; görev talepten eşlenir. Diğer bilgiler talepten değişir.
   */
  private async moveRequestTask(
    viewer: WorkTaskViewer,
    scope: WorkTaskScope,
    task: WorkTaskAccessRow,
    input: UpdateInput,
  ): Promise<WorkTaskDetail> {
    const { assigneeId, ...others } = input;
    if (assigneeId === undefined || Object.values(others).some((value) => value !== undefined)) {
      throw this.fromRequest();
    }
    if (assigneeId === task.assigneeId) return this.getTask(viewer, task.id);
    if (!this.canEditTask(viewer, scope, task)) {
      throw this.forbidden("Görevi yalnızca görevi atayan taraf aktarabilir.");
    }
    if (!this.reassignRequest || !this.canReassignRequest(viewer, task.assigneeId)) {
      throw this.forbidden("Bu görev bir yazılım talebinden geliyor; talebi yönlendirme yetkiniz yok.");
    }
    if (!OPEN_WORK_TASK_STATUSES.includes(task.status)) {
      throw this.invalid("Kapanmış görev başkasına aktarılamaz.");
    }
    await this.ensureAssignable(scope, assigneeId);

    // Talep servisi kendi kurallarını uygular, e-postasını gönderir ve görevi eşler
    await this.reassignRequest(viewer, task.requestId!, assigneeId);

    return this.getTask(viewer, task.id);
  }

  private fromRequest(): AppError {
    return this.invalid(
      "Bu görev bir yazılım talebinden geliyor. Kişisi ve bilgileri talep ekranından değişir.",
    );
  }

  private taskNotFound(): AppError {
    return this.notFound("Görev bulunamadı.");
  }

  private notFound(message: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code: "WORK_TASK_NOT_FOUND" });
  }

  private forbidden(message: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.FORBIDDEN, code: "FORBIDDEN" });
  }

  private invalid(message: string, field?: string): AppError {
    return new AppError(message, {
      statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: "WORK_TASK_INVALID",
      errors: field ? [{ field, message }] : undefined,
    });
  }
}

/** Görevin kodu: "G-12" */
export function workTaskCode(id: number): string {
  return `G-${id}`;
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

/** "2026-12-20" → "20.12.2026", boşsa "Yok" */
function auditDate(value: string | null | undefined): string {
  if (!value) return "Yok";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

/** Hareket geçmişi olayının denetim kaydındaki karşılığı */
export function describeEvent(event: WorkTaskEventInput): string {
  switch (event.type) {
    case "STATUS_CHANGED":
      return `Durum (${AUDIT_STATUS_LABELS[event.fromValue as TaskStatus]} → ${AUDIT_STATUS_LABELS[event.toValue as TaskStatus]})`;
    case "TITLE_CHANGED":
      return `Başlık (${event.fromValue} → ${event.toValue})`;
    case "DESCRIPTION_CHANGED":
      return "Açıklama";
    case "PRIORITY_CHANGED":
      return `Öncelik (${AUDIT_PRIORITY_LABELS[event.fromValue as TaskPriority]} → ${AUDIT_PRIORITY_LABELS[event.toValue as TaskPriority]})`;
    case "DUE_DATE_CHANGED":
      return `Son tarih (${auditDate(event.fromValue)} → ${auditDate(event.toValue)})`;
    case "ASSIGNED":
      return `Atanan kişi (${event.fromValue ?? "Yok"} → ${event.toValue ?? "Yok"})`;
    default:
      return event.type;
  }
}

/** Görevin bağlı olduğu talep: numarasıyla */
export function requestLink(
  request: { id: number; createdAt: Date } | null,
): WorkTaskRequestLink | null {
  return request ? { id: request.id, number: requestNumber(request.id, request.createdAt) } : null;
}
