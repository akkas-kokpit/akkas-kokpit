import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { recordContacts, resolveCustomer } from "./customer-registry.js";
import type {
  SalesVisitRepository,
  SalesVisitWithRep,
} from "../repositories/sales-visit.repository.js";
import type {
  MyPastSalesVisits,
  MySalesVisitDay,
  SalesService,
  SalesVisitInput,
  SalesVisitItem,
  TeamMemberDay,
  UnsentVisitDay,
} from "../types/sales-visit.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  cleanFileName,
  isInlineViewable,
  mimeForFile,
  removeStoredFile,
  storedFilePath,
} from "../utils/report-storage.js";
import {
  createSalesVisitAttachmentUrl,
  verifySalesVisitAttachmentToken,
} from "../utils/sales-visit-attachment-url.js";
import {
  fromDateOnly,
  toDateOnly,
  todayInIstanbul,
} from "../utils/istanbul-date.js";

/**
 * Bugünün ziyaretleri gönderilmediyse bu saatten (İstanbul) sonra
 * "Ziyaretleriniz bize ulaşmadı" bildirimi çıkar. Geçmiş günler için hemen çıkar.
 */
export const UNSENT_TODAY_REMINDER_TIME = "18:30";

/** Önceki görüşmelerim: bir seferde gelen kayıt sayısı */
const PAST_VISITS_PAGE_SIZE = 50;

/** İstanbul'da şu anki saat: "18:42" */
function istanbulClock(date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export class SalesVisitService {
  constructor(private readonly salesVisitRepository: SalesVisitRepository) { }

  async getMyDay(userId: number, date?: string): Promise<MySalesVisitDay> {
    const day = date ?? todayInIstanbul();
    const dbDate = toDateOnly(day);

    const [dayStatus, visits] = await Promise.all([
      this.salesVisitRepository.findDayStatus(userId, dbDate),
      this.salesVisitRepository.findByRepAndDate(userId, dbDate),
    ]);

    return {
      date: day,
      status: dayStatus?.status ?? "DRAFT",
      submittedAt: dayStatus?.submittedAt?.toISOString() ?? null,
      visits: visits.map((visit) => this.serialize(visit, userId)),
    };
  }

  /**
   * Kişinin kendi görüşmeleri, en yeni üstte. Aramada açık olan gün de
   * aranır; arama yokken o gün listeye girmez (sayfada zaten görünür).
   */
  async getMyPastVisits(
    userId: number,
    options: { query?: string; excludeDate?: string; offset: number },
  ): Promise<MyPastSalesVisits> {
    const query = options.query?.trim();
    const { visits, total } = await this.salesVisitRepository.findPastByRep(
      userId,
      {
        query: query || undefined,
        excludeDate:
          !query && options.excludeDate
            ? toDateOnly(options.excludeDate)
            : undefined,
        skip: options.offset,
        take: PAST_VISITS_PAGE_SIZE,
      },
    );
    const submitted = await this.salesVisitRepository.findSubmittedDates(
      userId,
      visits.map((visit) => visit.date),
    );

    return {
      total,
      visits: visits.map((visit) => ({
        ...this.serialize(visit, userId),
        dayStatus: submitted.has(visit.date.getTime()) ? "SUBMITTED" : "DRAFT",
      })),
    };
  }

  /**
   * Bildirim için: ziyaret girilmiş ama gönderilmemiş günler. Geçmiş günler
   * hemen, bugün ise UNSENT_TODAY_REMINDER_TIME'dan sonra listeye girer.
   */
  async getUnsentDays(userId: number): Promise<UnsentVisitDay[]> {
    const today = todayInIstanbul();
    const includeToday = istanbulClock() >= UNSENT_TODAY_REMINDER_TIME;
    const until = includeToday
      ? toDateOnly(today)
      : new Date(toDateOnly(today).getTime() - 24 * 60 * 60 * 1000);

    const days = await this.salesVisitRepository.findUnsentDays(userId, until);
    return days.map((day) => ({
      date: fromDateOnly(day.date),
      visitCount: day.count,
    }));
  }

  async create(
    userId: number,
    input: SalesVisitInput,
    permissions: readonly string[],
  ): Promise<SalesVisitItem> {
    const date = toDateOnly(input.date);
    await this.assertDayIsEditable(userId, date);

    // Firma kaydına bağla (yetkisi yoksa bağlanmaz)
    const link = await resolveCustomer(prisma, {
      firm: { customerId: input.customerId, name: input.firmName, address: input.address },
      userId,
      permissions,
    });

    const visit = await this.salesVisitRepository.create({
      ...link,
      date,
      visitedAt: this.toVisitedAt(input.date, input.time),
      repId: userId,
      firmName: input.firmName.trim(),
      address: input.address,
      meetingType: input.meetingType,
      employeeCount: input.employeeCount,
      contactName: input.contactName.trim(),
      contactTitle: input.contactTitle,
      phone: input.phone,
      email: input.email,
      notes: input.notes,
      potentialJobs: input.potentialJobs,
      services: input.services,
      // "Diğer" seçili değilse açıklama tutulmaz
      otherService: input.services.includes("DIGER")
        ? (input.otherService ?? null)
        : null,
    });

    await this.recordVisitContact(visit, userId);
    return this.serialize(visit, userId);
  }

  async update(
    userId: number,
    visitId: number,
    input: SalesVisitInput,
    permissions: readonly string[],
  ): Promise<SalesVisitItem> {
    const existing = await this.findOwnedVisitOrThrow(userId, visitId);
    await this.assertDayIsEditable(
      userId,
      toDateOnly(fromDateOnly(existing.date)),
    );
    await this.assertDayIsEditable(userId, toDateOnly(input.date));

    // Firma adı değişmediyse mevcut bağlantı korunur
    const link = await resolveCustomer(prisma, {
      firm: { customerId: input.customerId, name: input.firmName, address: input.address },
      userId,
      permissions,
      existing: {
        customerId: existing.customerId,
        customerLink: existing.customerLink,
        name: existing.firmName,
      },
    });

    const updated = await this.salesVisitRepository.update(visitId, {
      ...link,
      date: toDateOnly(input.date),
      visitedAt: this.toVisitedAt(input.date, input.time),
      firmName: input.firmName.trim(),
      address: input.address,
      meetingType: input.meetingType,
      employeeCount: input.employeeCount,
      contactName: input.contactName.trim(),
      contactTitle: input.contactTitle,
      phone: input.phone,
      email: input.email,
      notes: input.notes,
      potentialJobs: input.potentialJobs,
      services: input.services,
      // "Diğer" seçili değilse açıklama tutulmaz
      otherService: input.services.includes("DIGER")
        ? (input.otherService ?? null)
        : null,
    });

    await this.recordVisitContact(updated, userId);
    return this.serialize(updated, userId);
  }

  /** Bağlı firmanın kişi listesine görüşülen kişiyi yazar */
  private async recordVisitContact(
    visit: SalesVisitWithRep,
    userId: number,
  ): Promise<void> {
    if (!visit.customerId) return;
    await recordContacts(prisma, {
      customerId: visit.customerId,
      persons: [
        {
          fullName: visit.contactName,
          role: visit.contactTitle,
          phone: visit.phone,
          email: visit.email,
        },
      ],
      sourceType: "VISIT",
      sourceId: visit.id,
      userId,
      seenAt: visit.visitedAt,
    });
  }

  async remove(userId: number, visitId: number): Promise<void> {
    const visit = await this.findOwnedVisitOrThrow(userId, visitId);
    await this.assertDayIsEditable(
      userId,
      toDateOnly(fromDateOnly(visit.date)),
    );

    await this.salesVisitRepository.delete(visitId);
    // Dosya kayıtları ziyaretle birlikte silinir; dosyalar da diskten kaldırılır
    await Promise.all(
      visit.attachments.map((file) => removeStoredFile(file.storedName)),
    );
  }

  // ---------- Dosyalar (teklif vb.) ----------

  /**
   * Ziyarete dosya ekler. Yalnızca ziyareti giren satışçı ekler;
   * gün gönderildikten sonra da eklenebilir (teklif sonradan hazırlanabilir).
   */
  async addAttachment(
    userId: number,
    visitId: number,
    file: Express.Multer.File,
  ): Promise<SalesVisitItem> {
    try {
      // Sayı sınırı yok; boyut (10 MB) ve tür kontrolü yükleme sırasında yapılır
      await this.findOwnedVisitOrThrow(userId, visitId);

      const fileName = cleanFileName(file.originalname);
      await this.salesVisitRepository.createAttachment({
        visitId,
        fileName,
        storedName: file.filename,
        mimeType: mimeForFile(fileName) ?? "application/octet-stream",
        size: file.size,
        uploadedById: userId,
      });

      const updated = await this.salesVisitRepository.findById(visitId);
      return this.serialize(updated!, userId);
    } catch (error) {
      // Kayıt başarısız olursa diske yazılmış dosya da silinir.
      await removeStoredFile(file.filename);
      throw error;
    }
  }

  /** Dosyayı siler: yalnızca ziyaretin sahibi, gün henüz gönderilmemişken */
  async deleteAttachment(
    userId: number,
    attachmentId: number,
  ): Promise<SalesVisitItem> {
    const attachment =
      await this.salesVisitRepository.findAttachment(attachmentId);

    if (!attachment || attachment.visit.repId !== userId) {
      throw new AppError("Dosya bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ATTACHMENT_NOT_FOUND",
      });
    }

    const day = await this.salesVisitRepository.findDayStatus(
      userId,
      attachment.visit.date,
    );
    if (day?.status === "SUBMITTED") {
      throw new AppError("Gönderilmiş ziyaretin dosyası silinemez.", {
        statusCode: HTTP_STATUS.CONFLICT,
        code: "SALES_VISIT_DAY_SUBMITTED",
      });
    }

    await this.salesVisitRepository.deleteAttachment(attachmentId);
    await removeStoredFile(attachment.storedName);

    const visit = await this.salesVisitRepository.findById(attachment.visit.id);
    return this.serialize(visit!, userId);
  }

  /**
   * Bağlantıdaki anahtarı ve yetkiyi kontrol eder. Görebilenler: ziyareti
   * giren satışçı ve bütün ziyaretleri görebilenler (sales-visits:view-all).
   */
  async getAttachmentFile(attachmentId: number, token: string) {
    const viewerId = verifySalesVisitAttachmentToken(token, attachmentId);

    if (!viewerId) {
      throw new AppError(
        "Dosya bağlantısının süresi dolmuş. Sayfayı yenileyip tekrar dene.",
        { statusCode: HTTP_STATUS.FORBIDDEN, code: "FILE_LINK_EXPIRED" },
      );
    }

    const attachment =
      await this.salesVisitRepository.findAttachment(attachmentId);
    const canView =
      !!attachment &&
      (attachment.visit.repId === viewerId ||
        (await this.salesVisitRepository.userHasPermission(
          viewerId,
          "sales-visits:view-all",
        )));

    // Yetkisi olmayana dosyanın varlığı bile belli edilmez.
    if (!attachment || !canView) {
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
  async submitDay(userId: number, date: string): Promise<MySalesVisitDay> {
    const dbDate = toDateOnly(date);
    await this.assertDayIsEditable(userId, dbDate);

    const visits = await this.salesVisitRepository.findByRepAndDate(
      userId,
      dbDate,
    );

    if (visits.length === 0) {
      throw new AppError("Göndermek için en az bir ziyaret girilmelidir.", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: "SALES_VISIT_DAY_EMPTY",
      });
    }

    await this.salesVisitRepository.submitDay(userId, dbDate, new Date());

    return this.getMyDay(userId, date);
  }

  private async assertDayIsEditable(userId: number, date: Date): Promise<void> {
    const day = await this.salesVisitRepository.findDayStatus(userId, date);

    if (day?.status === "SUBMITTED") {
      throw new AppError("Bu günün raporu gönderildi, değiştirilemez.", {
        statusCode: HTTP_STATUS.CONFLICT,
        code: "SALES_VISIT_DAY_SUBMITTED",
      });
    }
  }

  private async findOwnedVisitOrThrow(
    userId: number,
    visitId: number,
  ): Promise<SalesVisitWithRep> {
    const visit = await this.salesVisitRepository.findById(visitId);

    if (!visit || visit.repId !== userId) {
      throw new AppError("Ziyaret bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "SALES_VISIT_NOT_FOUND",
      });
    }

    return visit;
  }

  private toVisitedAt(date: string, time: string): Date {
    return new Date(`${date}T${time}:00+03:00`);
  }

  /** viewerId: dosya bağlantıları bu kişi için üretilir */
  private serialize(
    visit: SalesVisitWithRep,
    viewerId: number,
  ): SalesVisitItem {
    return {
      id: visit.id,
      date: fromDateOnly(visit.date),
      visitedAt: visit.visitedAt.toISOString(),
      rep: visit.rep,
      firmName: visit.firmName,
      address: visit.address,
      meetingType: visit.meetingType,
      employeeCount: visit.employeeCount,
      contactName: visit.contactName,
      contactTitle: visit.contactTitle,
      phone: visit.phone,
      email: visit.email,
      notes: visit.notes,
      potentialJobs: visit.potentialJobs,
      services: visit.services,
      otherService: visit.otherService,
      attachments: visit.attachments.map((file) => ({
        id: file.id,
        fileName: file.fileName,
        size: file.size,
        mimeType: file.mimeType,
        url: createSalesVisitAttachmentUrl(file.id, viewerId),
        uploadedAt: file.createdAt.toISOString(),
      })),
      isRead: visit.isRead,
    };
  }
  async list(
    from: string,
    to: string,
    viewerId: number,
  ): Promise<SalesVisitItem[]> {
    const visits = await this.salesVisitRepository.findBetweenDates(
      toDateOnly(from),
      toDateOnly(to),
    );

    return visits.map((visit) => this.serialize(visit, viewerId));
  }

  async search(query: string, viewerId: number): Promise<SalesVisitItem[]> {
    const normalizedQuery = query.trim();

    const serviceByCode: Record<string, SalesService> = {
      YTB: "YTB",
      STS: "STS",
      OSGB: "OSGB",
      MARKA: "MARKA",
      YURT_DISI_MARKA: "YURT_DISI_MARKA",
      ISO: "ISO",
      CE_TSE: "CE_TSE",
      KVKK: "KVKK",
      KOSGEB: "KOSGEB",
      KARBON: "KARBON",
      PROJE: "PROJE",
      PATENT: "PATENT",
      DIGER: "DIGER",
    };

    const serviceByLabel: Record<string, SalesService> = {
      "yurt dışı marka": "YURT_DISI_MARKA",
      "ce-tse": "CE_TSE",
      "yurt disi marka": "YURT_DISI_MARKA",
      "diğer": "DIGER",
      "faydalı model": "PATENT",
      "faydali model": "PATENT",
      "diger": "DIGER",
    };

    const service =
      serviceByCode[normalizedQuery.toLocaleUpperCase("en-US")] ??
      serviceByLabel[normalizedQuery.toLocaleLowerCase("tr-TR")];

    const visits = await this.salesVisitRepository.search(
      normalizedQuery,
      service,
    );

    return visits.map((visit) => this.serialize(visit, viewerId));
  }

  async firmHistory(
    firmName: string,
    viewerId: number,
  ): Promise<SalesVisitItem[]> {
    const visits = await this.salesVisitRepository.findByFirmName(firmName);

    return visits.map((visit) => this.serialize(visit, viewerId));
  }
  /**
   * Ekip durumu: o günün durumu ve ziyaret sayısı. range verilirse ayrıca
   * kişi başına o aralıkta gönderilmiş ziyaret sayısı ve son ziyaret günü.
   */
  async getTeamDay(
    date: string,
    range?: { from: string; to: string },
  ): Promise<TeamMemberDay[]> {
    const dbDate = toDateOnly(date);

    const [members, dayStatuses, visitCounts, periodStats] = await Promise.all([
      this.salesVisitRepository.findSalesTeam(),
      this.salesVisitRepository.findDayStatusesByDate(dbDate),
      this.salesVisitRepository.countVisitsByRepForDate(dbDate),
      range
        ? this.salesVisitRepository.submittedVisitStatsByRep(
            toDateOnly(range.from),
            toDateOnly(range.to),
          )
        : Promise.resolve(
            [] as Awaited<
              ReturnType<SalesVisitRepository["submittedVisitStatsByRep"]>
            >,
          ),
    ]);

    const statusByRep = new Map(dayStatuses.map((d) => [d.userId, d]));
    const countByRep = new Map(visitCounts.map((c) => [c.repId, c.count]));
    const periodByRep = new Map(periodStats.map((s) => [s.repId, s]));

    return members.map((user) => {
      const dayStatus = statusByRep.get(user.id);
      const visitCount = countByRep.get(user.id) ?? 0;

      return {
        user,
        status: dayStatus?.status ?? (visitCount > 0 ? "DRAFT" : "NONE"),
        visitCount,
        submittedAt: dayStatus?.submittedAt?.toISOString() ?? null,
        ...(range && {
          periodVisitCount: periodByRep.get(user.id)?.count ?? 0,
          lastVisitDate: periodByRep.has(user.id)
            ? fromDateOnly(periodByRep.get(user.id)!.lastDate)
            : null,
        }),
      };
    });
  }
  async getUnreadCount(): Promise<number> {
  return this.salesVisitRepository.countUnread();
}
  async markRead(visitId: number): Promise<void> {
    const visit = await this.salesVisitRepository.findById(visitId);

    if (!visit) {
      throw new AppError("Ziyaret bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "SALES_VISIT_NOT_FOUND",
      });
    }

    await this.salesVisitRepository.markRead(visitId);
  }
}

