import { prisma } from "../config/env.js";
import type { Permission } from "../constants/permissions.js";
import type {
  Prisma,
  RequestEventType,
  RequestStatus,
} from "../generated/prisma/client.js";
import {
  collectPermissions,
  permissionHolderWhere,
  PERMISSION_SOURCES,
} from "../utils/effective-permissions.js";

/** Kişi bilgisi: ad, unvan, şirket ve dahili numara (kişi kartından) */
export const requestPersonSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  profile: {
    select: {
      extension: true,
      jobTitle: { select: { nameTr: true } },
      company: { select: { name: true } },
    },
  },
} satisfies Prisma.UserSelect;

export type RequestPersonRow = Prisma.UserGetPayload<{
  select: typeof requestPersonSelect;
}>;

const smallPersonSelect = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;

function listInclude(viewerId: number) {
  return {
    requester: { select: requestPersonSelect },
    assignee: { select: requestPersonSelect },
    followers: { where: { userId: viewerId }, select: { userId: true } },
    _count: {
      select: {
        attachments: true,
        comments: { where: { isInternal: false } },
      },
    },
  } satisfies Prisma.RequestInclude;
}

export type RequestListRow = Prisma.RequestGetPayload<{
  include: ReturnType<typeof listInclude>;
}>;

function detailInclude(viewerId: number) {
  return {
    ...listInclude(viewerId),
    followers: {
      select: { userId: true, user: { select: requestPersonSelect } },
      orderBy: { createdAt: "asc" },
    },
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
  } satisfies Prisma.RequestInclude;
}

export type RequestDetailRow = Prisma.RequestGetPayload<{
  include: ReturnType<typeof detailInclude>;
}>;

/** Bildirim e-postası için gereken bilgiler */
const notificationInclude = {
  requester: { select: requestPersonSelect },
  assignee: { select: requestPersonSelect },
  followers: { select: { user: { select: { id: true, email: true, isActive: true } } } },
} satisfies Prisma.RequestInclude;

export type RequestNotificationRow = Prisma.RequestGetPayload<{
  include: typeof notificationInclude;
}>;

export type RequestEventInput = {
  type: RequestEventType;
  actorId: number | null;
  fromValue?: string | null;
  toValue?: string | null;
};

const OPEN_STATUSES: RequestStatus[] = ["NEW", "IN_PROGRESS"];

export class RequestRepository {
  /** Kişinin görebildiği talepler: yönetici hepsini, diğerleri kendisiyle ilgili olanları */
  visibleWhere(viewerId: number, canManage: boolean): Prisma.RequestWhereInput {
    if (canManage) return {};

    return {
      OR: [
        { requesterId: viewerId },
        { assigneeId: viewerId },
        { followers: { some: { userId: viewerId } } },
      ],
    };
  }

  findMany(
    viewerId: number,
    where: Prisma.RequestWhereInput,
  ): Promise<RequestListRow[]> {
    return prisma.request.findMany({
      where,
      include: listInclude(viewerId),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }

  count(where: Prisma.RequestWhereInput): Promise<number> {
    return prisma.request.count({ where });
  }

  findDetail(id: number, viewerId: number): Promise<RequestDetailRow | null> {
    return prisma.request.findUnique({
      where: { id },
      include: detailInclude(viewerId),
    });
  }

  /** Yetki kontrolü için hafif sorgu */
  findAccess(id: number) {
    return prisma.request.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        priority: true,
        requesterId: true,
        assigneeId: true,
        createdAt: true,
        followers: { select: { userId: true } },
      },
    });
  }

  findForNotification(id: number): Promise<RequestNotificationRow | null> {
    return prisma.request.findUnique({
      where: { id },
      include: notificationInclude,
    });
  }

  /** Talep ve hareketleri tek işlemde yazılır */
  create(data: Prisma.RequestUncheckedCreateInput, actorId: number) {
    return prisma.$transaction(async (tx) => {
      const request = await tx.request.create({ data });

      await tx.requestEvent.create({
        data: { requestId: request.id, actorId, type: "CREATED" },
      });

      if (data.assigneeId) {
        await tx.requestEvent.create({
          data: {
            requestId: request.id,
            actorId,
            type: "ASSIGNED",
            toValue: String(data.assigneeId),
          },
        });
      }

      return request;
    });
  }

  /** Talebi günceller, hareketleri ve (varsa) yanıtı aynı işlemde ekler */
  update(
    id: number,
    data: Prisma.RequestUncheckedUpdateInput,
    events: RequestEventInput[],
    comment?: { authorId: number; body: string; isInternal: boolean },
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.request.update({
        where: { id },
        data: { ...data, lastActivityAt: new Date() },
      });

      if (comment) {
        await tx.requestComment.create({ data: { requestId: id, ...comment } });
      }

      for (const event of events) {
        await tx.requestEvent.create({
          data: {
            requestId: id,
            actorId: event.actorId,
            type: event.type,
            fromValue: event.fromValue ?? null,
            toValue: event.toValue ?? null,
          },
        });
      }
    });
  }

  addComment(requestId: number, authorId: number, body: string, isInternal: boolean) {
    return prisma.$transaction([
      prisma.requestComment.create({
        data: { requestId, authorId, body, isInternal },
      }),
      prisma.request.update({
        where: { id: requestId },
        data: { lastActivityAt: new Date() },
      }),
    ]);
  }

  addFollower(requestId: number, userId: number, actorId: number) {
    return prisma.$transaction([
      prisma.requestFollower.upsert({
        where: { requestId_userId: { requestId, userId } },
        create: { requestId, userId },
        update: {},
      }),
      prisma.requestEvent.create({
        data: {
          requestId,
          actorId,
          type: "FOLLOWER_ADDED",
          toValue: String(userId),
        },
      }),
    ]);
  }

  countAttachments(requestId: number): Promise<number> {
    return prisma.requestAttachment.count({ where: { requestId } });
  }

  createAttachment(data: Prisma.RequestAttachmentUncheckedCreateInput) {
    return prisma.$transaction(async (tx) => {
      const attachment = await tx.requestAttachment.create({ data });
      await tx.requestEvent.create({
        data: {
          requestId: data.requestId,
          actorId: data.uploadedById,
          type: "ATTACHMENT_ADDED",
          toValue: data.fileName,
        },
      });
      await tx.request.update({
        where: { id: data.requestId },
        data: { lastActivityAt: new Date() },
      });
      return attachment;
    });
  }

  findAttachment(id: number) {
    return prisma.requestAttachment.findUnique({
      where: { id },
      include: {
        request: {
          select: {
            id: true,
            status: true,
            requesterId: true,
            assigneeId: true,
            followers: { select: { userId: true } },
          },
        },
      },
    });
  }

  deleteAttachment(id: number, requestId: number, fileName: string, actorId: number) {
    return prisma.$transaction([
      prisma.requestAttachment.delete({ where: { id } }),
      prisma.requestEvent.create({
        data: { requestId, actorId, type: "ATTACHMENT_REMOVED", fromValue: fileName },
      }),
    ]);
  }

  /** Atama ve takipçi seçimi için aktif kişiler */
  findActivePeople(): Promise<RequestPersonRow[]> {
    return prisma.user.findMany({
      where: { isActive: true },
      select: requestPersonSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  findPerson(id: number): Promise<RequestPersonRow | null> {
    return prisma.user.findFirst({
      where: { id, isActive: true },
      select: requestPersonSelect,
    });
  }

  /**
   * "Talepleri yönet" izni olan aktif kişiler (rolünden ya da kişiye özel).
   * Yeni ve atanmamış talepler bu kişilere bildirilir.
   */
  findManagers(): Promise<{ id: number; email: string }[]> {
    return prisma.user.findMany({
      where: {
        isActive: true,
        OR: [
          ...permissionHolderWhere("requests:manage"),
        ],
      },
      select: { id: true, email: true },
    });
  }

  countSummary(viewerId: number, canManage: boolean) {
    return Promise.all([
      prisma.request.count({
        where: { assigneeId: viewerId, status: { in: OPEN_STATUSES } },
      }),
      canManage
        ? prisma.request.count({ where: { assigneeId: null, status: "NEW" } })
        : Promise.resolve(0),
    ]);
  }

  /* ---------------- Yeni yanıtlar ---------------- */

  /** Kişi talebi açtı: o ana kadarki yanıtlar okunmuş sayılır */
  markSeen(requestId: number, userId: number) {
    const now = new Date();
    return prisma.requestRead.upsert({
      where: { requestId_userId: { requestId, userId } },
      create: { requestId, userId, lastSeenAt: now },
      update: { lastSeenAt: now },
    });
  }

  /**
   * Kişinin ilgili olduğu (açtığı, atanan ya da takip ettiği) taleplerde,
   * talebi en son açtığından sonra başkalarının yazdığı yanıtlar.
   * İç notlar yalnızca talebi karşılayan kişiye ve yöneticilere sayılır.
   */
  async findUnreadReplies(userId: number, canManage: boolean) {
    const rows = await prisma.$queryRaw<
      { requestId: number; count: bigint; lastCommentId: number }[]
    >`
      SELECT r."id" AS "requestId", COUNT(c."id")::bigint AS "count", MAX(c."id") AS "lastCommentId"
      FROM "Request" r
      JOIN "RequestComment" c ON c."requestId" = r."id"
      LEFT JOIN "RequestRead" rr ON rr."requestId" = r."id" AND rr."userId" = ${userId}
      WHERE (
          r."requesterId" = ${userId}
          OR r."assigneeId" = ${userId}
          OR EXISTS (SELECT 1 FROM "RequestFollower" f WHERE f."requestId" = r."id" AND f."userId" = ${userId})
        )
        AND r."status" <> 'CANCELLED'
        AND c."authorId" <> ${userId}
        AND c."createdAt" > COALESCE(rr."lastSeenAt", r."createdAt")
        AND (c."isInternal" = false OR r."assigneeId" = ${userId} OR ${canManage})
      GROUP BY r."id"
      ORDER BY MAX(c."id") DESC`;

    if (rows.length === 0) return [];

    const [requests, comments] = await Promise.all([
      prisma.request.findMany({
        where: { id: { in: rows.map((row) => row.requestId) } },
        select: { id: true, title: true, createdAt: true },
      }),
      prisma.requestComment.findMany({
        where: { id: { in: rows.map((row) => row.lastCommentId) } },
        select: {
          id: true,
          body: true,
          createdAt: true,
          author: { select: { firstName: true, lastName: true } },
        },
      }),
    ]);
    const requestById = new Map(requests.map((row) => [row.id, row]));
    const lastComments = new Map(comments.map((row) => [row.id, row]));

    return rows.map((row) => ({
      requestId: row.requestId,
      title: requestById.get(row.requestId)?.title ?? "",
      requestCreatedAt: requestById.get(row.requestId)?.createdAt ?? new Date(),
      count: Number(row.count),
      lastComment: lastComments.get(row.lastCommentId) ?? null,
    }));
  }

  /** Hatırlatma: hedefe 24 saatten az kalmış, henüz hatırlatılmamış açık talepler */
  findDueSoon(now: Date, until: Date) {
    return prisma.request.findMany({
      where: {
        status: { in: OPEN_STATUSES },
        dueSoonMailedAt: null,
        dueAt: { gt: now, lte: until },
      },
      select: { id: true },
    });
  }

  /** Hatırlatma: hedefi geçmiş, henüz bildirilmemiş açık talepler */
  findNewlyOverdue(now: Date) {
    return prisma.request.findMany({
      where: {
        status: { in: OPEN_STATUSES },
        overdueMailedAt: null,
        dueAt: { lte: now },
      },
      select: { id: true },
    });
  }

  /**
   * Hatırlatmayı "gönderildi" olarak işaretler. Aynı veritabanına bağlı birden
   * fazla sunucu çalışıyorsa yalnızca biri işaretleyebilir (true döner) ve
   * e-postayı o gönderir; böylece aynı hatırlatma iki kez gitmez.
   */
  async claimReminder(
    id: number,
    field: "dueSoonMailedAt" | "overdueMailedAt",
  ): Promise<boolean> {
    const result = await prisma.request.updateMany({
      where: { id, [field]: null },
      data: { [field]: new Date() },
    });
    return result.count === 1;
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
