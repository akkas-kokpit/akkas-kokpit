import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";

const withAuthor = {
  createdBy: { select: { firstName: true, lastName: true } },
  attachments: { orderBy: { id: "asc" } },
} as const;

export type AnnouncementWithAuthor = Prisma.AnnouncementGetPayload<{
  include: typeof withAuthor;
}>;

/** Şu an yayında olan duyurular: yayınlanmış ve yayın tarihi gelmiş */
const publishedNow = (now: Date): Prisma.AnnouncementWhereInput => ({
  isPublished: true,
  publishAt: { lte: now },
});

export class AnnouncementRepository {
  /** Duyurular sayfası: yayına girmiş bütün duyurular, en yenisi önce */
  findPublished(now: Date) {
    return prisma.announcement.findMany({
      where: publishedNow(now),
      include: withAuthor,
      orderBy: [{ publishAt: "desc" }, { id: "desc" }],
    });
  }

  /** Açılır pencere: yayında, süresi dolmamış ve kişinin okumadığı duyurular */
  findUnreadActive(userId: number, now: Date) {
    return prisma.announcement.findMany({
      where: {
        ...publishedNow(now),
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        reads: { none: { userId } },
      },
      include: withAuthor,
      // Önemli olanlar önce, sonra yayın sırasına göre
      orderBy: [{ priority: "desc" }, { publishAt: "asc" }, { id: "asc" }],
    });
  }

  /** Duyuru Yönetimi: taslak ve ileri tarihli olanlar dahil hepsi */
  findAll() {
    return prisma.announcement.findMany({
      include: withAuthor,
      orderBy: [{ publishAt: "desc" }, { id: "desc" }],
    });
  }

  findById(id: number) {
    return prisma.announcement.findUnique({ where: { id }, include: withAuthor });
  }

  create(data: Prisma.AnnouncementUncheckedCreateInput) {
    return prisma.announcement.create({ data, include: withAuthor });
  }

  update(id: number, data: Prisma.AnnouncementUncheckedUpdateInput) {
    return prisma.announcement.update({ where: { id }, data, include: withAuthor });
  }

  delete(id: number) {
    return prisma.announcement.delete({ where: { id } });
  }

  /* ---------- Görsel ve ekler ---------- */

  findAttachment(announcementId: number, attachmentId: number) {
    return prisma.announcementAttachment.findFirst({
      where: { id: attachmentId, announcementId },
    });
  }

  countAttachments(announcementId: number) {
    return prisma.announcementAttachment.count({ where: { announcementId } });
  }

  createAttachment(data: Prisma.AnnouncementAttachmentUncheckedCreateInput) {
    return prisma.announcementAttachment.create({ data });
  }

  deleteAttachment(id: number) {
    return prisma.announcementAttachment.delete({ where: { id } });
  }

  /** Bağlantıdaki dosya hâlâ bu duyurunun mu (görsel ya da ek) */
  async findFile(announcementId: number, storedName: string) {
    const item = await prisma.announcement.findUnique({
      where: { id: announcementId },
      select: {
        isPublished: true,
        publishAt: true,
        imageStoredName: true,
        imageFileName: true,
        attachments: { where: { storedName }, select: { fileName: true } },
      },
    });
    if (!item) return null;
    if (item.imageStoredName === storedName) {
      return { ...item, fileName: item.imageFileName ?? storedName };
    }
    const attachment = item.attachments[0];
    return attachment ? { ...item, fileName: attachment.fileName } : null;
  }

  /** Kişinin "Okudum" dediği duyurular ve zamanı */
  async readsOf(userId: number): Promise<Map<number, Date>> {
    const rows = await prisma.announcementRead.findMany({
      where: { userId },
      select: { announcementId: true, readAt: true },
    });
    return new Map(rows.map((row) => [row.announcementId, row.readAt]));
  }

  /** "Okudum" kaydı; ikinci kez basılırsa ilk okuma zamanı korunur */
  async markRead(userId: number, announcementId: number): Promise<void> {
    await prisma.announcementRead.upsert({
      where: { userId_announcementId: { userId, announcementId } },
      create: { userId, announcementId },
      update: {},
    });
  }

  /** Duyuru başına okuyan aktif kişi sayısı */
  async readCounts(): Promise<Map<number, number>> {
    const rows = await prisma.announcementRead.groupBy({
      by: ["announcementId"],
      where: { user: { isActive: true } },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.announcementId, row._count._all]));
  }

  countActiveUsers() {
    return prisma.user.count({ where: { isActive: true } });
  }

  /** Okuma listesi: aktif herkes ve bu duyuruyu okuduğu zaman */
  findReaders(announcementId: number) {
    return prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        profile: {
          select: {
            company: { select: { name: true } },
            jobTitle: { select: { nameTr: true } },
          },
        },
        announcementReads: {
          where: { announcementId },
          select: { readAt: true },
        },
      },
    });
  }
}
