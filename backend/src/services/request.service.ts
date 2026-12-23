import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import type {
  Prisma,
  RequestPriority,
  RequestStatus,
} from "../generated/prisma/client.js";
import type {
  RequestDetailRow,
  RequestEventInput,
  RequestListRow,
  RequestPersonRow,
  RequestRepository,
} from "../repositories/request.repository.js";
import type {
  RequestDetail,
  RequestListItem,
  RequestListResponse,
  RequestPeopleResponse,
  RequestPerson,
  RequestSummary,
  RequestUnreadReply,
  RequestView,
} from "../types/request.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  cleanFileName,
  isInlineViewable,
  mimeForFile,
  removeStoredFile,
  storedFilePath,
} from "../utils/report-storage.js";
import {
  createRequestAttachmentUrl,
  verifyRequestAttachmentToken,
} from "../utils/request-attachment-url.js";
import { buildRequestsWorkbook } from "../utils/request-excel.js";
import { computeDueAt, isOpenStatus, requestNumber } from "../utils/request-sla.js";
import type { RequestNotifier } from "./request-notifications.js";
import type { RequestWorkTaskSync } from "./request-work-task-sync.js";

/** İsteği yapan kişi: id ve izinleri (oturumdan) */
export type RequestViewer = { id: number; permissions: readonly Permission[] };

export type CreateRequestInput = {
  title: string;
  description: string;
  priority: RequestPriority;
  /** Talebi kimin karşılayacağı; null ise yöneticilere düşer */
  assigneeId: number | null;
};

export const REQUEST_ATTACHMENT_MAX = 10;

const STATUS_LABELS: Record<RequestStatus, string> = {
  NEW: "Yeni",
  IN_PROGRESS: "İşlemde",
  DONE: "Çözüldü",
  REJECTED: "Reddedildi",
  CANCELLED: "Geri çekildi",
};

const EXCERPT_LENGTH = 140;

type AccessRow = NonNullable<Awaited<ReturnType<RequestRepository["findAccess"]>>>;

/**
 * Talepler. Kurallar:
 * - Herkes talep açar ve kimin karşılayacağını seçer ("Bilmiyorum" → yöneticiler).
 * - Atanan kişi işleme alır, çözer ya da gerekçesiyle reddeder; başkasına devredebilir.
 * - Talep eden açıkken talebini geri çekebilir.
 * - "Talepleri yönet" izni olanlar tüm talepleri görür ve yönetir.
 */
export class RequestService {
  constructor(
    private readonly repository: RequestRepository,
    private readonly notifier: RequestNotifier,
    /** Görev Yönetimi: işleme alınan talep karşılayan kişinin görevlerine düşer */
    private readonly taskSync?: RequestWorkTaskSync,
  ) {}

  /* ---------------- Okuma ---------------- */

  async list(viewer: RequestViewer, view: RequestView): Promise<RequestListResponse> {
    const canManage = this.canManage(viewer);
    const base = this.repository.visibleWhere(viewer.id, canManage);
    const views = this.viewFilters(viewer.id);

    const [rows, all, mine, assigned, unread] = await Promise.all([
      this.repository.findMany(viewer.id, { AND: [base, views[view]] }),
      this.repository.count({ AND: [base, views.all] }),
      this.repository.count({ AND: [base, views.mine] }),
      this.repository.count({ AND: [base, views.assigned] }),
      this.repository.findUnreadReplies(viewer.id, canManage),
    ]);

    const now = new Date();
    const unreadById = new Map(unread.map((item) => [item.requestId, item.count]));

    return {
      requests: rows.map((row) => this.toListItem(row, now, unreadById.get(row.id) ?? 0)),
      counts: { all, mine, assigned },
      canManage,
    };
  }

  async get(viewer: RequestViewer, id: number): Promise<RequestDetail> {
    const row = await this.repository.findDetail(id, viewer.id);

    if (!row || !this.canView(viewer, row)) {
      throw this.notFound();
    }

    // Talebi açtı: şimdiye kadarki yanıtlar okunmuş sayılır (zil ve rozet düşer)
    await this.repository.markSeen(id, viewer.id);

    return this.toDetail(viewer, row);
  }

  async summary(viewer: RequestViewer): Promise<RequestSummary> {
    const canManage = this.canManage(viewer);
    const [[assignedOpen, unassignedNew], unread] = await Promise.all([
      this.repository.countSummary(viewer.id, canManage),
      this.repository.findUnreadReplies(viewer.id, canManage),
    ]);
    const newReplies = unread.reduce((sum, item) => sum + item.count, 0);
    return { assignedOpen, unassignedNew, newReplies };
  }

  /** Okunmamış yanıtı olan talepler (zil, Bildirimler sayfası) */
  async unreadReplies(viewer: RequestViewer): Promise<RequestUnreadReply[]> {
    const rows = await this.repository.findUnreadReplies(viewer.id, this.canManage(viewer));
    return rows.map((row) => ({
      requestId: row.requestId,
      number: requestNumber(row.requestId, row.requestCreatedAt),
      title: row.title,
      count: row.count,
      lastAuthor: row.lastComment
        ? `${row.lastComment.author.firstName} ${row.lastComment.author.lastName}`.trim()
        : null,
      preview: row.lastComment ? excerptOf(row.lastComment.body) : "",
      lastAt: row.lastComment?.createdAt.toISOString() ?? null,
    }));
  }

  async people(): Promise<RequestPeopleResponse> {
    const rows = await this.repository.findActivePeople();
    return { people: rows.map(toPerson) };
  }

  /* ---------------- Oluşturma ---------------- */

  async create(viewer: RequestViewer, input: CreateRequestInput): Promise<RequestDetail> {
    if (input.assigneeId === viewer.id) {
      throw this.invalid("Talebi kendinize gönderemezsiniz.", "assigneeId");
    }
    if (input.assigneeId !== null && !(await this.repository.findPerson(input.assigneeId))) {
      throw this.invalid("Seçilen kişi bulunamadı ya da pasif.", "assigneeId");
    }

    const now = new Date();
    const request = await this.repository.create(
      {
        title: input.title,
        description: input.description,
        priority: input.priority,
        requesterId: viewer.id,
        assigneeId: input.assigneeId,
        dueAt: computeDueAt(now, input.priority),
        createdAt: now,
        lastActivityAt: now,
      },
      viewer.id,
    );

    this.notifier.created(request.id, viewer.id);

    return this.get(viewer, request.id);
  }

  /* ---------------- Yanıtlar ---------------- */

  async addComment(
    viewer: RequestViewer,
    id: number,
    body: string,
    internal: boolean,
  ): Promise<RequestDetail> {
    const request = await this.access(viewer, id);

    if (request.status === "CANCELLED") {
      throw this.invalid("Geri çekilmiş talebe yanıt yazılamaz.");
    }
    if (internal && !this.canSeeInternal(viewer, request)) {
      throw this.forbidden("İç notu yalnızca talebi karşılayan kişi ve yöneticiler yazabilir.");
    }

    await this.repository.addComment(id, viewer.id, body, internal);

    if (!internal) {
      this.notifier.commented(id, viewer.id, body);
    }

    return this.get(viewer, id);
  }

  /* ---------------- Durum ---------------- */

  async changeStatus(
    viewer: RequestViewer,
    id: number,
    to: RequestStatus,
    note?: string,
  ): Promise<RequestDetail> {
    const request = await this.access(viewer, id);
    const from = request.status;
    const text = note?.trim() || undefined;
    const now = new Date();

    if (from === to) {
      throw this.invalid(`Talep zaten “${STATUS_LABELS[to]}” durumunda.`);
    }

    if (to === "CANCELLED") {
      if (request.requesterId !== viewer.id) {
        throw this.forbidden("Talebi yalnızca açan kişi geri çekebilir.");
      }
      if (!isOpenStatus(from)) {
        throw this.invalid("Sonuçlanmış talep geri çekilemez.");
      }
    } else {
      if (!this.canWork(viewer, request)) {
        throw this.forbidden("Durumu yalnızca talebi karşılayan kişi ve yöneticiler değiştirebilir.");
      }
      if (to === "NEW") {
        throw this.invalid("Talep “Yeni” durumuna geri alınamaz.");
      }
      if (from === "CANCELLED") {
        throw this.invalid("Geri çekilmiş talep yeniden açılamaz; yeni talep oluşturulmalı.");
      }
      if (!isOpenStatus(from) && to !== "IN_PROGRESS") {
        throw this.invalid("Sonuçlanmış talep yalnızca yeniden açılabilir.");
      }
      if (to === "REJECTED" && !text) {
        throw this.invalid("Reddetme gerekçesi zorunludur.", "note");
      }
    }

    const data: Prisma.RequestUncheckedUpdateInput = { status: to };
    const events: RequestEventInput[] = [
      { type: "STATUS_CHANGED", actorId: viewer.id, fromValue: from, toValue: to },
    ];

    if (!isOpenStatus(to)) {
      data.closedAt = now;
    } else if (!isOpenStatus(from)) {
      // Yeniden açıldı: hedef süre baştan başlar
      data.closedAt = null;
      data.dueAt = computeDueAt(now, request.priority);
      data.dueSoonMailedAt = null;
      data.overdueMailedAt = null;
    }

    // Atanmamış talebi işleme alan yönetici talebi üstlenir
    if (to === "IN_PROGRESS" && request.assigneeId === null) {
      data.assigneeId = viewer.id;
      events.push({ type: "ASSIGNED", actorId: viewer.id, toValue: String(viewer.id) });
    }

    await this.repository.update(
      request.id,
      data,
      events,
      text ? { authorId: viewer.id, body: text, isInternal: false } : undefined,
    );

    this.notifier.statusChanged(request.id, viewer.id, to, text ?? null);
    await this.taskSync?.sync(request.id, viewer.id, {
      canCreate: to === "IN_PROGRESS",
      reopened: to === "IN_PROGRESS" && !isOpenStatus(from),
    });

    return this.get(viewer, id);
  }

  /* ---------------- Atama, aciliyet ---------------- */

  /**
   * Yönetici herkese atar; atanan kişi talebi başkasına devreder (takipçi olarak kalır).
   * Not yazıldıysa atamayla birlikte talebin yazışmasına eklenir (talep eden de görür).
   */
  async assign(
    viewer: RequestViewer,
    id: number,
    assigneeId: number | null,
    note?: string,
  ): Promise<RequestDetail> {
    const request = await this.access(viewer, id);
    const canManage = this.canManage(viewer);

    if (!canManage && request.assigneeId !== viewer.id) {
      throw this.forbidden("Talebi yalnızca karşılayan kişi devredebilir; atamayı yöneticiler yapar.");
    }
    if (!isOpenStatus(request.status)) {
      throw this.invalid("Sonuçlanmış talep başkasına atanamaz.");
    }
    if (request.assigneeId === assigneeId) {
      throw this.invalid("Talep zaten bu kişide.");
    }
    // Talep, bilgi ya da işlem için talep eden kişiye de geri yönlendirilebilir
    if (assigneeId !== null && !(await this.repository.findPerson(assigneeId))) {
      throw this.invalid("Seçilen kişi bulunamadı ya da pasif.", "assigneeId");
    }

    const text = note?.trim() || undefined;

    await this.repository.update(
      request.id,
      { assigneeId },
      [
        {
          type: "ASSIGNED",
          actorId: viewer.id,
          fromValue: request.assigneeId === null ? null : String(request.assigneeId),
          toValue: assigneeId === null ? null : String(assigneeId),
        },
      ],
      text ? { authorId: viewer.id, body: text, isInternal: false } : undefined,
    );

    // Devreden kişi talebi görmeye devam etsin: takipçi olur
    if (
      request.assigneeId === viewer.id &&
      !canManage &&
      !request.followers.some((item) => item.userId === viewer.id)
    ) {
      await this.repository.addFollower(request.id, viewer.id, viewer.id);
    }

    if (assigneeId !== null) this.notifier.assigned(request.id, viewer.id);
    await this.taskSync?.sync(request.id, viewer.id);

    return this.get(viewer, id);
  }

  async changePriority(
    viewer: RequestViewer,
    id: number,
    priority: RequestPriority,
  ): Promise<RequestDetail> {
    const request = await this.access(viewer, id);

    if (!this.canWork(viewer, request)) {
      throw this.forbidden("Aciliyeti yalnızca talebi karşılayan kişi ve yöneticiler değiştirebilir.");
    }
    if (!isOpenStatus(request.status)) {
      throw this.invalid("Sonuçlanmış talebin aciliyeti değiştirilemez.");
    }
    if (request.priority === priority) {
      throw this.invalid("Aciliyet zaten bu.");
    }

    await this.repository.update(
      id,
      {
        priority,
        dueAt: computeDueAt(request.createdAt, priority),
        dueSoonMailedAt: null,
        overdueMailedAt: null,
      },
      [
        {
          type: "PRIORITY_CHANGED",
          actorId: viewer.id,
          fromValue: request.priority,
          toValue: priority,
        },
      ],
    );
    await this.taskSync?.sync(id, viewer.id);

    return this.get(viewer, id);
  }

  /* ---------------- Dosyalar ---------------- */

  async addAttachment(
    viewer: RequestViewer,
    id: number,
    file: Express.Multer.File,
  ): Promise<RequestDetail> {
    try {
      const request = await this.access(viewer, id);

      if (request.status === "CANCELLED") {
        throw this.invalid("Geri çekilmiş talebe dosya eklenemez.");
      }
      if ((await this.repository.countAttachments(id)) >= REQUEST_ATTACHMENT_MAX) {
        throw this.invalid(`Bir talebe en fazla ${REQUEST_ATTACHMENT_MAX} dosya eklenebilir.`);
      }

      const fileName = cleanFileName(file.originalname);
      await this.repository.createAttachment({
        requestId: id,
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

    return this.get(viewer, id);
  }

  async deleteAttachment(viewer: RequestViewer, attachmentId: number): Promise<RequestDetail> {
    const attachment = await this.repository.findAttachment(attachmentId);

    if (!attachment || !this.canView(viewer, attachment.request)) {
      throw new AppError("Dosya bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ATTACHMENT_NOT_FOUND",
      });
    }

    const canDelete =
      this.canManage(viewer) ||
      (attachment.uploadedById === viewer.id && isOpenStatus(attachment.request.status));

    if (!canDelete) {
      throw this.forbidden("Dosyayı yalnızca yükleyen kişi, talep açıkken silebilir.");
    }

    await this.repository.deleteAttachment(
      attachment.id,
      attachment.requestId,
      attachment.fileName,
      viewer.id,
    );
    await removeStoredFile(attachment.storedName);

    return this.get(viewer, attachment.requestId);
  }

  /** Bağlantıdaki anahtarla dosyayı açma (oturum başlığı olmadan) */
  async getAttachmentFile(attachmentId: number, token: string) {
    const viewerId = verifyRequestAttachmentToken(token, attachmentId);

    if (!viewerId) {
      throw new AppError(
        "Dosya bağlantısının süresi dolmuş. Sayfayı yenileyip tekrar deneyin.",
        { statusCode: HTTP_STATUS.FORBIDDEN, code: "FILE_LINK_EXPIRED" },
      );
    }

    const attachment = await this.repository.findAttachment(attachmentId);
    const viewer: RequestViewer = {
      id: viewerId,
      permissions: await this.repository.findPermissions(viewerId),
    };

    if (!attachment || !this.canView(viewer, attachment.request)) {
      throw new AppError("Dosya bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ATTACHMENT_NOT_FOUND",
      });
    }

    return {
      path: storedFilePath(attachment.storedName),
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      inline: isInlineViewable(attachment.mimeType),
    };
  }

  /* ---------------- Excel ---------------- */

  async exportExcel(viewer: RequestViewer, view: RequestView): Promise<Buffer> {
    if (!this.canManage(viewer)) {
      throw this.forbidden("Excel'e aktarmak için “Talepleri yönet” yetkisi gerekiyor.");
    }

    const rows = await this.repository.findMany(viewer.id, this.viewFilters(viewer.id)[view]);
    const now = new Date();
    return buildRequestsWorkbook(rows.map((row) => this.toListItem(row, now)));
  }

  /* ---------------- Yetki yardımcıları ---------------- */

  private canManage(viewer: RequestViewer): boolean {
    return viewer.permissions.includes("requests:manage");
  }

  private canView(
    viewer: RequestViewer,
    request: { requesterId: number; assigneeId: number | null; followers: { userId: number }[] },
  ): boolean {
    return (
      this.canManage(viewer) ||
      request.requesterId === viewer.id ||
      request.assigneeId === viewer.id ||
      request.followers.some((item) => item.userId === viewer.id)
    );
  }

  /** Talep üzerinde çalışabilir: atanan kişi ya da yönetici */
  /**
   * İç notlar talep edenden gizlidir: talep kendisine geri yönlendirilmiş olsa
   * bile talep eden iç notları görmez ve yazamaz (yönetici değilse).
   */
  private canSeeInternal(
    viewer: RequestViewer,
    request: { requesterId: number; assigneeId: number | null },
  ): boolean {
    return this.canManage(viewer) || (this.canWork(viewer, request) && request.requesterId !== viewer.id);
  }

  private canWork(viewer: RequestViewer, request: { assigneeId: number | null }): boolean {
    return this.canManage(viewer) || request.assigneeId === viewer.id;
  }

  private async access(viewer: RequestViewer, id: number): Promise<AccessRow> {
    const request = await this.repository.findAccess(id);
    if (!request || !this.canView(viewer, request)) throw this.notFound();
    return request;
  }

  private viewFilters(viewerId: number): Record<RequestView, Prisma.RequestWhereInput> {
    return {
      all: {},
      mine: { requesterId: viewerId },
      // Bana gelenler: şu an bende olan talepler
      assigned: { assigneeId: viewerId },
    };
  }

  /* ---------------- Dönüştürme ---------------- */

  private toListItem(row: RequestListRow, now: Date, unreadReplies = 0): RequestListItem {
    return {
      id: row.id,
      number: requestNumber(row.id, row.createdAt),
      title: row.title,
      excerpt: excerptOf(row.description),
      priority: row.priority,
      status: row.status,
      requester: toPerson(row.requester),
      assignee: row.assignee ? toPerson(row.assignee) : null,
      dueAt: row.dueAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      closedAt: row.closedAt?.toISOString() ?? null,
      lastActivityAt: row.lastActivityAt.toISOString(),
      isOverdue: isOpenStatus(row.status) && row.dueAt.getTime() < now.getTime(),
      attachmentCount: row._count.attachments,
      commentCount: row._count.comments,
      isFollowing: row.followers.length > 0,
      unreadReplies,
    };
  }

  private toDetail(viewer: RequestViewer, row: RequestDetailRow): RequestDetail {
    const canManage = this.canManage(viewer);
    const canWork = this.canWork(viewer, row);
    const isRequester = row.requesterId === viewer.id;
    const canInternal = this.canSeeInternal(viewer, row);
    const open = isOpenStatus(row.status);

    const listRow: RequestListRow = {
      ...row,
      followers: row.followers.filter((item) => item.userId === viewer.id),
    };

    return {
      ...this.toListItem(listRow, new Date()),
      description: row.description,
      followers: row.followers.map((item) => toPerson(item.user)),
      attachments: row.attachments.map((item) => ({
        id: item.id,
        fileName: item.fileName,
        mimeType: item.mimeType,
        size: item.size,
        uploadedBy: item.uploadedBy,
        createdAt: item.createdAt.toISOString(),
        url: createRequestAttachmentUrl(item.id, viewer.id),
        canDelete: canManage || (item.uploadedById === viewer.id && open),
      })),
      // İç notları yalnızca talebi karşılayan kişi ve yöneticiler görür (talep eden görmez)
      comments: row.comments
        .filter((item) => canInternal || !item.isInternal)
        .map((item) => ({
          id: item.id,
          author: item.author,
          body: item.body,
          isInternal: item.isInternal,
          createdAt: item.createdAt.toISOString(),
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
        canWork,
        canManage,
        canInternal,
        canCancel: isRequester && open,
        canComment: row.status !== "CANCELLED",
        isRequester,
      },
    };
  }

  /* ---------------- Hatalar ---------------- */

  private notFound(): AppError {
    return new AppError("Talep bulunamadı.", {
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: "REQUEST_NOT_FOUND",
    });
  }

  private forbidden(message: string): AppError {
    return new AppError(message, {
      statusCode: HTTP_STATUS.FORBIDDEN,
      code: "FORBIDDEN",
    });
  }

  private invalid(message: string, field?: string): AppError {
    return new AppError(message, {
      statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: "REQUEST_INVALID",
      errors: field ? [{ field, message }] : undefined,
    });
  }
}

/* ---------------- Yardımcılar ---------------- */

export function toPerson(row: RequestPersonRow): RequestPerson {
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

function excerptOf(description: string): string {
  const firstLine = description.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const text = firstLine.trim();
  return text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH - 1)}…` : text;
}
