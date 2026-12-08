import { AppError } from "../errors/app-error.js";
import type {
  AnnouncementRepository,
  AnnouncementWithAuthor,
} from "../repositories/announcement.repository.js";
import type {
  CreateAnnouncementInput,
  UpdateAnnouncementInput,
} from "../schemas/announcement.schema.js";
import {
  ANNOUNCEMENT_MAX_ATTACHMENTS,
  announcementFilePath,
  announcementMime,
  isInlineMime,
  removeAnnouncementFile,
  signAnnouncementFileToken,
  verifyAnnouncementFileToken,
} from "../utils/announcement-storage.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { cleanFileName } from "../utils/report-storage.js";

/** Duyuru Yönetimi sayfasının izni: duyuru ekleme, düzenleme, okunma listesi */
export const ANNOUNCEMENT_MANAGE_PERMISSION = "announcements:manage";

export type AnnouncementPriority = "INFO" | "IMPORTANT";

/** Yayın durumu (Duyuru Yönetimi'nde etiket olarak görünür) */
export type AnnouncementStatus = "draft" | "scheduled" | "active" | "expired";

/** Dosyanın süreli bağlantısı (API adresine göre): "/announcements/files/<anahtar>" */
export type AnnouncementFileDto = {
  fileName: string;
  size: number;
  path: string;
  /** Tarayıcıda açılabilir mi (PDF, görsel); değilse indirilir */
  inline: boolean;
};

export type AnnouncementAttachmentDto = AnnouncementFileDto & { id: number };

export type AnnouncementDto = {
  id: number;
  title: string;
  body: string;
  priority: AnnouncementPriority;
  isPublished: boolean;
  publishAt: string;
  expiresAt: string | null;
  status: AnnouncementStatus;
  /** Metnin üstündeki görsel */
  image: AnnouncementFileDto | null;
  attachments: AnnouncementAttachmentDto[];
  /** Yayınlayan kişi; silinmiş kullanıcıda boş */
  createdByName: string | null;
  updatedAt: string;
  /** Bu kişinin "Okudum" dediği an; okumadıysa null */
  readAt: string | null;
};

export type AnnouncementAdminDto = AnnouncementDto & {
  /** Okuyan aktif kişi sayısı */
  readCount: number;
};

export type AnnouncementReaderRow = {
  userId: number;
  fullName: string;
  email: string;
  company: string | null;
  jobTitle: string | null;
  readAt: string | null;
};

const notFound = () =>
  new AppError("Duyuru bulunamadı.", {
    statusCode: HTTP_STATUS.NOT_FOUND,
    code: "ANNOUNCEMENT_NOT_FOUND",
  });

function statusOf(item: AnnouncementWithAuthor, now: Date): AnnouncementStatus {
  if (!item.isPublished) return "draft";
  if (item.publishAt > now) return "scheduled";
  if (item.expiresAt && item.expiresAt <= now) return "expired";
  return "active";
}

function fileDto(announcementId: number, storedName: string, fileName: string, size: number): AnnouncementFileDto {
  const mimeType = announcementMime("attachment", storedName) ?? "application/octet-stream";
  return {
    fileName,
    size,
    path: `/announcements/files/${signAnnouncementFileToken({ announcementId, storedName })}`,
    inline: isInlineMime(mimeType),
  };
}

function toDto(item: AnnouncementWithAuthor, now: Date, readAt: Date | undefined): AnnouncementDto {
  const author = item.createdBy;
  return {
    id: item.id,
    title: item.title,
    body: item.body,
    priority: item.priority,
    isPublished: item.isPublished,
    publishAt: item.publishAt.toISOString(),
    expiresAt: item.expiresAt?.toISOString() ?? null,
    status: statusOf(item, now),
    image: item.imageStoredName
      ? fileDto(item.id, item.imageStoredName, item.imageFileName ?? "gorsel", item.imageSize ?? 0)
      : null,
    attachments: item.attachments.map((file) => ({
      id: file.id,
      ...fileDto(item.id, file.storedName, file.fileName, file.size),
    })),
    createdByName: author ? `${author.firstName} ${author.lastName}`.trim() : null,
    updatedAt: item.updatedAt.toISOString(),
    readAt: readAt?.toISOString() ?? null,
  };
}

/** Formdan gelen tarih: ISO metin → Date; boş bırakılan bitiş tarihi null */
const toDate = (value: string) => new Date(value);

export class AnnouncementService {
  constructor(private readonly repository: AnnouncementRepository) {}

  /** Açılır pencere: kişinin okumadığı, şu an yayında olan duyurular */
  async listUnread(userId: number): Promise<AnnouncementDto[]> {
    const now = new Date();
    const items = await this.repository.findUnreadActive(userId, now);
    return items.map((item) => toDto(item, now, undefined));
  }

  /** Duyurular sayfası: yayına girmiş bütün duyurular ve kişinin okuma durumu */
  async listPublished(userId: number): Promise<AnnouncementDto[]> {
    const now = new Date();
    const [items, reads] = await Promise.all([
      this.repository.findPublished(now),
      this.repository.readsOf(userId),
    ]);
    return items.map((item) => toDto(item, now, reads.get(item.id)));
  }

  /** "Okudum": yalnızca yayına girmiş duyuru için kaydedilir */
  async markRead(userId: number, id: number): Promise<void> {
    const item = await this.repository.findById(id);
    const now = new Date();
    if (!item || !item.isPublished || item.publishAt > now) throw notFound();
    await this.repository.markRead(userId, id);
  }

  /** Duyuru Yönetimi: bütün duyurular ve okunma sayıları */
  async listAll(userId: number): Promise<{ announcements: AnnouncementAdminDto[]; activeUserCount: number }> {
    const now = new Date();
    const [items, reads, counts, activeUserCount] = await Promise.all([
      this.repository.findAll(),
      this.repository.readsOf(userId),
      this.repository.readCounts(),
      this.repository.countActiveUsers(),
    ]);
    return {
      announcements: items.map((item) => ({
        ...toDto(item, now, reads.get(item.id)),
        readCount: counts.get(item.id) ?? 0,
      })),
      activeUserCount,
    };
  }

  async create(input: CreateAnnouncementInput, userId: number): Promise<AnnouncementDto> {
    const item = await this.repository.create({
      title: input.title,
      body: input.body,
      priority: input.priority,
      isPublished: input.isPublished,
      publishAt: input.publishAt ? toDate(input.publishAt) : new Date(),
      expiresAt: input.expiresAt ? toDate(input.expiresAt) : null,
      createdById: userId,
      updatedById: userId,
    });
    return toDto(item, new Date(), undefined);
  }

  async update(id: number, input: UpdateAnnouncementInput, userId: number): Promise<AnnouncementDto> {
    const current = await this.repository.findById(id);
    if (!current) throw notFound();

    // Tek alan değişse de tarih sırası korunmalı
    const publishAt = input.publishAt ? toDate(input.publishAt) : current.publishAt;
    const expiresAt =
      input.expiresAt === undefined ? current.expiresAt : input.expiresAt ? toDate(input.expiresAt) : null;
    if (expiresAt && expiresAt <= publishAt) {
      throw new AppError("Bitiş tarihi, yayın tarihinden sonra olmalıdır.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "VALIDATION_ERROR",
        errors: [{ field: "body.expiresAt", message: "Bitiş tarihi, yayın tarihinden sonra olmalıdır." }],
      });
    }

    const item = await this.repository.update(id, {
      ...(input.title !== undefined && { title: input.title }),
      ...(input.body !== undefined && { body: input.body }),
      ...(input.priority !== undefined && { priority: input.priority }),
      ...(input.isPublished !== undefined && { isPublished: input.isPublished }),
      ...(input.publishAt !== undefined && { publishAt }),
      ...(input.expiresAt !== undefined && { expiresAt }),
      updatedById: userId,
    });
    return toDto(item, new Date(), undefined);
  }

  async remove(id: number): Promise<void> {
    const current = await this.repository.findById(id);
    if (!current) throw notFound();
    await this.repository.delete(id);
    await removeAnnouncementFile(current.imageStoredName);
    for (const file of current.attachments) await removeAnnouncementFile(file.storedName);
  }

  /* ---------- Görsel ve ekler (Duyuru Yönetimi) ---------- */

  /** Görseli bağlar; varsa eskisi silinir */
  async setImage(id: number, file: Express.Multer.File, userId: number): Promise<AnnouncementDto> {
    const current = await this.repository.findById(id);
    if (!current) {
      await removeAnnouncementFile(file.filename);
      throw notFound();
    }
    const item = await this.repository.update(id, {
      imageStoredName: file.filename,
      imageFileName: cleanFileName(file.originalname),
      imageSize: file.size,
      updatedById: userId,
    });
    await removeAnnouncementFile(current.imageStoredName);
    return toDto(item, new Date(), undefined);
  }

  async removeImage(id: number, userId: number): Promise<AnnouncementDto> {
    const current = await this.repository.findById(id);
    if (!current) throw notFound();
    const item = await this.repository.update(id, {
      imageStoredName: null,
      imageFileName: null,
      imageSize: null,
      updatedById: userId,
    });
    await removeAnnouncementFile(current.imageStoredName);
    return toDto(item, new Date(), undefined);
  }

  async addAttachment(id: number, file: Express.Multer.File, userId: number): Promise<AnnouncementDto> {
    const current = await this.repository.findById(id);
    if (!current) {
      await removeAnnouncementFile(file.filename);
      throw notFound();
    }
    if ((await this.repository.countAttachments(id)) >= ANNOUNCEMENT_MAX_ATTACHMENTS) {
      await removeAnnouncementFile(file.filename);
      throw new AppError(`Bir duyuruya en fazla ${ANNOUNCEMENT_MAX_ATTACHMENTS} dosya eklenebilir.`, {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "TOO_MANY_ATTACHMENTS",
      });
    }
    await this.repository.createAttachment({
      announcementId: id,
      storedName: file.filename,
      fileName: cleanFileName(file.originalname),
      size: file.size,
      createdById: userId,
    });
    const item = await this.repository.update(id, { updatedById: userId });
    return toDto(item, new Date(), undefined);
  }

  async removeAttachment(id: number, attachmentId: number, userId: number): Promise<AnnouncementDto> {
    const attachment = await this.repository.findAttachment(id, attachmentId);
    if (!attachment) {
      throw new AppError("Ek bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ANNOUNCEMENT_ATTACHMENT_NOT_FOUND",
      });
    }
    await this.repository.deleteAttachment(attachment.id);
    await removeAnnouncementFile(attachment.storedName);
    const item = await this.repository.update(id, { updatedById: userId });
    return toDto(item, new Date(), undefined);
  }

  /** Süreli bağlantıyı çözer; geçerliyse dosyanın yerini, adını ve türünü döner */
  async resolveFileToken(token: string) {
    const notAvailable = new AppError("Bağlantının süresi doldu. Sayfayı yenileyip tekrar deneyin.", {
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: "ANNOUNCEMENT_LINK_EXPIRED",
    });

    const payload = verifyAnnouncementFileToken(token);
    if (!payload) throw notAvailable;

    const file = await this.repository.findFile(payload.announcementId, payload.storedName);
    if (!file) throw notAvailable;

    const mimeType = announcementMime("attachment", payload.storedName) ?? "application/octet-stream";
    return {
      path: announcementFilePath(payload.storedName),
      fileName: file.fileName,
      mimeType,
      inline: isInlineMime(mimeType),
    };
  }

  /** Okunma listesi: aktif herkes, okumayanlar önce */
  async readers(id: number): Promise<AnnouncementReaderRow[]> {
    const current = await this.repository.findById(id);
    if (!current) throw notFound();

    const users = await this.repository.findReaders(id);
    const rows: AnnouncementReaderRow[] = users.map((user) => ({
      userId: user.id,
      fullName: `${user.firstName} ${user.lastName}`.trim(),
      email: user.email,
      company: user.profile?.company?.name ?? null,
      jobTitle: user.profile?.jobTitle?.nameTr ?? null,
      readAt: user.announcementReads[0]?.readAt.toISOString() ?? null,
    }));

    rows.sort((a, b) => {
      if (!a.readAt !== !b.readAt) return a.readAt ? 1 : -1;
      return a.fullName.localeCompare(b.fullName, "tr-TR");
    });
    return rows;
  }
}
