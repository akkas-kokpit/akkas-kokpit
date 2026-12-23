import type { RequestPriority, RequestStatus, TaskPriority, TaskStatus } from "../generated/prisma/client.js";
import {
  OPEN_WORK_TASK_STATUSES,
  type WorkTaskEventInput,
  type WorkTaskRepository,
} from "../repositories/work-task.repository.js";
import { fromDateOnly, toDateOnly } from "../utils/istanbul-date.js";
import { requestNumber } from "../utils/request-sla.js";
import { auditLogService } from "./audit-log.service.js";
import { describeEvent, workTaskCode } from "./work-task.service.js";

/**
 * Talepten açılan görevlerde "atayan" bu ekibin yöneticisidir
 * (yazılım talepleri yazılım ekibince karşılanır).
 */
export const REQUEST_TASK_TEAM_NAME = "Yazılım Ekibi";

const PRIORITY: Record<RequestPriority, TaskPriority> = {
  LOW: "LOW",
  NORMAL: "NORMAL",
  HIGH: "HIGH",
};

const istanbulDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Yazılım talebi → Görev Yönetimi.
 *
 * - Talep "İşleme alındı" olunca karşılayan kişiye "Yapılacak" bir görev açılır
 *   (Yeni talepten görev açılmaz; bu özellikten önceki talepler de görev olmaz).
 * - Talep başka kişiye yönlendirilirse görev de o kişiye geçer.
 * - Çözüldü → Tamamlandı; Reddedildi / Geri çekildi → İptal (görev açıksa).
 * - Görevin durumu Görev Yönetimi'nde serbestçe değişir; talebe yansımaz
 *   (görev kapansa da talep "İşleme alındı" kalır).
 * - Sonuçlanan talep yeniden işleme alınırsa görev yeniden "Yapılacak" olur.
 * - Başlık, aciliyet ve hedef tarih talepten gelir.
 * - Görev e-postası gönderilmez (talep kendi e-postalarını gönderir).
 *
 * Görev tarafındaki hata talep işlemini bozmaz; yalnızca loglanır.
 */
export class RequestWorkTaskSync {
  constructor(private readonly repository: WorkTaskRepository) {}

  /**
   * @param change.canCreate Görev yoksa açılsın mı: talep "İşleme alındı"ya geçerken
   * @param change.reopened Sonuçlanmış talep yeniden işleme alındı: kapalı görev açılır
   */
  async sync(
    requestId: number,
    actorId: number,
    change: { canCreate?: boolean; reopened?: boolean } = {},
  ): Promise<void> {
    try {
      await this.run(requestId, actorId, change.canCreate ?? false, change.reopened ?? false);
    } catch (error) {
      console.error(`Talep ${requestId} görevle eşlenemedi:`, error);
    }
  }

  private async run(
    requestId: number,
    actorId: number,
    canCreate: boolean,
    reopened: boolean,
  ): Promise<void> {
    const request = await this.repository.findRequestForTask(requestId);
    if (!request) return;

    const task = await this.repository.findByRequest(requestId);
    const number = requestNumber(request.id, request.createdAt);
    const dueDate = istanbulDate.format(request.dueAt);

    if (!task) {
      if (!canCreate || request.status !== "IN_PROGRESS" || request.assigneeId === null) return;

      const managerId = await this.repository.findTeamManagerId(REQUEST_TASK_TEAM_NAME);
      const createdById = managerId ?? actorId;

      const created = await this.repository.create({
        title: request.title,
        description: request.description,
        priority: PRIORITY[request.priority],
        assigneeId: request.assigneeId,
        createdById,
        dueDate: toDateOnly(dueDate),
        projectId: null,
        requestId: request.id,
      });

      await this.audit(actorId, "CREATE", created.id,
        `${workTaskCode(created.id)} · ${request.title} yazılım talebinden (${number}) oluşturuldu.`);
      return;
    }

    const data: Parameters<WorkTaskRepository["update"]>[2] = {};
    const events: WorkTaskEventInput[] = [];

    if (request.title !== task.title) {
      data.title = request.title;
      events.push({ type: "TITLE_CHANGED", fromValue: task.title, toValue: request.title });
    }

    const priority = PRIORITY[request.priority];
    if (priority !== task.priority) {
      data.priority = priority;
      events.push({ type: "PRIORITY_CHANGED", fromValue: task.priority, toValue: priority });
    }

    const currentDue = task.dueDate ? fromDateOnly(task.dueDate) : null;
    if (dueDate !== currentDue) {
      data.dueDate = toDateOnly(dueDate);
      events.push({ type: "DUE_DATE_CHANGED", fromValue: currentDue, toValue: dueDate });
    }

    // Talepten kişi kaldırılırsa görev son kişide kalır
    if (request.assigneeId !== null && request.assigneeId !== task.assigneeId) {
      const [from, to] = await Promise.all([
        this.repository.findUserName(task.assigneeId),
        this.repository.findUserName(request.assigneeId),
      ]);
      data.assigneeId = request.assigneeId;
      events.push({
        type: "ASSIGNED",
        fromValue: from ? `${from.firstName} ${from.lastName}` : null,
        toValue: to ? `${to.firstName} ${to.lastName}` : null,
      });
    }

    const status = targetStatus(request.status, task.status, reopened);
    if (status !== task.status) {
      const now = new Date();
      data.status = status;
      data.completedAt = status === "DONE" ? now : null;
      data.closedAt = OPEN_WORK_TASK_STATUSES.includes(status) ? null : now;
      events.push({ type: "STATUS_CHANGED", fromValue: task.status, toValue: status });
    }

    if (events.length === 0) return;

    await this.repository.update(task.id, actorId, data, events);
    await this.audit(actorId, "UPDATE", task.id,
      `${workTaskCode(task.id)} · ${request.title} yazılım talebinden (${number}) güncellendi. ` +
      `Değişenler: ${events.map(describeEvent).join(", ")}.`);
  }

  private async audit(
    userId: number,
    action: "CREATE" | "UPDATE",
    taskId: number,
    details: string,
  ): Promise<void> {
    try {
      await auditLogService.create({
        userId,
        action,
        module: "WORK_TASK",
        entityId: taskId,
        details: `Görev: ${details}`,
        ipAddress: null,
      });
    } catch (error) {
      console.error("Görev audit log kaydedilemedi:", error);
    }
  }
}

/**
 * Talebin durumuna göre görevin olması gereken durumu. Görevi kişi Görev
 * Yönetimi'nde zaten kapattıysa (Tamamlandı / İptal) kapanış ona bırakılır.
 */
function targetStatus(request: RequestStatus, current: TaskStatus, reopened: boolean): TaskStatus {
  const open = OPEN_WORK_TASK_STATUSES.includes(current);
  switch (request) {
    case "DONE":
      return open ? "DONE" : current;
    case "REJECTED":
    case "CANCELLED":
      return open ? "CANCELLED" : current;
    case "IN_PROGRESS":
      // Yalnız talep yeniden açılınca kapalı görev yeniden açılır
      return reopened && !open ? "TODO" : current;
    case "NEW":
      return current;
  }
}
