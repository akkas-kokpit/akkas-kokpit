import { prisma } from "../config/env.js";
import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import type {
  IsgCheckCategory,
  IsgEntryKind,
  IsgEntryStatus,
  IsgFirmStatus,
  Prisma,
} from "../generated/prisma/client.js";
import { normalizeSearch } from "../utils/customer-search.js";
import { permissionHolderWhere } from "../utils/effective-permissions.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { firmTokens, similarFirmTokens } from "../utils/isg-firm-match.js";
import { displayFirmName } from "../utils/isg-short-name.js";
import { IsgPlanService } from "./isg-plan.service.js";
import { sendPushToUser } from "./push.service.js";
import { fromDateOnly, isValidDateString, toDateOnly, todayInIstanbul } from "../utils/istanbul-date.js";

/**
 * İSG: uzmanın firmaları ve aylık ziyaret takvimi.
 *
 * Kurallar:
 * - Firmalar herkes için tek listedir; her firmaya sorumlu uzman atanır.
 *   Uzman kendi firmalarını düzenler, yeni firma eklerse kendisine atanır.
 * - Uzman kendi takvimini düzenler.
 * - "isg:view-all" izni olan (İSG yöneticisi) uzman seçer; her uzmanın
 *   takvimini görür, düzenler; firmaları uzmanlara atar, OSGB firmalarını aktarır.
 * - Takvimdeki ziyaret bir firmaya bağlıdır. Firmanın ziyareti varsa firma
 *   silinmez, "Hizmet bitti" yapılır; geçmiş ziyaretler kalır.
 */

export type IsgActor = { id: number; permissions: Permission[] };

const VIEW_ALL: Permission = "isg:view-all";
/** Firmayı uzmana atama; "Bütün uzmanlar" izninden ayrı verilir */
const ASSIGN: Permission = "isg-firms:assign";
const CALENDAR_PAGE: Permission = "isg-calendar:manage";
const FIRMS_PAGE: Permission = "isg-firms:manage";

const personSelect = { id: true, firstName: true, lastName: true } as const;

const firmSelect = {
  id: true,
  expertId: true,
  name: true,
  shortName: true,
  customerId: true,
  district: true,
  physicianName: true,
  monthlyVisits: true,
  note: true,
  isPrivate: true,
  createdById: true,
  status: true,
  endedAt: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { id: true, name: true, district: true, city: true } },
} satisfies Prisma.IsgFirmSelect;

type FirmOwner = { expertId: number | null; isPrivate: boolean; createdById: number | null };
const ownerSelect = { expertId: true, isPrivate: true, createdById: true } as const;

type FirmRow = Prisma.IsgFirmGetPayload<{ select: typeof firmSelect }>;

const entrySelect = {
  id: true,
  expertId: true,
  date: true,
  kind: true,
  firmId: true,
  withPhysician: true,
  physicianName: true,
  status: true,
  note: true,
  sortOrder: true,
  updatedAt: true,
} satisfies Prisma.IsgCalendarEntrySelect;

type EntryRow = Prisma.IsgCalendarEntryGetPayload<{ select: typeof entrySelect }>;

/* ---------- Hatalar ---------- */

function invalid(message: string, field?: string, code = "ISG_INVALID") {
  return new AppError(message, {
    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
    code,
    ...(field ? { errors: [{ field, message }] } : {}),
  });
}

function notFound(message: string) {
  return new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code: "ISG_NOT_FOUND" });
}

function forbidden(message = "Bu uzmanın kayıtlarını görme yetkiniz yok.") {
  return new AppError(message, { statusCode: HTTP_STATUS.FORBIDDEN, code: "ISG_FORBIDDEN" });
}

/* ---------- Yardımcılar ---------- */

/** Aynı firmanın farklı yazımları tek kayıt olsun: "EKOPACK A.Ş." = "ekopack as" */
export function firmMatchKey(name: string): string {
  return normalizeSearch(name);
}

/** "A Sınıfı İş Güvenliği Uzmanı", "İSG Uzmanı"; hekim ve diğer sağlık personeli değil */
function isExpertTitle(title: string): boolean {
  const text = normalizeSearch(title);
  return /\buzman/.test(text) && /\bis (sagligi ve )?guvenli|\bisg\b/.test(text);
}

/** "İşyeri Hekimi"; hekim yardımcısı ve asistanı değil */
function isPhysicianTitle(title: string): boolean {
  const text = normalizeSearch(title);
  return /\bhekim/.test(text) && !/\b(yardimci|asistan)/.test(text);
}

function cleanText(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

/** "2026-12" → ayın ilk günü ve bir sonraki ayın ilk günü */
function monthRange(month: string): { start: Date; end: Date } {
  const [year, monthIndex] = month.split("-").map(Number);
  return {
    start: new Date(Date.UTC(year, monthIndex - 1, 1)),
    end: new Date(Date.UTC(year, monthIndex, 1)),
  };
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthIndex] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthIndex - 1 + delta, 1)).toISOString().slice(0, 7);
}

/** Türkçe sıralama: veritabanı "Ö"yü "P"den sonraya koyar */
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, "tr", { numeric: true });

function fullName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`.trim();
}

/** Uzman firmaya kendi kısa adını verdiyse onun ekranlarında ortak ad yerine o görünür */
export function withNickname<T extends { shortName: string | null; nicknames: { shortName: string }[] }>(firm: T): T {
  return firm.nicknames.length ? { ...firm, shortName: firm.nicknames[0].shortName } : firm;
}

function toFirmDto(firm: FirmRow) {
  return {
    id: firm.id,
    expertId: firm.expertId,
    name: firm.name,
    shortName: firm.shortName,
    /** Takvimde görünen ad: kısa ad, yoksa unvandan türetilen */
    displayName: displayFirmName(firm),
    customerId: firm.customerId,
    customerName: firm.customer?.name ?? null,
    district: firm.district ?? firm.customer?.district ?? null,
    physicianName: firm.physicianName,
    monthlyVisits: firm.monthlyVisits,
    note: firm.note,
    /** Uzmanın kendi eklediği; diğer uzmanlar görmez */
    isPrivate: firm.isPrivate,
    status: firm.status,
    endedAt: firm.endedAt?.toISOString() ?? null,
    createdAt: firm.createdAt.toISOString(),
  };
}

function toEntryDto(entry: EntryRow) {
  return {
    id: entry.id,
    expertId: entry.expertId,
    date: fromDateOnly(entry.date),
    kind: entry.kind,
    firmId: entry.firmId,
    withPhysician: entry.withPhysician,
    physicianName: entry.physicianName,
    status: entry.status,
    note: entry.note,
    sortOrder: entry.sortOrder,
  };
}

/** Geri alma için: firmada ne, neyden neye değişti; giden uzmanda listelerin önceki hali */
type IsgFirmChange = {
  firmId: number;
  field: "expert" | "visitor" | "physician";
  from: number | string | null;
  to: number | string | null;
  lists?: { expertId: number; listed: boolean }[];
};

export class IsgService {
  /* ---------- Yetki ---------- */

  canViewAll(actor: IsgActor): boolean {
    return actor.permissions.includes(VIEW_ALL);
  }

  canAssign(actor: IsgActor): boolean {
    return actor.permissions.includes(ASSIGN);
  }

  /** Firmanın atanacağı uzman: yalnız atama izni olan seçer */
  private async resolveAssignee(actor: IsgActor, expertId: number | null | undefined): Promise<number | null> {
    if (!this.canAssign(actor)) {
      throw forbidden("Firmayı uzmana atama yetkiniz yok.");
    }
    if (!expertId) return null;
    const user = await prisma.user.findUnique({ where: { id: expertId }, select: { id: true } });
    if (!user) throw notFound("Uzman bulunamadı.");
    return user.id;
  }

  /**
   * İşlemin yapılacağı uzman. Verilmezse kişinin kendisi.
   * Başka uzman için "isg:view-all" gerekir.
   */
  async resolveExpert(actor: IsgActor, expertId?: number | null): Promise<number> {
    if (!expertId || expertId === actor.id) return actor.id;
    if (!this.canViewAll(actor)) throw forbidden();

    const user = await prisma.user.findUnique({
      where: { id: expertId },
      select: { id: true },
    });
    if (!user) throw notFound("Uzman bulunamadı.");
    return user.id;
  }

  /** Yönetici her firmayı, uzman kendisine atalı olanı ve kendi eklediğini düzenler */
  private canEditFirm(actor: IsgActor, firm: FirmOwner): boolean {
    return (
      this.canViewAll(actor) || firm.expertId === actor.id || (firm.isPrivate && firm.createdById === actor.id)
    );
  }

  private assertFirmEditor(actor: IsgActor, firm: FirmOwner) {
    if (!this.canEditFirm(actor, firm)) {
      throw forbidden("Bu firma size atanmamış; yalnız İSG yöneticisi düzenleyebilir.");
    }
  }

  private assertOwner(actor: IsgActor, expertId: number) {
    if (expertId !== actor.id && !this.canViewAll(actor)) {
      throw forbidden("Bu kayıt başka bir uzmana ait.");
    }
  }

  /**
   * İş güvenliği uzmanları: kişi kartındaki unvanı uzman olan ya da Kokpit'e
   * adı "Uz." ile kaydedilmiş ("Uz.Adem EROL") aktif kişiler. Kokpit'te İSG izni
   * olmasa da yönetici takvimini görüp düzenleyebilsin diye listeye girerler.
   */
  async titledExpertIds(): Promise<number[]> {
    // Türkçe İ/ı veritabanı aramasında tutmadığı için unvanlar burada karşılaştırılır
    const titles = await prisma.jobTitle.findMany({ select: { id: true, nameTr: true } });
    const titleIds = titles.filter((title) => isExpertTitle(title.nameTr)).map((title) => title.id);
    const users = await prisma.user.findMany({
      where: {
        isActive: true,
        OR: [
          { profile: { jobTitleId: { in: titleIds } } },
          ...["Uz.", "Uz ", "Uzm.", "Uzm "].map((prefix) => ({
            firstName: { startsWith: prefix, mode: "insensitive" as const },
          })),
        ],
      },
      select: { id: true, firstName: true, profile: { select: { jobTitleId: true } } },
    });
    return users
      .filter((user) => {
        const titleId = user.profile?.jobTitleId;
        // "Uz.Dr.": uzman hekim, iş güvenliği uzmanı değil
        return (titleId && titleIds.includes(titleId)) || !/^uzm?\b[.\s]*dr\b/i.test(user.firstName);
      })
      .map((user) => user.id);
  }

  /**
   * Kokpit'teki hekimler ("Dr. Ali KÖSE"): adı "Dr." ya da "Uz.Dr." ile kayıtlı
   * veya unvanı hekim olan aktif kişiler. Takvimde "Kiminle" ve hekim adı
   * alanlarında öneri olarak çıkar; uzman listesine girmezler.
   */
  async physicianNames(): Promise<string[]> {
    const titles = await prisma.jobTitle.findMany({ select: { id: true, nameTr: true } });
    const users = await prisma.user.findMany({
      where: {
        isActive: true,
        OR: [
          {
            profile: {
              jobTitleId: {
                in: titles.filter((title) => isPhysicianTitle(title.nameTr)).map((title) => title.id),
              },
            },
          },
          ...["Dr.", "Dr ", "Uz.", "Uz ", "Uzm.", "Uzm "].map((prefix) => ({
            firstName: { startsWith: prefix, mode: "insensitive" as const },
          })),
        ],
      },
      select: {
        firstName: true,
        lastName: true,
        profile: { select: { jobTitle: { select: { nameTr: true } } } },
      },
    });
    const prefix = /^(uzm?\b[.\s]*)?dr\b[.\s]*/i;
    const names = users
      .filter(
        (user) =>
          prefix.test(user.firstName) || isPhysicianTitle(user.profile?.jobTitle?.nameTr ?? ""),
      )
      .map((user) => `Dr. ${fullName(user).replace(prefix, "")}`);
    return [...new Set(names)].sort((a, b) => a.localeCompare(b, "tr"));
  }

  /** Yönetici: listede olmayan kişiyi adıyla arar (unvanı girilmemiş uzman için) */
  async searchPeople(actor: IsgActor, query: string) {
    if (!this.canViewAll(actor)) throw forbidden();
    const words = normalizeSearch(query).split(" ").filter(Boolean);
    if (words.join("").length < 2) return [];
    const users = await prisma.user.findMany({
      where: { isActive: true },
      select: { ...personSelect, profile: { select: { jobTitle: { select: { nameTr: true } } } } },
    });
    return users
      .map((user) => ({
        id: user.id,
        name: fullName(user),
        title: user.profile?.jobTitle?.nameTr ?? null,
      }))
      .filter((person) => words.every((word) => normalizeSearch(person.name).includes(word)))
      .sort(byName)
      .slice(0, 20);
  }

  /**
   * Uzman listesi (yönetici için): iş güvenliği uzmanları (titledExpertIds), İSG
   * sayfalarından birinin izni olan aktif kişiler ve firması ya da takvim kaydı
   * olan herkes. includeId: adla aranıp seçilen, henüz kaydı olmayan kişi.
   */
  async experts(actor: IsgActor, includeId?: number) {
    if (!this.canViewAll(actor) && !this.canAssign(actor)) {
      const me = await prisma.user.findUnique({ where: { id: actor.id }, select: personSelect });
      return me ? [{ id: me.id, name: fullName(me), activeFirmCount: 0, isExpert: true }] : [];
    }

    const titled = new Set(await this.titledExpertIds());

    const users = await prisma.user.findMany({
      where: {
        OR: [
          {
            isActive: true,
            OR: [...permissionHolderWhere(CALENDAR_PAGE), ...permissionHolderWhere(FIRMS_PAGE)],
          },
          { isgFirms: { some: {} } },
          { isgListedFirms: { some: {} } },
          { isgEntries: { some: {} } },
          { id: { in: includeId ? [...titled, includeId] : [...titled] } },
        ],
      },
      select: {
        ...personSelect,
        isActive: true,
        _count: {
          select: { isgFirms: true, isgListedFirms: { where: { firm: { status: "ACTIVE" } } }, isgEntries: true },
        },
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });

    return users.map((user) => ({
      id: user.id,
      name: fullName(user),
      isActive: user.isActive,
      /** Uzmanın listesindeki (gittiği) firmalar; atamadan ayrıdır */
      activeFirmCount: user._count.isgListedFirms,
      /** false: yalnız izni olan kişi (yönetici, yazılım); listede ayrı grupta durur */
      isExpert:
        titled.has(user.id) ||
        user._count.isgFirms > 0 ||
        user._count.isgListedFirms > 0 ||
        user._count.isgEntries > 0 ||
        user.id === includeId,
    })).sort(byName);
  }

  /* ---------- Firmalar: herkes için tek liste ---------- */

  /**
   * Bütün İSG firmaları. Herkes bütün listeyi görür (kimin hangi firmaya
   * baktığı görünsün). Düzenleme: yönetici her firmayı, uzman kendi
   * firmalarını. Filtre: "mine" kendi firmalarım, "unassigned" atanmamışlar,
   * sayı verilirse o uzmanın firmaları.
   */
  async listFirms(actor: IsgActor, filter?: "mine" | "unassigned" | number) {
    const where: Prisma.IsgFirmWhereInput =
      filter === "mine"
        ? { AND: [{ listedBy: { some: { expertId: actor.id } } }] }
        : filter === "unassigned"
          ? { expertId: null }
          : typeof filter === "number"
            ? { expertId: filter }
            : {};
    // Uzman, başka uzmanın kendi eklediği (özel) firmaları görmez
    if (!this.canViewAll(actor) && !this.canAssign(actor)) {
      where.OR = [
        { isPrivate: false },
        { expertId: actor.id },
        { createdById: actor.id },
        { listedBy: { some: { expertId: actor.id } } },
      ];
    }

    const firms = await prisma.isgFirm.findMany({
      where,
      select: {
        ...firmSelect,
        expert: { select: personSelect },
        visitor: { select: personSelect },
        listedBy: { select: { expert: { select: personSelect } } },
        nicknames: { where: { expertId: actor.id }, select: { shortName: true } },
      },
    });
    firms.sort((a, b) => (a.status === b.status ? byName(a, b) : a.status === "ACTIVE" ? -1 : 1));

    // Son ziyaret ve gidilen ziyaret sayısı (bilgi için)
    const visits = await prisma.isgCalendarEntry.groupBy({
      by: ["firmId"],
      where: {
        kind: "VISIT",
        status: "DONE",
        firmId: { in: firms.map((firm) => firm.id) },
      },
      _max: { date: true },
      _count: { _all: true },
    });
    const byFirm = new Map(visits.map((row) => [row.firmId, row]));
    // Bu ay firmaya giden uzmanlar: takvimdeki ziyaretler ("gidilmedi" hariç).
    // Atamadan ayrıdır; başka uzman da gidiyor olabilir.
    const month = monthRange(todayInIstanbul().slice(0, 7));
    const goingRows = await prisma.isgCalendarEntry.groupBy({
      by: ["firmId", "expertId"],
      where: {
        kind: "VISIT",
        status: { not: "MISSED" },
        date: { gte: month.start, lt: month.end },
        firmId: { in: firms.map((firm) => firm.id) },
      },
      _count: { _all: true },
    });
    const goingPeople = await prisma.user.findMany({
      where: { id: { in: [...new Set(goingRows.map((row) => row.expertId))] } },
      select: personSelect,
    });
    const nameOf = new Map(goingPeople.map((person) => [person.id, fullName(person)]));
    const goingByFirm = new Map<number, { id: number; name: string; visits: number }[]>();
    for (const row of goingRows) {
      const list = goingByFirm.get(row.firmId!) ?? [];
      list.push({ id: row.expertId, name: nameOf.get(row.expertId) ?? "–", visits: row._count._all });
      goingByFirm.set(row.firmId!, list);
    }
    const canManage = this.canViewAll(actor);
    const pending = await prisma.isgFirmMatch.findMany({
      where: { rejected: false },
      select: { privateFirmId: true, officialFirmId: true },
    });
    const pendingIds = new Set(pending.flatMap((row) => [row.privateFirmId, row.officialFirmId]));

    return firms.map((firm) => {
      const stat = byFirm.get(firm.id);
      return {
        // Yönetici ortak adı görür ve düzenler; uzman kendi verdiği adı
        ...toFirmDto(canManage ? firm : withNickname(firm)),
        expertName: firm.expert ? fullName(firm.expert) : null,
        lastVisitDate: stat?._max.date ? fromDateOnly(stat._max.date) : null,
        doneVisitCount: stat?._count._all ?? 0,
        /** Seçilmiş giden uzman; atalı uzmandan farklı olabilir */
        visitorId: firm.visitor?.id ?? null,
        visitorName: firm.visitor ? fullName(firm.visitor) : null,
        /** Bu ay takviminde bu firma olan uzmanlar, çok gidenden aza */
        visitors: (goingByFirm.get(firm.id) ?? []).sort(
          (a, b) => b.visits - a.visits || a.name.localeCompare(b.name, "tr"),
        ),
        /** Uzmanın eklediği firmayla Kokpit'ten gelen firma için "Aynı firma mı?" sorusu bekliyor */
        matchPending: pendingIds.has(firm.id),
        canEdit: this.canEditFirm(actor, firm),
        /** Kişinin kendi listesinde (gittiği firma); atamadan ayrıdır */
        isListed: firm.listedBy.some((row) => row.expert.id === actor.id),
        /** Firmayı listesinde tutan uzmanlar; boşsa firmaya giden yok */
        listedBy: firm.listedBy.map((row) => ({ id: row.expert.id, name: fullName(row.expert) })),
      };
    });
  }

  /**
   * Firma ekler (tek ya da alt alta yazılmış birçok ad). Uzmanın eklediği firma
   * kendisinindir. Atama izni olan uzman seçebilir. "list": takvimden eklenir;
   * firma atanmadan o uzmanın listesine girer.
   */
  async createFirms(
    actor: IsgActor,
    input: {
      expertId?: number | null;
      list?: boolean;
      names: string[];
      shortName?: string | null;
      customerId?: number | null;
      district?: string | null;
      physicianName?: string | null;
      monthlyVisits?: number;
      note?: string | null;
    },
  ) {
    const manager = this.canViewAll(actor);
    // Listesine eklenecek uzman (takvimden ekleme)
    const listFor = input.list ? await this.resolveExpert(actor, input.expertId) : null;
    // Firma eklemek atama değildir: uzmanın eklediği firma kendi listesine girer, atanmamış kalır
    const own = !manager && (!input.expertId || input.expertId === actor.id);
    const expertId = !input.list && !own && input.expertId ? await this.resolveAssignee(actor, input.expertId) : null;

    // Aynı listede iki kez yazılan ad tek kayıt olur
    const unique = new Map<string, string>();
    for (const raw of input.names) {
      const name = raw.trim().replace(/\s+/g, " ");
      const key = firmMatchKey(name);
      if (key && !unique.has(key)) unique.set(key, name);
    }
    if (unique.size === 0) throw invalid("Firma adını yazın.", "names");
    const single = unique.size === 1;

    if (input.customerId && single) {
      const customer = await prisma.customer.findUnique({
        where: { id: input.customerId },
        select: { id: true },
      });
      if (!customer) throw invalid("Seçilen firma bulunamadı.", "customerId");
      const linked = await prisma.isgFirm.findUnique({
        where: { customerId: input.customerId },
        select: { name: true, expert: { select: personSelect } },
      });
      if (linked) {
        throw invalid(
          `Bu firma listede "${linked.name}" adıyla zaten var${linked.expert ? ` (uzman: ${fullName(linked.expert)})` : " (atanmamış)"}.`,
          "names",
          "ISG_FIRM_EXISTS",
        );
      }
    }

    const existing = await prisma.isgFirm.findMany({
      where: { matchKey: { in: [...unique.keys()] } },
      select: { id: true, matchKey: true, name: true, status: true, expert: { select: personSelect } },
    });
    const existingKeys = new Map(existing.map((firm) => [firm.matchKey, firm]));

    if (single && existingKeys.size === 1) {
      const firm = existing[0];
      // Bütün firmalar içinde varsa yenisi açılmaz: takvimden ya da uzmanın kendi
      // sayfasından eklenen firma, sorumlusu değişmeden listeye girer
      if (firm.status === "ACTIVE" && (listFor || own)) {
        await this.addToList(actor, firm.id, listFor ?? actor.id);
        return { created: 0, claimed: 1, skipped: [] as string[], firmIds: [firm.id] };
      }
      if (!firm.expert && firm.status === "ACTIVE" && expertId) {
        await prisma.isgFirm.updateMany({
          where: { matchKey: firm.matchKey, expertId: null },
          data: { expertId },
        });
        return { created: 0, claimed: 1, skipped: [] as string[], firmIds: [firm.id] };
      }
      const owner = firm.expert ? `uzman: ${fullName(firm.expert)}` : "atanmamış";
      throw invalid(
        firm.status === "ENDED"
          ? `"${firm.name}" listede "Hizmet bitti" olarak duruyor (${owner}).`
          : `"${firm.name}" listede zaten var (${owner}).`,
        "names",
        "ISG_FIRM_EXISTS",
      );
    }

    const toCreate = [...unique.entries()].filter(([key]) => !existingKeys.has(key));
    await prisma.isgFirm.createMany({
      data: toCreate.map(([matchKey, name]) => ({
        expertId,
        name,
        matchKey,
        customerId: single ? (input.customerId ?? null) : null,
        shortName: single ? cleanText(input.shortName) : null,
        district: single ? cleanText(input.district) : null,
        physicianName: cleanText(input.physicianName),
        monthlyVisits: input.monthlyVisits ?? 1,
        note: single ? cleanText(input.note) : null,
        // Uzmanın eklediği firma yalnız kendi listesinde durur; ortak listeye haftalık aktarımla gelir
        isPrivate: own,
        createdById: actor.id,
      })),
      skipDuplicates: true,
    });
    const created = await prisma.isgFirm.findMany({
      where: { matchKey: { in: toCreate.map(([key]) => key) } },
      select: { id: true },
    });
    // Uzmanın eklediği firma kendi listesine girer; yalnız atanan firma listeye girmez
    const listOwner = listFor ?? (own ? actor.id : null);
    if (listOwner) {
      await prisma.isgListedFirm.createMany({
        data: created.map((firm) => ({ expertId: listOwner, firmId: firm.id })),
        skipDuplicates: true,
      });
    }
    // Listede Kokpit'ten gelmiş benzer firma varsa uzmana hemen sorulur
    if (own && created.length > 0) await this.suggestMatches(created.map((firm) => firm.id));

    return {
      /** Eklenen firmalar (takvime doğrudan yazılan firma hemen o güne konur) */
      firmIds: created.map((firm) => firm.id),
      created: toCreate.length,
      claimed: 0,
      skipped: [...existingKeys.values()].map((firm) => firm.name),
    };
  }

  /**
   * "Listeye ekle": firma takvimin yanındaki listede görünür. Atama değildir;
   * başka uzmana atalı firma da eklenebilir, sorumlusu ve bilgileri değişmez.
   */
  async addToList(actor: IsgActor, id: number, expertIdInput?: number) {
    const expertId = await this.resolveExpert(actor, expertIdInput);
    const firm = await prisma.isgFirm.findUnique({
      where: { id },
      select: { name: true, expertId: true, status: true, isPrivate: true, createdById: true },
    });
    const hidden =
      firm?.isPrivate && !this.canViewAll(actor) && firm.expertId !== actor.id && firm.createdById !== actor.id;
    if (!firm || hidden) throw notFound("Firma bulunamadı.");
    if (firm.status === "ENDED") {
      throw invalid(`"${firm.name}" için hizmet bitti olarak işaretli.`, undefined, "ISG_FIRM_ENDED");
    }
    await prisma.isgListedFirm.upsert({
      where: { expertId_firmId: { expertId, firmId: id } },
      create: { expertId, firmId: id },
      update: { hidden: false },
    });
    return { ok: true };
  }

  /** Firmayı uzmanın listesinden çıkarır; atama ve takvimdeki ziyaretler kalır */
  async removeFromList(actor: IsgActor, id: number, expertIdInput?: number) {
    const expertId = await this.resolveExpert(actor, expertIdInput);
    await prisma.$transaction([
      prisma.isgListedFirm.deleteMany({ where: { expertId, firmId: id } }),
      // Listeden çıkaran artık gitmiyordur; giden uzman olarak da kalmaz
      prisma.isgFirm.updateMany({ where: { id, visitorId: expertId }, data: { visitorId: null } }),
    ]);
  }

  /**
   * Uzmanın firmaya kendi takviminde verdiği kısa ad (boş = ortak ada döner).
   * Firma aynı firmadır: ortak adı, unvanı ve öteki uzmanların takvimi değişmez.
   */
  async setNickname(actor: IsgActor, id: number, input: { expertId?: number; shortName?: string | null }) {
    const expertId = await this.resolveExpert(actor, input.expertId);
    const firm = await prisma.isgFirm.findFirst({
      where: {
        id,
        OR: [{ expertId }, { listedBy: { some: { expertId } } }, { entries: { some: { expertId } } }],
      },
      select: { id: true },
    });
    if (!firm) throw notFound("Firma listenizde değil.");
    const shortName = cleanText(input.shortName);
    if (shortName) {
      await prisma.isgFirmNickname.upsert({
        where: { expertId_firmId: { expertId, firmId: id } },
        create: { expertId, firmId: id, shortName },
        update: { shortName },
      });
    } else await prisma.isgFirmNickname.deleteMany({ where: { expertId, firmId: id } });
    return { shortName };
  }

  /* ---------- Kontrol tablolarına elle yazılan satırlar ---------- */

  async addCheckNote(
    actor: IsgActor,
    input: {
      expertId?: number;
      month: string;
      category: IsgCheckCategory;
      firmId?: number | null;
      text: string;
      note?: string | null;
    },
  ) {
    const expertId = await this.resolveExpert(actor, input.expertId);
    const text = input.text.trim();
    if (!text) throw invalid("Firma ya da not yazın.", "text");
    if (input.firmId) {
      const firm = await prisma.isgFirm.findUnique({ where: { id: input.firmId }, select: { id: true } });
      if (!firm) throw invalid("Firma bulunamadı.", "firmId");
    }
    return prisma.isgCheckNote.create({
      data: {
        expertId,
        month: input.month,
        category: input.category,
        firmId: input.firmId ?? null,
        text,
        note: input.note?.trim() || null,
        createdById: actor.id,
      },
      select: { id: true, category: true, firmId: true, text: true, note: true },
    });
  }

  /** Kontrol satırının açıklamasını (ikinci sütun) değiştirir */
  async updateCheckNote(actor: IsgActor, id: number, input: { note?: string | null }) {
    const row = await prisma.isgCheckNote.findUnique({ where: { id }, select: { expertId: true } });
    if (!row) throw notFound("Satır bulunamadı.");
    this.assertOwner(actor, row.expertId);
    return prisma.isgCheckNote.update({
      where: { id },
      data: { note: input.note?.trim() || null },
      select: { id: true, category: true, firmId: true, text: true, note: true },
    });
  }

  async deleteCheckNote(actor: IsgActor, id: number) {
    const note = await prisma.isgCheckNote.findUnique({ where: { id }, select: { expertId: true } });
    if (!note) throw notFound("Satır bulunamadı.");
    this.assertOwner(actor, note.expertId);
    await prisma.isgCheckNote.delete({ where: { id } });
  }

  /* ---------- Eşleşme: uzmanın eklediği firma = Kokpit'ten gelen firma ---------- */

  /**
   * Uzmanların eklediği (özel, Kokpit'e bağlı olmayan) firmaları Kokpit'ten
   * gelmiş firmalarla karşılaştırır; benzerler için öneri açar.
   * Daha önce sorulan çift (cevaplanmış ya da bekleyen) yeniden açılmaz.
   */
  async suggestMatches(privateFirmIds?: number[]): Promise<number> {
    const privates = await prisma.isgFirm.findMany({
      where: {
        isPrivate: true,
        customerId: null,
        status: "ACTIVE",
        listedBy: { some: {} },
        ...(privateFirmIds ? { id: { in: privateFirmIds } } : {}),
      },
      select: { id: true, name: true, shortName: true },
    });
    if (privates.length === 0) return 0;
    // Binlerce unvan karşılaştırılıyor: kelimeleri bir kez ayrılır
    const officials = (
      await prisma.isgFirm.findMany({
        where: { customerId: { not: null }, status: "ACTIVE" },
        select: { id: true, name: true },
      })
    ).map((official) => ({ id: official.id, tokens: firmTokens(official.name) }));

    const rows: { privateFirmId: number; officialFirmId: number }[] = [];
    for (const firm of privates) {
      const written = [firm.name, firm.shortName ?? ""].map(firmTokens);
      const found = officials.filter((official) =>
        written.some((tokens) => similarFirmTokens(tokens, official.tokens)),
      );
      // Çok genel bir ad onlarca firmaya benzer; en fazla 3 öneri
      for (const official of found.slice(0, 3)) rows.push({ privateFirmId: firm.id, officialFirmId: official.id });
    }
    if (rows.length === 0) return 0;
    const result = await prisma.isgFirmMatch.createMany({ data: rows, skipDuplicates: true });
    return result.count;
  }

  /** Uzmanın cevaplaması gereken eşleşme soruları (takvimdeki firma listesinin üstünde) */
  async listMatches(actor: IsgActor, expertIdInput?: number) {
    const expertId = await this.resolveExpert(actor, expertIdInput);
    const rows = await prisma.isgFirmMatch.findMany({
      // Soru firmayı listesinde tutan uzmana sorulur; atama değişse de onda kalır
      where: { rejected: false, privateFirm: { listedBy: { some: { expertId } } } },
      orderBy: { id: "asc" },
      select: {
        id: true,
        privateFirm: {
          select: {
            id: true,
            name: true,
            shortName: true,
            nicknames: { where: { expertId }, select: { shortName: true } },
          },
        },
        officialFirm: { select: { id: true, name: true, shortName: true, district: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      firm: { id: row.privateFirm.id, name: row.privateFirm.name, displayName: displayFirmName(withNickname(row.privateFirm)) },
      official: {
        id: row.officialFirm.id,
        name: row.officialFirm.name,
        displayName: displayFirmName(row.officialFirm),
        district: row.officialFirm.district,
      },
    }));
  }

  async answerMatch(actor: IsgActor, id: number, same: boolean) {
    const match = await prisma.isgFirmMatch.findUnique({
      where: { id },
      select: {
        privateFirmId: true,
        officialFirmId: true,
        privateFirm: { select: { ...ownerSelect, listedBy: { where: { expertId: actor.id }, select: { firmId: true } } } },
      },
    });
    if (!match) throw notFound("Eşleşme önerisi bulunamadı.");
    if (!match.privateFirm.listedBy.length) this.assertFirmEditor(actor, match.privateFirm);
    if (!same) {
      await prisma.isgFirmMatch.update({ where: { id }, data: { rejected: true } });
      return { merged: false };
    }
    return this.mergeIntoPrivate(match.privateFirmId, match.officialFirmId);
  }

  /** Uzman kendi eklediği firmayı ortak listedeki Kokpit firmasıyla elle eşleştirir */
  async linkFirm(actor: IsgActor, id: number, officialFirmId: number) {
    const firm = await prisma.isgFirm.findUnique({
      where: { id },
      select: { ...ownerSelect, customerId: true },
    });
    if (!firm) throw notFound("Firma bulunamadı.");
    this.assertFirmEditor(actor, firm);
    if (firm.customerId) throw invalid("Bu firma zaten Kokpit kaydına bağlı.", "officialFirmId");
    const official = await prisma.isgFirm.findUnique({
      where: { id: officialFirmId },
      select: { customerId: true },
    });
    if (!official || !official.customerId) throw invalid("Kokpit'ten gelmiş bir firma seçin.", "officialFirmId");
    return this.mergeIntoPrivate(id, officialFirmId);
  }

  /**
   * İki kayıt birleşir, uzmanın kaydı kalır: Kokpit bağlantısı ve resmi unvan
   * ona geçer; uzmanın yazdığı ad kendi takviminde kalır, öteki uzmanların
   * gördüğü ortak ad değişmez. Kokpit'ten gelen kaydın ziyaretleri ve kontrol satırları taşınır,
   * kayıt silinir.
   */
  private async mergeIntoPrivate(privateFirmId: number, officialFirmId: number) {
    await prisma.$transaction(async (tx) => {
      const firm = await tx.isgFirm.findUniqueOrThrow({ where: { id: privateFirmId } });
      const official = await tx.isgFirm.findUniqueOrThrow({ where: { id: officialFirmId } });
      // Firmayı bugüne kadar yazdığı adla gören uzmanlar aynı adı görmeye devam eder
      const users = await tx.user.findMany({
        where: {
          OR: [
            { isgListedFirms: { some: { firmId: firm.id } } },
            { isgEntries: { some: { firmId: firm.id } } },
          ],
        },
        select: { id: true },
      });
      await tx.isgFirmNickname.createMany({
        data: users.map((user) => ({ expertId: user.id, firmId: firm.id, shortName: firm.shortName ?? firm.name })),
        skipDuplicates: true,
      });
      const nicknames = await tx.isgFirmNickname.findMany({ where: { firmId: official.id } });
      await tx.isgFirmNickname.createMany({
        data: nicknames.map((row) => ({ expertId: row.expertId, firmId: firm.id, shortName: row.shortName })),
        skipDuplicates: true,
      });
      await tx.isgCalendarEntry.updateMany({ where: { firmId: official.id }, data: { firmId: firm.id } });
      await tx.isgCheckNote.updateMany({ where: { firmId: official.id }, data: { firmId: firm.id } });
      // Kokpit firmasını listesine eklemiş uzmanlarda birleşen firma durur
      const listed = await tx.isgListedFirm.findMany({ where: { firmId: official.id }, select: { expertId: true } });
      await tx.isgListedFirm.createMany({
        data: listed.map((row) => ({ expertId: row.expertId, firmId: firm.id })),
        skipDuplicates: true,
      });
      await tx.isgFirm.delete({ where: { id: official.id } });
      await tx.isgFirm.update({
        where: { id: firm.id },
        data: {
          customerId: official.customerId,
          name: official.name,
          matchKey: official.matchKey,
          shortName: official.shortName,
          district: firm.district ?? official.district,
          physicianName: firm.physicianName ?? official.physicianName,
          visitorId: firm.visitorId ?? official.visitorId,
          // Kokpit firması birine atanmışsa o atama geçerli kalır
          expertId: official.expertId ?? firm.expertId,
          isPrivate: false,
        },
      });
      // Bu firmanın diğer önerileri artık geçersiz
      await tx.isgFirmMatch.deleteMany({ where: { privateFirmId: firm.id } });
    });
    return { merged: true };
  }

  /**
   * Firmanın atamasını kaldırır; yalnız atama izni olan yapar. Atama listeden ve
   * ziyaretten ayrıdır: uzmanın firma listesi ve takvimi değişmez.
   */
  async releaseFirm(actor: IsgActor, id: number) {
    const firm = await prisma.isgFirm.findUnique({ where: { id }, select: { expertId: true } });
    if (!firm) throw notFound("Firma bulunamadı.");
    const { expertId } = firm;
    if (!expertId) return { upcomingVisits: 0 };
    if (!this.canAssign(actor)) {
      throw forbidden("Bu firma uzmana atanmış; atamayı yalnız atama yetkisi olan kişi kaldırabilir.");
    }
    const [, upcomingVisits] = await prisma.$transaction([
      prisma.isgFirm.update({ where: { id }, data: { expertId: null } }),
      prisma.isgCalendarEntry.count({
        where: { firmId: id, expertId, status: "PLANNED", date: { gte: toDateOnly(todayInIstanbul()) } },
      }),
    ]);
    return { upcomingVisits };
  }

  /**
   * Takvimin sağındaki arama: listedeki bütün firmalarda arar (uzmanın
   * kendi firmaları dışında). Atanmamış olanlar sürüklenip takvime konabilir.
   */
  async searchFirms(actor: IsgActor, query: string, excludeExpertId?: number) {
    const q = firmMatchKey(query);
    if (q.length < 2) return [];
    // Takvimi açık uzmanın verdiği adlarla da aranır
    const nameOwner = excludeExpertId ?? actor.id;
    const firms = await prisma.isgFirm.findMany({
      where: {
        status: "ACTIVE",
        AND: [
          {
            OR: [
              { matchKey: { contains: q } },
              { shortName: { contains: query.trim(), mode: "insensitive" } },
              {
                nicknames: {
                  some: { expertId: nameOwner, shortName: { contains: query.trim(), mode: "insensitive" } },
                },
              },
            ],
          },
          // Başka uzmanın kendi eklediği (özel) firma aramada çıkmaz
          ...(this.canViewAll(actor)
            ? []
            : [
                {
                  OR: [
                    { isPrivate: false },
                    { expertId: actor.id },
                    { createdById: actor.id },
                    { listedBy: { some: { expertId: actor.id } } },
                  ],
                },
              ]),
          ...(excludeExpertId ? [{ listedBy: { none: { expertId: excludeExpertId } } }] : []),
        ],
      },
      select: {
        id: true,
        name: true,
        shortName: true,
        district: true,
        expertId: true,
        customerId: true,
        expert: { select: personSelect },
        nicknames: { where: { expertId: nameOwner }, select: { shortName: true } },
      },
      take: 40,
    });
    // Atanmamışlar önce, sonra ada göre
    firms.sort((a, b) => (!a.expertId === !b.expertId ? byName(a, b) : a.expertId ? 1 : -1));
    return firms.slice(0, 20).map((firm) => ({
      id: firm.id,
      name: firm.name,
      displayName: displayFirmName(withNickname(firm)),
      district: firm.district,
      expertId: firm.expertId,
      expertName: firm.expert ? fullName(firm.expert) : null,
      /** Kokpit kaydına bağlı (haftalık aktarımla gelen) firma */
      official: firm.customerId !== null,
    }));
  }

  async updateFirm(
    actor: IsgActor,
    id: number,
    input: {
      name?: string;
      shortName?: string | null;
      customerId?: number | null;
      district?: string | null;
      physicianName?: string | null;
      monthlyVisits?: number;
      note?: string | null;
      status?: IsgFirmStatus;
      expertId?: number | null;
    },
  ) {
    const firm = await prisma.isgFirm.findUnique({ where: { id }, select: firmSelect });
    if (!firm) throw notFound("Firma bulunamadı.");
    this.assertFirmEditor(actor, firm);

    const data: Prisma.IsgFirmUncheckedUpdateInput = {};

    if (input.expertId !== undefined && input.expertId !== firm.expertId) {
      data.expertId = await this.resolveAssignee(actor, input.expertId);
    }

    if (input.name !== undefined) {
      const name = input.name.trim().replace(/\s+/g, " ");
      data.name = name;
      data.matchKey = firmMatchKey(name);
      const clash = await prisma.isgFirm.findFirst({
        where: { matchKey: data.matchKey as string, id: { not: id } },
        select: { name: true },
      });
      if (clash) throw invalid(`"${clash.name}" listede zaten var.`, "name", "ISG_FIRM_EXISTS");
    }

    if (input.customerId !== undefined) {
      if (input.customerId) {
        const customer = await prisma.customer.findUnique({
          where: { id: input.customerId },
          select: { id: true },
        });
        if (!customer) throw invalid("Seçilen firma bulunamadı.", "customerId");
        const linked = await prisma.isgFirm.findFirst({
          where: { customerId: input.customerId, id: { not: id } },
          select: { name: true },
        });
        if (linked) {
          throw invalid(`Bu Kokpit kaydı "${linked.name}" firmasına bağlı.`, "customerId", "ISG_FIRM_EXISTS");
        }
      }
      data.customerId = input.customerId;
    }
    if (input.shortName !== undefined) {
      // Ortak kısa adı yönetici belirler; uzman kendi takvimindekini değiştirir (setNickname)
      if (!this.canViewAll(actor)) throw forbidden("Ortak kısa adı yalnız İSG yöneticisi değiştirebilir.");
      data.shortName = cleanText(input.shortName);
    }
    if (input.district !== undefined) data.district = cleanText(input.district);
    if (input.physicianName !== undefined) data.physicianName = cleanText(input.physicianName);
    if (input.monthlyVisits !== undefined) data.monthlyVisits = input.monthlyVisits;
    if (input.note !== undefined) data.note = cleanText(input.note);
    if (input.status !== undefined && input.status !== firm.status) {
      data.status = input.status;
      data.endedAt = input.status === "ENDED" ? new Date() : null;
    }

    // Atama değişse de liste ve takvim değişmez: herkes kendi planını kendisi yapar
    return toFirmDto(await prisma.isgFirm.update({ where: { id }, data, select: firmSelect }));
  }

  /**
   * Firmaların işyeri hekimi. Atama izni olan her firmada, diğerleri yalnız
   * düzenleyebildiği firmada değiştirir. Takvimdeki eski ziyaretler değişmez.
   */
  async setPhysician(actor: IsgActor, input: { firmIds: number[]; physicianName?: string | null }) {
    const ids = [...new Set(input.firmIds)];
    if (!this.canAssign(actor)) {
      const firms = await prisma.isgFirm.findMany({ where: { id: { in: ids } }, select: ownerSelect });
      for (const firm of firms) this.assertFirmEditor(actor, firm);
    }
    const physicianName = cleanText(input.physicianName);
    const before = await prisma.isgFirm.findMany({
      where: { id: { in: ids } },
      select: { id: true, physicianName: true },
    });
    const { count } = await prisma.isgFirm.updateMany({ where: { id: { in: ids } }, data: { physicianName } });
    const changes: IsgFirmChange[] = before
      .filter((firm) => firm.physicianName !== physicianName)
      .map((firm) => ({ firmId: firm.id, field: "physician", from: firm.physicianName, to: physicianName }));
    return { updated: count, changes };
  }

  /**
   * Firmaya giden uzmanı seçer (atama izni). Firma o uzmanın listesine eklenir,
   * önceki giden uzmanın listesinden çıkar. Atama ve takvimdeki ziyaretler değişmez.
   */
  async setVisitor(actor: IsgActor, input: { firmIds: number[]; expertId: number | null }) {
    const visitorId = await this.resolveAssignee(actor, input.expertId);
    return prisma.$transaction(async (tx) => {
      const firms = await tx.isgFirm.findMany({
        where: { id: { in: [...new Set(input.firmIds)] } },
        select: { id: true, visitorId: true, listedBy: { select: { expertId: true } } },
      });
      const changed = firms.filter((firm) => firm.visitorId !== visitorId);
      // Geri almada iki uzmanın listesi de önceki haline dönsün
      const changes: IsgFirmChange[] = changed.map((firm) => ({
        firmId: firm.id,
        field: "visitor",
        from: firm.visitorId,
        to: visitorId,
        lists: [firm.visitorId, visitorId]
          .filter((id): id is number => id !== null)
          .map((id) => ({ expertId: id, listed: firm.listedBy.some((row) => row.expertId === id) })),
      }));
      const previous = changed.filter((firm) => firm.visitorId);
      if (previous.length) {
        await tx.isgListedFirm.deleteMany({
          where: { OR: previous.map((firm) => ({ firmId: firm.id, expertId: firm.visitorId! })) },
        });
      }
      await tx.isgFirm.updateMany({ where: { id: { in: firms.map((firm) => firm.id) } }, data: { visitorId } });
      if (visitorId) {
        await tx.isgListedFirm.createMany({
          data: firms.map((firm) => ({ expertId: visitorId, firmId: firm.id })),
          skipDuplicates: true,
        });
      }
      return { updated: firms.length, changes };
    });
  }

  /**
   * Seçilen firmaları bir uzmana atar ya da atamayı kaldırır; liste ve takvim
   * değişmez. "alsoVisitor": firmaya giden de bu uzman olur, listesine girer.
   */
  async assignFirms(actor: IsgActor, input: { firmIds: number[]; expertId: number | null; alsoVisitor?: boolean }) {
    const expertId = await this.resolveAssignee(actor, input.expertId);
    const where = { id: { in: [...new Set(input.firmIds)] } };
    const before = await prisma.isgFirm.findMany({ where, select: { id: true, expertId: true } });
    const { count } = await prisma.isgFirm.updateMany({ where, data: { expertId } });
    const changes: IsgFirmChange[] = before
      .filter((firm) => firm.expertId !== expertId)
      .map((firm) => ({ firmId: firm.id, field: "expert", from: firm.expertId, to: expertId }));
    if (input.alsoVisitor && expertId) {
      const visitor = await this.setVisitor(actor, { firmIds: input.firmIds, expertId });
      changes.push(...visitor.changes);
    }
    return { updated: count, changes };
  }

  /**
   * Atama, giden uzman ya da hekim değişikliğini geri alır. Firma o arada
   * yeniden değiştirildiyse (başka biri) dokunulmaz, "skipped" olarak döner.
   */
  async restoreFirms(actor: IsgActor, input: { changes: IsgFirmChange[] }) {
    const ids = [...new Set(input.changes.map((change) => change.firmId))];
    if (!this.canAssign(actor)) {
      if (input.changes.some((change) => change.field !== "physician")) {
        throw new AppError("Firma atama yetkiniz yok.", {
          statusCode: HTTP_STATUS.FORBIDDEN,
          code: "ISG_ASSIGN_FORBIDDEN",
        });
      }
      const firms = await prisma.isgFirm.findMany({ where: { id: { in: ids } }, select: ownerSelect });
      for (const firm of firms) this.assertFirmEditor(actor, firm);
    }

    return prisma.$transaction(
      async (tx) => {
        const restored = new Set<number>();
        for (const change of input.changes) {
          const person = (value: number | string | null) => (typeof value === "number" ? value : null);
          const text = (value: number | string | null) => (typeof value === "string" ? value : null);
          const { firmId, from, to } = change;
          const { count } =
            change.field === "expert"
              ? await tx.isgFirm.updateMany({
                  where: { id: firmId, expertId: person(to) },
                  data: { expertId: person(from) },
                })
              : change.field === "visitor"
                ? await tx.isgFirm.updateMany({
                    where: { id: firmId, visitorId: person(to) },
                    data: { visitorId: person(from) },
                  })
                : await tx.isgFirm.updateMany({
                    where: { id: firmId, physicianName: text(to) },
                    data: { physicianName: text(from) },
                  });
          if (!count) continue;
          restored.add(firmId);
          if (change.field !== "visitor") continue;
          for (const { expertId, listed } of change.lists ?? []) {
            if (expertId !== person(from) && expertId !== person(to)) continue;
            if (listed) await tx.isgListedFirm.createMany({ data: [{ expertId, firmId }], skipDuplicates: true });
            else await tx.isgListedFirm.deleteMany({ where: { expertId, firmId } });
          }
        }
        return { updated: restored.size, skipped: ids.length - restored.size };
      },
      { timeout: 60_000 },
    );
  }

  /** Ziyareti olmayan firma silinir; olan firma "Hizmet bitti" yapılmalı */
  async deleteFirm(actor: IsgActor, id: number) {
    const firm = await prisma.isgFirm.findUnique({
      where: { id },
      select: { ...ownerSelect, _count: { select: { entries: true } } },
    });
    if (!firm) throw notFound("Firma bulunamadı.");
    this.assertFirmEditor(actor, firm);

    if (firm._count.entries > 0) {
      throw invalid(
        "Bu firmanın takvimde ziyaretleri var, silinemez. Firmayı \"Hizmet bitti\" yapabilirsiniz.",
        undefined,
        "ISG_FIRM_HAS_ENTRIES",
      );
    }
    await prisma.isgFirm.delete({ where: { id } });
  }

  /* ---------- Kokpit'ten OSGB firmalarını aktarma ---------- */

  /**
   * Kokpit firma kayıtlarından (cari) OSGB birimi olanlar: birim adında
   * "OSGB" geçen, aktif, birleştirilmemiş ve İSG listesinde henüz olmayanlar.
   */
  private async osgbCandidates() {
    return prisma.$queryRaw<{ id: number; name: string; district: string | null; units: string[] }[]>`
      SELECT c."id", c."name", c."district", c."units"
      FROM "Customer" c
      WHERE c."isActive"
        AND c."mergedIntoId" IS NULL
        AND EXISTS (SELECT 1 FROM unnest(c."units") u WHERE u ILIKE '%osgb%')
        AND NOT EXISTS (SELECT 1 FROM "IsgFirm" f WHERE f."customerId" = c."id")
      ORDER BY c."name"
    `;
  }

  /**
   * Aktarım planı. Her OSGB carisi için: listede aynı adla (ya da kısa adla:
   * elle "EL PLUS" yazılmış, caride "EL PLUS ELEKTRİK SAN. A.Ş.") Kokpit
   * kaydına bağlı olmayan firma varsa yeni firma açılmaz, o firma bu
   * kayda bağlanır. Kısa ad eşleşmesi tek bir cariye denk geliyorsa yapılır.
   */
  private async osgbImportPlan() {
    const candidates = await this.osgbCandidates();
    const manual = await prisma.isgFirm.findMany({
      where: { customerId: null },
      select: { id: true, name: true, shortName: true, matchKey: true },
    });
    const allKeys = new Set(
      (await prisma.isgFirm.findMany({ select: { matchKey: true } })).map((firm) => firm.matchKey),
    );

    const keyed = candidates.map((c) => ({ ...c, matchKey: firmMatchKey(c.name) }));
    const links: {
      firmId: number;
      firmName: string;
      shortName: string | null;
      customerId: number;
      customerName: string;
    }[] = [];
    const usedCustomers = new Set<number>();
    const usedFirms = new Set<number>();

    for (const firm of manual) {
      const exact = keyed.find((c) => c.matchKey === firm.matchKey);
      const prefixed =
        firm.matchKey.length >= 5
          ? keyed.filter((c) => c.matchKey.startsWith(`${firm.matchKey} `))
          : [];
      const match = exact ?? (prefixed.length === 1 ? prefixed[0] : undefined);
      if (!match || usedCustomers.has(match.id)) continue;
      usedCustomers.add(match.id);
      usedFirms.add(firm.id);
      links.push({
        firmId: firm.id,
        firmName: firm.name,
        shortName: firm.shortName,
        customerId: match.id,
        customerName: match.name,
      });
    }

    const seen = new Set<string>();
    const creates = keyed.filter((c) => {
      if (usedCustomers.has(c.id) || allKeys.has(c.matchKey) || seen.has(c.matchKey)) return false;
      seen.add(c.matchKey);
      return true;
    });

    return { candidates, links, creates };
  }

  /** Aktarmadan önce: kaç firma gelecek, hangileri mevcut firmaya bağlanacak */
  async osgbImportPreview(actor: IsgActor) {
    if (!this.canViewAll(actor)) throw forbidden("Firma aktarma yetkiniz yok.");
    const { candidates, links, creates } = await this.osgbImportPlan();

    const unitCounts = new Map<string, number>();
    for (const c of candidates) {
      for (const unit of c.units) {
        if (/osgb/i.test(unit)) unitCounts.set(unit, (unitCounts.get(unit) ?? 0) + 1);
      }
    }

    return {
      newCount: creates.length,
      links: links.map((link) => ({ firmName: link.firmName, customerName: link.customerName })),
      alreadyInList: await prisma.isgFirm.count({ where: { customerId: { not: null } } }),
      units: [...unitCounts.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
      sample: creates.slice(0, 12).map((c) => c.name),
    };
  }

  /**
   * OSGB birimli firmaları listeye ekler (atanmamış olarak); elle eklenmiş
   * aynı firmalar Kokpit kaydına bağlanır. Tekrar çalıştırılabilir: yalnız
   * yeni gelenler eklenir.
   */
  async importOsgbFirms(actor: IsgActor) {
    if (!this.canViewAll(actor)) throw forbidden("Firma aktarma yetkiniz yok.");
    return this.runOsgbImport(actor.id);
  }

  /** İSG listesinde henüz olmayan OSGB carileri (cari yüklemesinden önceki hali saklamak için) */
  async pendingOsgbIds(): Promise<Set<number>> {
    return new Set((await this.osgbCandidates()).map((firm) => firm.id));
  }

  /**
   * Cari listesi yüklenince kendiliğinden çalışır: yalnız bu yüklemeyle gelen
   * OSGB firmaları "Atanmamış" eklenir. Önceden bekleyenlere dokunulmaz; bilerek
   * silinmiş firma her yüklemede geri gelmesin (onları düğme getirir). Atama
   * yapabilenlere bildirim gider.
   */
  async importNewOsgbFirms(userId: number, before: ReadonlySet<number>) {
    const result = await this.runOsgbImport(userId, before);
    if (result.created > 0) void this.notifyNewFirms(result.created);
    return result;
  }

  private async notifyNewFirms(count: number) {
    try {
      const users = await prisma.user.findMany({
        where: { isActive: true, OR: permissionHolderWhere(ASSIGN) },
        select: { id: true },
      });
      await Promise.all(
        users.map((user) =>
          sendPushToUser(user.id, {
            title: "Yeni OSGB firması geldi",
            body: `${count} yeni firma uzman atanmasını bekliyor.`,
            url: "/isg/firmalar?liste=atanmamis",
            tag: "isg-yeni-firma",
          }),
        ),
      );
    } catch (error) {
      console.error("[isg] yeni firma bildirimi gönderilemedi:", error);
    }
  }

  /** except: bu carilere dokunulmaz */
  private async runOsgbImport(userId: number, except?: ReadonlySet<number>) {
    const plan = await this.osgbImportPlan();
    const links = plan.links.filter((link) => !except?.has(link.customerId));
    const creates = plan.creates.filter((firm) => !except?.has(firm.id));
    if (except && !links.length && !creates.length) return { created: 0, linked: 0, suggested: 0 };
    const takenKeys = new Map(
      (await prisma.isgFirm.findMany({ select: { id: true, matchKey: true } })).map((firm) => [firm.matchKey, firm.id]),
    );

    await prisma.$transaction([
      ...links.map((link) => {
        // Uzmanın yazdığı ad Kokpit'teki resmi unvanla değişir; yazdığı ad kısa ad olur
        // (takvimde aynı görünsün). Kokpit kaydına bağlanan özel firma ortak listeye
        // geçer, uzmanı değişmez.
        const official = link.customerName.trim().replace(/\s+/g, " ");
        const key = firmMatchKey(official);
        const owner = takenKeys.get(key);
        const rename = official !== link.firmName && (owner === undefined || owner === link.firmId);
        if (rename) takenKeys.set(key, link.firmId);
        return prisma.isgFirm.update({
          where: { id: link.firmId },
          data: {
            customerId: link.customerId,
            isPrivate: false,
            ...(rename ? { name: official, matchKey: key, shortName: link.shortName ?? link.firmName } : {}),
          },
        });
      }),
      prisma.isgFirm.createMany({
        data: creates.map((c) => ({
          expertId: null,
          name: c.name.trim().replace(/\s+/g, " "),
          matchKey: c.matchKey,
          customerId: c.id,
          district: c.district,
          createdById: userId,
        })),
        skipDuplicates: true,
      }),
    ]);

    // Adı farklı yazılmış olabilecekler: firmayı ekleyen uzmana "Aynı firma mı?" diye sorulur
    const suggested = await this.suggestMatches();
    return { created: creates.length, linked: links.length, suggested };
  }

  /* ---------- Takvim ---------- */

  /**
   * Bir ayın takvimi: kayıtlar, gün notları ve sağdaki liste için firmalar.
   * Firmada bu ay planlanan ve gidilen ziyaret sayısı da döner.
   */
  async calendar(actor: IsgActor, month: string, expertIdInput?: number) {
    const expertId = await this.resolveExpert(actor, expertIdInput);
    const { start, end } = monthRange(month);

    const [entries, notes, firms, expert, plan, checkNotes, physicians] = await Promise.all([
      prisma.isgCalendarEntry.findMany({
        where: { expertId, date: { gte: start, lt: end } },
        select: entrySelect,
        orderBy: [{ date: "asc" }, { sortOrder: "asc" }, { id: "asc" }],
      }),
      prisma.isgDayNote.findMany({
        where: { expertId, date: { gte: start, lt: end } },
        select: { date: true, text: true, companion: true },
      }),
      prisma.isgFirm.findMany({
        where: {
          OR: [
            { listedBy: { some: { expertId } }, status: "ACTIVE" },
            // Bu ay takvimde olan ama artık listede olmayan firmalar (aktarılmış/bitmiş)
            { entries: { some: { expertId, date: { gte: start, lt: end } } } },
          ],
        },
        select: {
          ...firmSelect,
          expert: { select: personSelect },
          listedBy: { where: { expertId }, select: { firmId: true } },
          nicknames: { where: { expertId }, select: { shortName: true } },
        },
        orderBy: { name: "asc" },
      }),
      prisma.user.findUnique({ where: { id: expertId }, select: personSelect }),
      prisma.isgMonthPlan.findUnique({ where: { expertId_month: { expertId, month } } }),
      prisma.isgCheckNote.findMany({
        where: { expertId, month },
        select: { id: true, category: true, firmId: true, text: true, note: true },
        orderBy: { id: "asc" },
      }),
      this.physicianNames(),
    ]);

    // Yönetici başka uzmanın gönderilmiş planını açtı: menü rozeti düşsün
    if (plan && expertId !== actor.id && this.canViewAll(actor)) {
      await prisma.isgPlanSeen.upsert({
        where: { userId_planId: { userId: actor.id, planId: plan.id } },
        create: { userId: actor.id, planId: plan.id },
        update: { seenAt: new Date() },
      });
    }

    const counts = new Map<number, { planned: number; done: number }>();
    for (const entry of entries) {
      if (entry.kind !== "VISIT" || !entry.firmId) continue;
      const count = counts.get(entry.firmId) ?? { planned: 0, done: 0 };
      if (entry.status !== "MISSED") count.planned += 1;
      if (entry.status === "DONE") count.done += 1;
      counts.set(entry.firmId, count);
    }

    return {
      month,
      expert: expert ? { id: expert.id, name: fullName(expert) } : null,
      plan: plan
        ? {
            id: plan.id,
            submittedAt: plan.submittedAt.toISOString(),
            submitCount: plan.submitCount,
            note: plan.note,
            changedAfterSubmit: !!plan.lastChangeAt && plan.lastChangeAt > plan.submittedAt,
          }
        : null,

      entries: entries.map(toEntryDto),
      dayNotes: notes.map((note) => ({
        date: fromDateOnly(note.date),
        text: note.text,
        companion: note.companion,
      })),
      /** Kontrol tablolarına uzmanın elle yazdığı satırlar */
      checkNotes,
      /** Kokpit'teki hekimler: "Kiminle" ve hekim adı önerileri */
      physicians,
      firms: firms.sort(byName).map((firm) => ({
        ...toFirmDto(withNickname(firm)),
        /** Bu takvimin uzmanının verdiği kısa ad; yoksa ortak ad görünür */
        nickname: firm.nicknames[0]?.shortName ?? null,
        /** Uzman firmanın kâğıt üzerindeki sorumlusu; listeyi etkilemez */
        isOwn: firm.expertId === expertId,
        /** Uzmanın listesinde: gittiği firma */
        isListed: firm.listedBy.length > 0,
        /** Firmanın sorumlu uzmanı (başka uzmanın firmasıysa takvimde gösterilir) */
        expertName: firm.expert ? fullName(firm.expert) : null,
        plannedCount: counts.get(firm.id)?.planned ?? 0,
        doneCount: counts.get(firm.id)?.done ?? 0,
      })),
    };
  }

  async createEntry(
    actor: IsgActor,
    input: {
      expertId?: number;
      date: string;
      kind: IsgEntryKind;
      firmId?: number | null;
      withPhysician?: boolean;
      physicianName?: string | null;
      note?: string | null;
    },
  ) {
    if (!isValidDateString(input.date)) throw invalid("Tarih geçersiz.", "date");
    const expertId = await this.resolveExpert(actor, input.expertId);
    const date = toDateOnly(input.date);

    let firmId: number | null = null;
    let physicianName = cleanText(input.physicianName);

    if (input.kind === "VISIT") {
      if (!input.firmId) throw invalid("Ziyaret için firma seçin.", "firmId");
      const firm = await prisma.isgFirm.findUnique({
        where: { id: input.firmId },
        select: {
          id: true,
          expertId: true,
          status: true,
          physicianName: true,
          name: true,
          expert: { select: personSelect },
        },
      });
      if (!firm) throw notFound("Firma bulunamadı.");
      // Başka uzmanın firmasına gidilebilir (izin, vekâlet); firma ona ait kalır,
      // takvimde "başka uzmanın firması" olarak işaretlenir.
      if (firm.status === "ENDED") {
        throw invalid(`"${firm.name}" için hizmet bitti olarak işaretli.`, "firmId", "ISG_FIRM_ENDED");
      }
      firmId = firm.id;
      if (input.withPhysician && !physicianName) physicianName = firm.physicianName;
      // Ziyaret atama değildir: atanmamış firma takvime konunca kimseye atanmaz.
      // Atama "Listeme ekle" ile ya da yönetici tarafından yapılır.
    }

    const last = await prisma.isgCalendarEntry.aggregate({
      where: { expertId, date },
      _max: { sortOrder: true },
    });

    const entry = await prisma.isgCalendarEntry.create({
      data: {
        expertId,
        date,
        kind: input.kind,
        firmId,
        withPhysician: input.kind === "VISIT" ? !!input.withPhysician : false,
        physicianName: input.kind === "VISIT" && input.withPhysician ? physicianName : null,
        note: cleanText(input.note),
        sortOrder: (last._max.sortOrder ?? -1) + 1,
        createdById: actor.id,
      },
      select: entrySelect,
    });
    await IsgPlanService.touch(expertId, [date]);
    return toEntryDto(entry);
  }

  async updateEntry(
    actor: IsgActor,
    id: number,
    input: {
      date?: string;
      status?: IsgEntryStatus;
      withPhysician?: boolean;
      physicianName?: string | null;
      note?: string | null;
      sortOrder?: number;
    },
  ) {
    const entry = await prisma.isgCalendarEntry.findUnique({
      where: { id },
      select: { ...entrySelect, firm: { select: { physicianName: true } } },
    });
    if (!entry) throw notFound("Takvim kaydı bulunamadı.");
    this.assertOwner(actor, entry.expertId);

    const data: Prisma.IsgCalendarEntryUncheckedUpdateInput = {};

    if (input.date !== undefined) {
      if (!isValidDateString(input.date)) throw invalid("Tarih geçersiz.", "date");
      const date = toDateOnly(input.date);
      if (date.getTime() !== entry.date.getTime()) {
        data.date = date;
        // Taşınan kayıt yeni günün sonuna eklenir (sıra verilmediyse)
        if (input.sortOrder === undefined) {
          const last = await prisma.isgCalendarEntry.aggregate({
            where: { expertId: entry.expertId, date },
            _max: { sortOrder: true },
          });
          data.sortOrder = (last._max.sortOrder ?? -1) + 1;
        }
      }
    }
    if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;
    if (input.status !== undefined) data.status = input.status;
    if (input.note !== undefined) data.note = cleanText(input.note);

    if (entry.kind === "VISIT") {
      const withPhysician = input.withPhysician ?? entry.withPhysician;
      if (input.withPhysician !== undefined) data.withPhysician = withPhysician;
      if (!withPhysician) {
        data.physicianName = null;
      } else if (input.physicianName !== undefined) {
        data.physicianName = cleanText(input.physicianName);
      } else if (input.withPhysician && !entry.physicianName) {
        data.physicianName = entry.firm?.physicianName ?? null;
      }
    }

    const updated = await prisma.isgCalendarEntry.update({
      where: { id },
      data,
      select: entrySelect,
    });
    // Gidildi işareti ve not planı değiştirmez; yalnız gün ya da hekim değişince "sonra değişti" görünür
    if (
      updated.date.getTime() !== entry.date.getTime() ||
      updated.withPhysician !== entry.withPhysician ||
      updated.physicianName !== entry.physicianName
    ) {
      await IsgPlanService.touch(entry.expertId, [entry.date, updated.date]);
    }
    return toEntryDto(updated);
  }

  async deleteEntry(actor: IsgActor, id: number) {
    const entry = await prisma.isgCalendarEntry.findUnique({
      where: { id },
      select: { expertId: true, date: true },
    });
    if (!entry) throw notFound("Takvim kaydı bulunamadı.");
    this.assertOwner(actor, entry.expertId);
    await prisma.isgCalendarEntry.delete({ where: { id } });
    await IsgPlanService.touch(entry.expertId, [entry.date]);
  }

  /**
   * Günün başlığı: bölge ve kiminle (Bireysel / hekim adı). Yalnız gönderilen
   * alan değişir; ikisi de boşalırsa kayıt silinir.
   */
  async saveDayNote(
    actor: IsgActor,
    input: { expertId?: number; date: string; text?: string; companion?: string },
  ) {
    if (!isValidDateString(input.date)) throw invalid("Tarih geçersiz.", "date");
    const expertId = await this.resolveExpert(actor, input.expertId);
    const date = toDateOnly(input.date);
    await IsgPlanService.touch(expertId, [date]);

    const current = await prisma.isgDayNote.findUnique({
      where: { expertId_date: { expertId, date } },
      select: { text: true, companion: true },
    });
    const text = input.text !== undefined ? input.text.trim() : (current?.text ?? "");
    const companion =
      input.companion !== undefined ? input.companion.trim() || null : (current?.companion ?? null);

    if (!text && !companion) {
      await prisma.isgDayNote.deleteMany({ where: { expertId, date } });
      return { date: input.date, text: "", companion: null };
    }

    const note = await prisma.isgDayNote.upsert({
      where: { expertId_date: { expertId, date } },
      create: { expertId, date, text, companion },
      update: { text, companion },
      select: { date: true, text: true, companion: true },
    });
    return { date: fromDateOnly(note.date), text: note.text, companion: note.companion };
  }

  /**
   * Yönetici: bir uzmanın bir günündeki kayıtları başka bir uzmanın (ya da
   * başka bir günün) takvimine taşır; kaynak uzmanın takviminden kalkar.
   * Hedef günde aynı firma zaten varsa kaynaktaki kayıt silinir (çift olmasın).
   * Günün tamamı taşınırsa kiminle / bölge bilgisi de taşınır.
   */
  async moveDay(
    actor: IsgActor,
    input: {
      fromExpertId: number;
      fromDate: string;
      toExpertId: number;
      toDate: string;
      entryIds?: number[];
    },
  ) {
    // Uzman kendi takviminde gün değiştirir; başka uzmana yalnız yönetici verir
    const own = input.fromExpertId === actor.id && input.toExpertId === actor.id;
    if (!own && !this.canViewAll(actor)) {
      throw forbidden("Günü başka uzmana yalnız İSG yöneticisi taşıyabilir.");
    }
    if (!isValidDateString(input.fromDate) || !isValidDateString(input.toDate)) {
      throw invalid("Tarih geçersiz.", "toDate");
    }
    if (input.fromExpertId === input.toExpertId && input.fromDate === input.toDate) {
      throw invalid("Kaynak ve hedef aynı; başka bir uzman ya da gün seçin.", "toExpertId");
    }
    const [fromUser, toUser] = await Promise.all([
      prisma.user.findUnique({ where: { id: input.fromExpertId }, select: { id: true, firstName: true, lastName: true } }),
      prisma.user.findUnique({ where: { id: input.toExpertId }, select: { id: true, firstName: true, lastName: true } }),
    ]);
    if (!fromUser || !toUser) throw notFound("Uzman bulunamadı.");

    const fromDate = toDateOnly(input.fromDate);
    const toDate = toDateOnly(input.toDate);
    const [dayEntries, targetEntries] = await Promise.all([
      prisma.isgCalendarEntry.findMany({
        where: { expertId: fromUser.id, date: fromDate },
        select: { id: true, firmId: true, kind: true },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      }),
      prisma.isgCalendarEntry.findMany({
        where: { expertId: toUser.id, date: toDate },
        select: { firmId: true, kind: true, sortOrder: true },
      }),
    ]);
    const chosen = input.entryIds?.length
      ? dayEntries.filter((entry) => input.entryIds!.includes(entry.id))
      : dayEntries;
    if (!chosen.length) throw invalid("Taşınacak kayıt yok.", "entryIds");

    const targetFirms = new Set(targetEntries.map((entry) => entry.firmId).filter(Boolean));
    const targetKinds = new Set(targetEntries.filter((entry) => !entry.firmId).map((entry) => entry.kind));
    const duplicate = (entry: (typeof chosen)[number]) =>
      entry.firmId ? targetFirms.has(entry.firmId) : targetKinds.has(entry.kind);
    const toMove = chosen.filter((entry) => !duplicate(entry));
    const toDrop = chosen.filter(duplicate);
    let order = Math.max(-1, ...targetEntries.map((entry) => entry.sortOrder)) + 1;
    const wholeDay = chosen.length === dayEntries.length;

    await prisma.$transaction(async (tx) => {
      for (const entry of toMove) {
        await tx.isgCalendarEntry.update({
          where: { id: entry.id },
          data: { expertId: toUser.id, date: toDate, sortOrder: order++ },
        });
      }
      if (toDrop.length) {
        await tx.isgCalendarEntry.deleteMany({ where: { id: { in: toDrop.map((entry) => entry.id) } } });
      }
      if (wholeDay) {
        const note = await tx.isgDayNote.findUnique({
          where: { expertId_date: { expertId: fromUser.id, date: fromDate } },
        });
        if (note) {
          const existing = await tx.isgDayNote.findUnique({
            where: { expertId_date: { expertId: toUser.id, date: toDate } },
          });
          if (!existing) {
            await tx.isgDayNote.create({
              data: { expertId: toUser.id, date: toDate, text: note.text, companion: note.companion },
            });
          }
          await tx.isgDayNote.delete({ where: { expertId_date: { expertId: fromUser.id, date: fromDate } } });
        }
      }
    });
    await Promise.all([IsgPlanService.touch(fromUser.id, [fromDate]), IsgPlanService.touch(toUser.id, [toDate])]);

    // Uzmanlara haber ver (yöneticinin kendisi değilse)
    const dayLabel = (date: Date) =>
      date.toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });
    const count = chosen.length;
    const notify = async (userId: number, title: string, body: string, date: string) => {
      if (userId === actor.id) return;
      try {
        await sendPushToUser(userId, {
          title,
          body,
          url: `/isg/ziyaret-takvimi?ay=${date.slice(0, 7)}`,
          tag: `isg-tasima-${userId}-${date}`,
        });
      } catch (error) {
        console.error("[isg] taşıma bildirimi gönderilemedi:", error);
      }
    };
    if (fromUser.id === toUser.id) {
      await notify(
        toUser.id,
        "Ziyaret programınız değişti",
        `${dayLabel(fromDate)} günündeki ${count} kayıt ${dayLabel(toDate)} gününe alındı.`,
        input.toDate,
      );
      return { moved: toMove.length, merged: toDrop.length };
    }
    await Promise.all([
      notify(
        fromUser.id,
        "Ziyaret programınız değişti",
        `${dayLabel(fromDate)} günündeki ${count} kayıt ${fullName(toUser)} adlı uzmana aktarıldı.`,
        input.fromDate,
      ),
      notify(
        toUser.id,
        "Takviminize ziyaret eklendi",
        `${dayLabel(toDate)} gününe ${count} kayıt eklendi (${fullName(fromUser)} adlı uzmandan).`,
        input.toDate,
      ),
    ]);

    return { moved: toMove.length, merged: toDrop.length };
  }

  /** Kopyalanabilecek kayıtlar: izin günleri ve hizmeti bitmiş firmalar hariç */
  private copyableWhere(expertId: number): Prisma.IsgCalendarEntryWhereInput {
    return {
      expertId,
      kind: { not: "LEAVE" },
      OR: [
        { firmId: null },
        // Ziyaret atamadan ayrıdır: takvimde olan her aktif firma kopyalanır
        { firm: { status: "ACTIVE" } },
      ],
    };
  }

  /**
   * Bir ayın planını başka bir aya kopyalar; kaynak ay değişmez. Her kayıt aynı
   * haftanın aynı gününe gelir: 2. salı → hedef ayın 2. salısı. 5. hafta olmayan
   * günler ve hizmeti bitmiş firmalar atlanır. Bölge notları da kopyalanır. Hedef
   * ayda kayıt varsa onlar kalır, o günde zaten olanlar yeniden eklenmez.
   */
  async copyMonth(actor: IsgActor, input: { expertId?: number; month: string; from?: string }) {
    const expertId = await this.resolveExpert(actor, input.expertId);
    const target = monthRange(input.month);
    const from = input.from ?? shiftMonth(input.month, -1);
    if (from === input.month) throw invalid("Kopyalanan ay ile kopyalanacağı ay farklı olmalı.");
    const source = monthRange(from);

    const [current, entries, notes] = await Promise.all([
      prisma.isgCalendarEntry.findMany({
        where: { expertId, date: { gte: target.start, lt: target.end } },
        select: { date: true, kind: true, firmId: true, note: true, sortOrder: true },
      }),
      prisma.isgCalendarEntry.findMany({
        where: {
          ...this.copyableWhere(expertId),
          date: { gte: source.start, lt: source.end },
        },
        select: entrySelect,
        orderBy: [{ date: "asc" }, { sortOrder: "asc" }],
      }),
      prisma.isgDayNote.findMany({
        where: { expertId, date: { gte: source.start, lt: source.end } },
        select: { date: true, text: true, companion: true },
      }),
    ]);

    /** Kaynak gün → hedef ay içinde aynı sıradaki aynı haftagünü (yoksa null) */
    const mapDate = (date: Date): Date | null => {
      const nth = Math.floor((date.getUTCDate() - 1) / 7);
      const first = target.start.getUTCDay();
      const offset = (date.getUTCDay() - first + 7) % 7;
      const day = 1 + offset + nth * 7;
      const result = new Date(Date.UTC(target.start.getUTCFullYear(), target.start.getUTCMonth(), day));
      return result < target.end ? result : null;
    };

    // Aynı günde aynı firma / aynı gün işi iki kez olmasın
    const keyOf = (date: Date, entry: { kind: string; firmId: number | null; note: string | null }) =>
      `${fromDateOnly(date)}|${entry.kind}|${entry.firmId ?? (entry.kind === "OTHER" ? (entry.note ?? "") : "")}`;
    const taken = new Set(current.map((entry) => keyOf(entry.date, entry)));
    const lastOrder = new Map<string, number>();
    for (const entry of current) {
      const day = fromDateOnly(entry.date);
      lastOrder.set(day, Math.max(lastOrder.get(day) ?? -1, entry.sortOrder));
    }
    let noDay = 0;
    let existing = 0;

    const entryData = entries.flatMap((entry) => {
      const date = mapDate(entry.date);
      if (!date) {
        noDay += 1;
        return [];
      }
      const key = keyOf(date, entry);
      if (taken.has(key)) {
        existing += 1;
        return [];
      }
      taken.add(key);
      // Kopyalar günde olanların altına gelir
      const day = fromDateOnly(date);
      const sortOrder = (lastOrder.get(day) ?? -1) + 1;
      lastOrder.set(day, sortOrder);
      return [
        {
          expertId,
          date,
          kind: entry.kind,
          firmId: entry.firmId,
          withPhysician: entry.withPhysician,
          physicianName: entry.physicianName,
          note: entry.kind === "VISIT" ? null : entry.note,
          sortOrder,
          createdById: actor.id,
        },
      ];
    });

    const noteData = notes.flatMap((note) => {
      const date = mapDate(note.date);
      return date ? [{ expertId, date, text: note.text, companion: note.companion }] : [];
    });

    const [created, createdNotes] = await prisma.$transaction([
      prisma.isgCalendarEntry.createManyAndReturn({ data: entryData, select: { id: true } }),
      prisma.isgDayNote.createManyAndReturn({ data: noteData, skipDuplicates: true, select: { date: true } }),
    ]);

    await IsgPlanService.touch(expertId, [target.start]);
    return {
      copied: entryData.length,
      /** Hedef ayda karşılığı olmayan (5. hafta) günler */
      skipped: noDay,
      /** Hedef ayda o günde zaten olanlar */
      existing,
      /** Geri almak için; Excel yüklemenin geri alma ucuyla aynı biçimde */
      undo: {
        entryIds: created.map((entry) => entry.id),
        checkNoteIds: [],
        createdFirmIds: [],
        claimedFirmIds: [],
        listedFirmIds: [],
        noteDates: createdNotes.map((note) => fromDateOnly(note.date)),
        nicknames: [],
      },
    };
  }
}
