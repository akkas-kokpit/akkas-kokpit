import { prisma } from "../config/env.js";
import type {
  CustomerLinkType,
  Prisma,
  SalesService,
  SalesVisit,
} from "../generated/prisma/client.js";
import { permissionHolderWhere } from "../utils/effective-permissions.js";
const repSelect = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;

const PLAIN_LETTERS: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  ö: "o",
  ş: "s",
  ü: "u",
};

/** Aramada karşılaştırma için: Türkçe küçük harf, Türkçe harfler sadeleşir, boşluklar teke iner */
function foldText(value: string): string {
  return value
    .toLocaleLowerCase("tr-TR")
    .replace(/\u0307/g, "")
    .replace(/[çğıöşü]/g, (char) => PLAIN_LETTERS[char] ?? char)
    .replace(/\s+/g, " ")
    .trim();
}

/** Aranan metin firma, kişi, adres, not ya da çıkabilecek işlerde geçiyor mu */
function matchesText(
  visit: Pick<
    SalesVisit,
    "firmName" | "contactName" | "address" | "notes" | "potentialJobs" | "otherService"
  >,
  needle: string,
): boolean {
  return [
    visit.firmName,
    visit.contactName,
    visit.address,
    visit.notes,
    visit.potentialJobs,
    visit.otherService,
  ].some((value) => !!value && foldText(value).includes(needle));
}

/** Yetkilendirme → Ekipler'deki satış ekibinin adı */
const SALES_TEAM_NAME = "SATIŞ";

const visitInclude = {
  rep: { select: repSelect },
  attachments: {
    select: {
      id: true,
      fileName: true,
      storedName: true,
      size: true,
      mimeType: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.SalesVisitInclude;

export type SalesVisitWithRep = Prisma.SalesVisitGetPayload<{
  include: typeof visitInclude;
}>;

type CreateSalesVisitData = {
  date: Date;
  visitedAt: Date;
  repId: number;
  firmName: string;
  address?: string | null;
  meetingType?: SalesVisit["meetingType"];
  employeeCount?: number | null;
  contactName: string;
  contactTitle?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  potentialJobs?: string | null;
  services: SalesService[];
  otherService?: string | null;
  /** Firma kaydına bağlantı */
  customerId?: number | null;
  customerLink?: CustomerLinkType | null;
};

type UpdateSalesVisitData = Partial<Omit<CreateSalesVisitData, "repId">>;

export class SalesVisitRepository {
  findByRepAndDate(repId: number, date: Date): Promise<SalesVisitWithRep[]> {
    return prisma.salesVisit.findMany({
      where: { repId, date },
      include: visitInclude,
      orderBy: { visitedAt: "asc" },
    });
  }

  /** Kişinin görüşmeleri, en yeni üstte; arama Türkçe harflere duyarsız (bkz. search) */
  async findPastByRep(
    repId: number,
    options: { query?: string; excludeDate?: Date; skip: number; take: number },
  ): Promise<{ visits: SalesVisitWithRep[]; total: number }> {
    const where = {
      repId,
      ...(options.excludeDate ? { NOT: { date: options.excludeDate } } : {}),
    } satisfies Prisma.SalesVisitWhereInput;
    const orderBy = [
      { date: "desc" },
      { visitedAt: "desc" },
      { id: "desc" },
    ] satisfies Prisma.SalesVisitOrderByWithRelationInput[];

    const needle = options.query ? foldText(options.query) : "";
    if (!needle) {
      const [visits, total] = await Promise.all([
        prisma.salesVisit.findMany({
          where,
          include: visitInclude,
          orderBy,
          skip: options.skip,
          take: options.take,
        }),
        prisma.salesVisit.count({ where }),
      ]);
      return { visits, total };
    }

    const matched = (
      await prisma.salesVisit.findMany({ where, include: visitInclude, orderBy })
    ).filter((visit) => matchesText(visit, needle));
    return {
      visits: matched.slice(options.skip, options.skip + options.take),
      total: matched.length,
    };
  }

  /** Verilen günlerden gönderilmiş olanlar (getTime değerleri) */
  async findSubmittedDates(userId: number, dates: Date[]): Promise<Set<number>> {
    if (dates.length === 0) return new Set();
    const days = await prisma.salesVisitDay.findMany({
      where: { userId, status: "SUBMITTED", date: { in: dates } },
      select: { date: true },
    });
    return new Set(days.map((day) => day.date.getTime()));
  }

  findById(id: number): Promise<SalesVisitWithRep | null> {
    return prisma.salesVisit.findUnique({
      where: { id },
      include: visitInclude,
    });
  }

  create(data: CreateSalesVisitData): Promise<SalesVisitWithRep> {
    return prisma.salesVisit.create({
      data,
      include: visitInclude,
    });
  }

  update(id: number, data: UpdateSalesVisitData): Promise<SalesVisitWithRep> {
    return prisma.salesVisit.update({
      where: { id },
      data,
      include: visitInclude,
    });
  }
  findDayStatus(userId: number, date: Date) {
    return prisma.salesVisitDay.findUnique({
      where: {
        userId_date: { userId, date },
      },
    });
  }

  submitDay(userId: number, date: Date, submittedAt: Date) {
    return prisma.salesVisitDay.upsert({
      where: {
        userId_date: { userId, date },
      },
      create: {
        userId,
        date,
        status: "SUBMITTED",
        submittedAt,
      },
      update: {
        status: "SUBMITTED",
        submittedAt,
      },
    });
  }
    /** Yönetici listesi: yalnızca gönderilmiş günlerin ziyaretleri */
  async findBetweenDates(from: Date, to: Date): Promise<SalesVisitWithRep[]> {
    const visits = await prisma.salesVisit.findMany({
      where: {
        date: { gte: from, lte: to },
      },
      include: visitInclude,
      orderBy: [{ date: "desc" }, { visitedAt: "desc" }],
    });
    return this.keepSubmitted(visits);
  }

  /**
   * Firma, görüşülen kişi, adres, not ve çıkabilecek işlerde arar.
   * Satışçıya göre süzme ekranda ayrı yapılır (satışçı seçimi).
   * Veritabanının büyük/küçük harf eşlemesi Türkçe İ/ı'yı tanımadığı için
   * ("İNŞAAT" ile "inşaat" eşleşmiyordu) karşılaştırma burada yapılır;
   * Türkçe harfler de sadeleştirilir ("insaat" yazan "İNŞAAT"ı bulur).
   */
  async search(query: string, service?: SalesService): Promise<SalesVisitWithRep[]> {
    const needle = foldText(query);
    if (!needle) return [];

    const visits = await prisma.salesVisit.findMany({
      include: visitInclude,
      orderBy: [{ date: "desc" }, { visitedAt: "desc" }],
    });

    const matched = visits.filter(
      (visit) =>
        (service !== undefined && visit.services.includes(service)) ||
        matchesText(visit, needle),
    );
    return this.keepSubmitted(matched);
  }

  findByFirmName(firmName: string): Promise<SalesVisitWithRep[]> {
    return prisma.salesVisit.findMany({
      where: {
        firmName: { equals: firmName.trim(), mode: "insensitive" },
      },
      include: visitInclude,
      orderBy: [{ date: "desc" }, { visitedAt: "desc" }],
    });
  }

  async markRead(id: number): Promise<void> {
    await prisma.salesVisit.update({
      where: { id },
      data: { isRead: true },
    });
  }
  async countUnread(): Promise<number> {
  const unread = await prisma.salesVisit.findMany({
    where: { isRead: false },
    include: visitInclude,
  });

  return (await this.keepSubmitted(unread)).length;
}
  /** SATIŞ ekibinin yöneticisi ve üyeleri (yalnızca aktif kullanıcılar) */
  async findSalesTeam() {
    const teams = await prisma.team.findMany({
      where: { name: SALES_TEAM_NAME },
      select: { id: true, managerId: true },
    });
    if (teams.length === 0) return [];

    const members = await prisma.teamMember.findMany({
      where: { teamId: { in: teams.map((team) => team.id) } },
      select: { userId: true },
    });

    const userIds = new Set<number>(members.map((member) => member.userId));
    teams.forEach((team) => {
      if (team.managerId !== null) userIds.add(team.managerId);
    });

    return prisma.user.findMany({
      where: { isActive: true, id: { in: [...userIds] } },
      select: repSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }
  findDayStatusesByDate(date: Date) {
    return prisma.salesVisitDay.findMany({
      where: { date },
    });
  }

  /**
   * Tarih aralığında, satışçının "Gönder" dediği günlerin ziyaretleri:
   * kişi başına ziyaret sayısı ve son ziyaret günü (listeyle aynı kural).
   */
  async submittedVisitStatsByRep(
    from: Date,
    to: Date,
  ): Promise<Array<{ repId: number; count: number; lastDate: Date }>> {
    const visits = await prisma.salesVisit.findMany({
      where: { date: { gte: from, lte: to } },
      select: { repId: true, date: true },
    });
    if (visits.length === 0) return [];

    const days = await prisma.salesVisitDay.findMany({
      where: {
        status: "SUBMITTED",
        userId: { in: [...new Set(visits.map((visit) => visit.repId))] },
        date: { gte: from, lte: to },
      },
      select: { userId: true, date: true },
    });
    const submitted = new Set(
      days.map((day) => `${day.userId}|${day.date.toISOString()}`),
    );

    const stats = new Map<number, { count: number; lastDate: Date }>();
    for (const visit of visits) {
      if (!submitted.has(`${visit.repId}|${visit.date.toISOString()}`)) continue;
      const current = stats.get(visit.repId);
      if (!current) {
        stats.set(visit.repId, { count: 1, lastDate: visit.date });
      } else {
        current.count += 1;
        if (visit.date > current.lastDate) current.lastDate = visit.date;
      }
    }

    return [...stats].map(([repId, value]) => ({ repId, ...value }));
  }

  /**
   * Satışçının ziyaret girdiği ama "Gönder" demediği günler (until dahil),
   * eskiden yeniye; her gün için ziyaret sayısı.
   */
  async findUnsentDays(
    repId: number,
    until: Date,
  ): Promise<Array<{ date: Date; count: number }>> {
    const rows = await prisma.salesVisit.groupBy({
      by: ["date"],
      where: { repId, date: { lte: until } },
      _count: { _all: true },
      orderBy: { date: "asc" },
    });
    if (rows.length === 0) return [];

    const submitted = await prisma.salesVisitDay.findMany({
      where: {
        userId: repId,
        status: "SUBMITTED",
        date: { in: rows.map((row) => row.date) },
      },
      select: { date: true },
    });
    const sent = new Set(submitted.map((day) => day.date.getTime()));

    return rows
      .filter((row) => !sent.has(row.date.getTime()))
      .map((row) => ({ date: row.date, count: row._count._all }));
  }

  async countVisitsByRepForDate(
    date: Date,
  ): Promise<Array<{ repId: number; count: number }>> {
    const rows = await prisma.salesVisit.groupBy({
      by: ["repId"],
      where: { date },
      _count: { _all: true },
    });

    return rows.map((row) => ({ repId: row.repId, count: row._count._all }));
  }
  async delete(id: number): Promise<void> {
    await prisma.salesVisit.delete({ where: { id } });
  }

  // ---------- Dosyalar (teklif vb.) ----------

  createAttachment(data: {
    visitId: number;
    fileName: string;
    storedName: string;
    mimeType: string;
    size: number;
    uploadedById: number;
  }) {
    return prisma.salesVisitAttachment.create({ data });
  }

  /** Dosya ve ait olduğu ziyaret (sahibi ve günü) */
  findAttachment(id: number) {
    return prisma.salesVisitAttachment.findUnique({
      where: { id },
      include: { visit: { select: { id: true, repId: true, date: true } } },
    });
  }

  async deleteAttachment(id: number): Promise<void> {
    await prisma.salesVisitAttachment.delete({ where: { id } });
  }

  /** Kişinin (rolden ya da kendisine özel) bu izni var mı? Admin her şeye sahiptir. */
  async userHasPermission(userId: number, permission: string): Promise<boolean> {
    const count = await prisma.user.count({
      where: {
        id: userId,
        isActive: true,
        OR: [
          { role: "ADMIN" },
          ...permissionHolderWhere(permission),
        ],
      },
    });
    return count > 0;
  }
  
  /** Satışçının "Gönder"e bastığı günlere ait ziyaretleri bırakır, taslakları çıkarır */
  private async keepSubmitted(
    visits: SalesVisitWithRep[],
  ): Promise<SalesVisitWithRep[]> {
    if (visits.length === 0) return visits;

    const days = await prisma.salesVisitDay.findMany({
      where: {
        status: "SUBMITTED",
        userId: { in: [...new Set(visits.map((visit) => visit.repId))] },
        date: { in: visits.map((visit) => visit.date) },
      },
      select: { userId: true, date: true },
    });

    const submitted = new Set(
      days.map((day) => `${day.userId}|${day.date.toISOString()}`),
    );
    return visits.filter((visit) =>
      submitted.has(`${visit.repId}|${visit.date.toISOString()}`),
    );
  }
}

