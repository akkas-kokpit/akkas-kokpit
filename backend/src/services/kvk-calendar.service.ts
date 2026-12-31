import type { z } from "zod";

import { prisma } from "../config/env.js";
import type { Permission } from "../constants/permissions.js";
import type { listKvkFirmsBody, saveKvkCellsBody } from "../schemas/kvk-calendar.schema.js";
import { convertOfficeBufferToPdf, PdfConverterMissingError } from "../utils/checkup-report/storage.js";
import { readProgram, writeProgram, type ProgramItem } from "../utils/kvk-calendar-excel.js";
import { permissionHolderWhere } from "../utils/effective-permissions.js";
import { normalizeSearch } from "../utils/customer-search.js";
import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { displayFirmName } from "../utils/isg-short-name.js";
import { fromDateOnly, toDateOnly, todayInIstanbul } from "../utils/istanbul-date.js";
import { sendPushToUser } from "./push.service.js";

export type KvkCalendarActor = { id: number; permissions: Permission[] };
const PAGE: Permission = "kvk-calendar:manage";
const VIEW_ALL: Permission = "kvk-calendar:view-all";
/** Bütün takvimleri görenler; Admin izinleri kayıtta tutulmayabilir, o yüzden ayrıca yazılır */
const MANAGER = { OR: [...permissionHolderWhere(VIEW_ALL), { roleAssignments: { some: { role: { isSystem: true } } } }] };

type CellInput = z.infer<typeof saveKvkCellsBody>["cells"][number];

const DAY = 86_400_000;

/** Firma olmayan gün işleri: ziyaret sayılmaz (ekranda KVK_DAY_WORKS) */
const DAY_WORKS = ["OFİS", "HOME OFİS", "EĞİTİM", "İZİN"];

const monthRange = (month: string) => {
  const [year, index] = month.split("-").map(Number);
  return { gte: new Date(Date.UTC(year!, index! - 1, 1)), lt: new Date(Date.UTC(year!, index!, 1)) };
};

const monthTitle = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" });

/** changed: gönderdikten sonra günlere yazılanlar değişti */
const toPlan = (plan: { submittedAt: Date; changedAt: Date | null } | null | undefined) =>
  plan ? { submittedAt: plan.submittedAt.toISOString(), changed: !!plan.changedAt && plan.changedAt > plan.submittedAt } : null;

const fullName = (user: { firstName: string; lastName: string }) => `${user.firstName} ${user.lastName}`.trim();

const isUnseen = (plan: { submittedAt: Date; seen: { seenAt: Date }[] }) => !plan.seen[0] || plan.seen[0].seenAt < plan.submittedAt;

const cellSelect = { date: true, row: true, text: true, status: true, note: true } as const;

const firmSelect = { id: true, name: true, district: true, kvkFirm: { select: { shortName: true } } } as const;

type FirmRow = { id: number; name: string; district: string | null; kvkFirm: { shortName: string | null } | null };

/** label: takvim hücresine yazılacak kısa ad */
const toFirm = ({ kvkFirm, ...firm }: FirmRow) => ({
  ...firm,
  label: displayFirmName({ name: firm.name, shortName: kvkFirm?.shortName }),
});

/** Ayın takvimde görünen günleri: ilk haftanın pazartesisinden son haftanın pazarına */
function visibleRange(month: string) {
  const [year, index] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year!, index! - 1, 1));
  const last = new Date(Date.UTC(year!, index!, 0));
  return {
    gte: new Date(first.getTime() - ((first.getUTCDay() + 6) % 7) * DAY),
    lte: new Date(last.getTime() + ((7 - last.getUTCDay()) % 7) * DAY),
  };
}

/** Uzmanın listesindeki firma: kendi verdiği ad varsa o görünür */
const listedFirm = (row: FirmRow, shortName: string | null) => {
  const firm = toFirm(row);
  return { ...firm, label: shortName ?? firm.label, shortName };
};

/**
 * KVK uzmanının kendi takvimi: bugün Excel'de tuttuğu haftalık program. Uzman
 * yalnız kendi takvimini kullanır; "kvk-calendar:view-all" izni olan ötekileri de
 * görür, düzenler ve kimin planını gönderdiğini izler. Hücreler düz yazıdır, firma kaydına
 * ya da KVK Yönetim'deki uzman bilgisine dokunmaz.
 */
export class KvkCalendarService {
  /** Kimin takvimi okunacak: başkasınınki ayrı izin ister */
  ownerOf(actor: KvkCalendarActor, uzman?: number): number {
    if (!uzman || uzman === actor.id) return actor.id;
    if (!actor.permissions.includes(VIEW_ALL)) {
      throw new AppError("Bu takvimi görme yetkiniz yok.", { statusCode: HTTP_STATUS.FORBIDDEN, code: "KVK_FORBIDDEN" });
    }
    return uzman;
  }

  /** Takvim sayfası: uzman kendi takvimini, yönetici seçtiği uzmanınkini açar */
  async open(actor: KvkCalendarActor, month: string, uzman?: number) {
    let userId = this.ownerOf(actor, uzman);
    const experts = actor.permissions.includes(VIEW_ALL) ? await this.experts(actor.id, month) : null;
    // Yöneticinin kendi takvimi yoktur: bu ayın yeni planı, yoksa listedeki ilk uzman açılır
    if (experts && userId === actor.id) {
      userId = (experts.find((expert) => expert.unseen) ?? experts[0])?.id ?? actor.id;
    }
    const [calendar, plan, viewers] = await Promise.all([
      this.month(userId, month),
      prisma.kvkMonthPlan.findUnique({ where: { userId_month: { userId, month } } }),
      // Uzman planının kime gideceğini görsün
      userId === actor.id ? this.viewers(userId) : [],
    ]);
    return {
      ...calendar,
      userId,
      me: actor.id,
      plan: toPlan(plan),
      viewers: viewers.map(fullName),
      newPlans: await this.unseenPlans(actor),
      experts,
    };
  }

  /** Yönetici planı açtı: menüdeki sayı düşer */
  async markSeen(actor: KvkCalendarActor, expertId: number, month: string) {
    this.ownerOf(actor, expertId);
    const plan = await prisma.kvkMonthPlan.findUnique({ where: { userId_month: { userId: expertId, month } } });
    if (!plan || expertId === actor.id) return;
    const seenAt = new Date();
    await prisma.kvkPlanSeen.upsert({
      where: { viewerId_expertId_month: { viewerId: actor.id, expertId, month } },
      create: { viewerId: actor.id, expertId, month, seenAt },
      update: { seenAt },
    });
  }

  /**
   * Planın gittiği kişiler: bildirim, menüdeki sayı ve "Gidecek kişiler" hep bu listeden.
   * Admin rolü bütün izinleri taşıdığı için tek başına sayılmaz; izin başka bir
   * rolden, ekipten ya da kişiye özel verilmiş olmalı. Kimse seçilmediyse plan
   * ortada kalmasın diye Admin'lere gider.
   */
  private async viewers(expertId?: number) {
    const users = await prisma.user.findMany({
      where: { isActive: true, ...(expertId ? { id: { not: expertId } } : {}), ...MANAGER },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        extraPermissions: { where: { permission: VIEW_ALL }, select: { permission: true } },
        roleAssignments: {
          select: { role: { select: { isSystem: true, permissions: { where: { permission: VIEW_ALL }, select: { permission: true } } } } },
        },
      },
      orderBy: { firstName: "asc" },
    });
    const chosen = users.filter(
      ({ extraPermissions, roleAssignments }) =>
        extraPermissions.length > 0 ||
        !roleAssignments.some(({ role }) => role.isSystem) ||
        roleAssignments.some(({ role }) => !role.isSystem && role.permissions.length > 0),
    );
    return chosen.length ? chosen : users;
  }

  /** Henüz açılmamış ya da açıldıktan sonra yeniden gönderilmiş planlar (geçen ay → gelecek ay) */
  async unseenPlans(actor: KvkCalendarActor) {
    if (!actor.permissions.includes(VIEW_ALL) || !(await this.viewers()).some(({ id }) => id === actor.id)) return [];
    const [year, index] = todayInIstanbul().split("-").map(Number);
    const months = [-1, 0, 1].map((delta) => new Date(Date.UTC(year!, index! - 1 + delta, 1)).toISOString().slice(0, 7));
    const plans = await prisma.kvkMonthPlan.findMany({
      where: { month: { in: months }, user: { NOT: MANAGER } },
      select: {
        month: true,
        submittedAt: true,
        user: { select: { id: true, firstName: true, lastName: true } },
        seen: { where: { viewerId: actor.id }, select: { seenAt: true } },
      },
      orderBy: { submittedAt: "desc" },
    });
    return plans.filter(isUnseen).map(({ month, user }) => ({ expertId: user.id, name: fullName(user), month }));
  }

  /** Uzman seçme listesi: takvim izni olanlar ve takvim tutmuş herkes, bu ayki plan durumuyla */
  private async experts(me: number, month: string) {
    const users = await prisma.user.findMany({
      where: {
        OR: [
          { isActive: true, OR: permissionHolderWhere(PAGE) },
          { kvkCalendarCells: { some: { date: monthRange(month) } } },
        ],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        isActive: true,
        _count: { select: { kvkListedFirms: true } },
        kvkMonthPlans: { where: { month }, include: { seen: { where: { viewerId: me }, select: { seenAt: true } } } },
      },
    });
    const managers = new Set(
      (
        await prisma.user.findMany({
          where: { id: { in: users.map((user) => user.id) }, ...MANAGER },
          select: { id: true },
        })
      ).map((user) => user.id),
    );
    return users
      .map((user) => ({
        id: user.id,
        name: fullName(user),
        isActive: user.isActive,
        /** "Firma listem"deki firma sayısı */
        firmCount: user._count.kvkListedFirms,
        plan: toPlan(user.kvkMonthPlans[0]),
        /** Yönetici bu gönderimi henüz açmadı */
        unseen: !!user.kvkMonthPlans[0] && isUnseen(user.kvkMonthPlans[0]),
      }))
      // Yöneticiler uzman değildir, listede görünmez
      .filter((user) => !managers.has(user.id))
      .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  }

  /** Uzman planını gönderir; değiştirip yeniden de gönderebilir */
  async submitPlan(userId: number, month: string) {
    const visits = await prisma.kvkCalendarCell.count({
      where: { userId, date: monthRange(month), text: { notIn: DAY_WORKS } },
    });
    if (!visits) {
      throw new AppError("Bu ayın takvimi boş. Önce firmaları günlere yazın.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "KVK_PLAN_EMPTY",
      });
    }
    const before = await prisma.kvkMonthPlan.findUnique({ where: { userId_month: { userId, month } } });
    const submittedAt = new Date();
    const plan = await prisma.kvkMonthPlan.upsert({
      where: { userId_month: { userId, month } },
      create: { userId, month, submittedAt },
      update: { submittedAt, changedAt: null },
    });
    void this.notifyManagers(userId, month, visits, !!before);
    return toPlan(plan);
  }

  private async notifyManagers(userId: number, month: string, visits: number, again: boolean) {
    try {
      const [expert, managers] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } }),
        this.viewers(userId),
      ]);
      if (!expert) return;
      await Promise.all(
        managers.map((manager) =>
          sendPushToUser(manager.id, {
            title: `KVK: ${monthTitle(month)} planı`,
            body: `${fullName(expert)} planını ${again ? "yeniden " : ""}gönderdi (${visits} ziyaret).`,
            url: `/kvk-takvim?ay=${month}&uzman=${userId}`,
            tag: `kvk-plan-${userId}-${month}`,
          }),
        ),
      );
    } catch (error) {
      console.error("[kvk] plan bildirimi gönderilemedi:", error);
    }
  }

  async month(userId: number, month: string) {
    const [cells, listed] = await Promise.all([
      prisma.kvkCalendarCell.findMany({
        where: { userId, date: visibleRange(month) },
        select: cellSelect,
        orderBy: [{ date: "asc" }, { row: "asc" }],
      }),
      prisma.kvkListedFirm.findMany({ where: { userId }, select: { shortName: true, customer: { select: firmSelect } } }),
    ]);
    return {
      month,
      today: todayInIstanbul(),
      cells: cells.map((cell) => ({ ...cell, expertId: userId, date: fromDateOnly(cell.date) })),
      firms: listed.map((row) => listedFirm(row.customer, row.shortName)).sort((a, b) => a.label.localeCompare(b.label, "tr", { numeric: true })),
    };
  }

  async addToList(userId: number, firms: z.infer<typeof listKvkFirmsBody>["firms"]) {
    const known = await prisma.customer.findMany({
      where: { id: { in: firms.map((firm) => firm.id) }, isActive: true, mergedIntoId: null },
      select: { id: true },
    });
    const ids = new Set(known.map((firm) => firm.id));
    const { count } = await prisma.kvkListedFirm.createMany({
      data: firms.filter((firm) => ids.has(firm.id)).map((firm) => ({ userId, customerId: firm.id, shortName: firm.shortName })),
      skipDuplicates: true,
    });
    return { added: count };
  }

  /** Ad yalnız bu uzmanın listesinde ve takviminde değişir; takvime yazılmış olanlar da yeni adı alır */
  async rename(userId: number, customerId: number, shortName: string | null) {
    const row = await prisma.kvkListedFirm.findUnique({
      where: { userId_customerId: { userId, customerId } },
      select: { shortName: true, customer: { select: firmSelect } },
    });
    if (!row) throw new AppError("Firma listenizde yok.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "KVK_NOT_FOUND" });
    const before = listedFirm(row.customer, row.shortName);
    const after = listedFirm(row.customer, shortName);
    await prisma.$transaction([
      prisma.kvkListedFirm.update({ where: { userId_customerId: { userId, customerId } }, data: { shortName } }),
      prisma.kvkCalendarCell.updateMany({ where: { userId, text: before.label }, data: { text: after.label } }),
    ]);
    return after;
  }

  /** Yalnız listeden çıkar; takvime yazılanlar kalır */
  async removeFromList(userId: number, customerId: number) {
    await prisma.kvkListedFirm.deleteMany({ where: { userId, customerId } });
  }

  /**
   * Cari kayıtlı bütün firmalarda arama: birim ayrımı yok, uzman gideceği
   * firmayı kendisi seçer. Adı aranan yazıyla başlayanlar önce gelir.
   */
  async searchFirms(query: string) {
    const q = normalizeSearch(query).slice(0, 100);
    if (q.replace(/ /g, "").length < 2) return [];
    const words = q.split(" ").slice(0, 6);
    const base = { isActive: true, mergedIntoId: null, source: "CARI" as const };
    const find = (where: object, take: number) =>
      prisma.customer.findMany({ where: { ...base, ...where }, select: firmSelect, orderBy: { name: "asc" }, take });
    const inside = { AND: words.map((word) => ({ searchText: { contains: word } })) };
    const [starts, wordStarts, rest] = await Promise.all([
      // searchText firma adıyla başlar
      find({ searchText: { startsWith: q } }, 20),
      find({ ...inside, searchText: { contains: ` ${words[0]}` } }, 100),
      find(inside, 100),
    ]);
    // searchText'te ilçe ve vergi no da var; burada yalnız adı uyanlar gösterilir
    const byName = (firm: { name: string }) => {
      const name = normalizeSearch(firm.name);
      return words.every((word) => name.includes(word));
    };
    const unique = new Map([...starts, ...wordStarts.filter(byName), ...rest.filter(byName)].map((firm) => [firm.id, firm]));
    return [...unique.values()].slice(0, 20).map(toFirm);
  }

  /** Yazma, silme, taşıma ve yapıştırma tek yerden geçer: hepsi birlikte yazılır ya da hiçbiri */
  async saveCells(actor: KvkCalendarActor, input: CellInput[]) {
    // Taşımada iki uzmanın takvimi birlikte yazılabilir
    const cells = input.map(({ expertId, ...cell }) => ({ ...cell, userId: this.ownerOf(actor, expertId) }));
    const current = await prisma.kvkCalendarCell.findMany({
      where: {
        userId: { in: [...new Set(cells.map((cell) => cell.userId))] },
        date: { in: [...new Set(cells.map((cell) => cell.date))].map(toDateOnly) },
      },
      select: { userId: true, date: true, row: true, text: true },
    });
    const textAt = new Map(current.map((cell) => [`${cell.userId}|${fromDateOnly(cell.date)}|${cell.row}`, cell.text]));
    const textOf = (cell: (typeof cells)[number]) => textAt.get(`${cell.userId}|${cell.date}|${cell.row}`) ?? "";
    // Yönetici ve uzman aynı anda yazabilir: görmediği kaydın üstüne yazılmaz
    if (cells.some((cell) => cell.was !== undefined && cell.was !== textOf(cell))) {
      throw new AppError("Takvim bu arada başka biri tarafından değiştirildi. Yenilendi, tekrar deneyin.", {
        statusCode: HTTP_STATUS.CONFLICT,
        code: "KVK_CALENDAR_CHANGED",
      });
    }
    // "Sonra değişti" yalnız uzmanın kendi değişikliğidir; gidildi işareti ve not sayılmaz
    const changedMonths = new Set(
      cells.filter((cell) => cell.userId === actor.id && textOf(cell) !== cell.text).map((cell) => cell.date.slice(0, 7)),
    );
    await prisma.$transaction([
      ...cells.map(({ userId, date, row, text, status, note }) => {
        const key = { userId, date: toDateOnly(date), row };
        if (!text) return prisma.kvkCalendarCell.deleteMany({ where: key });
        return prisma.kvkCalendarCell.upsert({ where: { userId_date_row: key }, create: { ...key, text, status, note }, update: { text, status, note } });
      }),
      prisma.kvkMonthPlan.updateMany({ where: { userId: actor.id, month: { in: [...changedMonths] } }, data: { changedAt: new Date() } }),
    ]);
  }

  /* ---------- Excel ---------- */

  /** Dosyayı okur, hiçbir şey yazmaz: ekran ne geleceğini gösterip onaylanınca kaydeder */
  async readExcel(userId: number, buffer: Buffer) {
    let items: ProgramItem[];
    try {
      items = await readProgram(buffer);
    } catch {
      throw excelError("Dosya okunamadı. Excel'de açıp .xlsx olarak yeniden kaydedin.");
    }
    // Takvim hafta içini gösterir
    const weekday = items.filter((item) => ![0, 6].includes(toDateOnly(item.date).getUTCDay()));
    if (!weekday.length) {
      throw excelError("Dosyada program bulunamadı. Tarihler yan yana, firmalar altlarında olmalı.");
    }
    const dates = [...new Set(weekday.map((item) => item.date))];
    const [cells, listed] = await Promise.all([
      prisma.kvkCalendarCell.findMany({ where: { userId, date: { in: dates.map(toDateOnly) } }, select: cellSelect }),
      prisma.kvkListedFirm.findMany({ where: { userId }, select: { shortName: true, customer: { select: firmSelect } } }),
    ]);
    return {
      items: weekday,
      weekend: items.length - weekday.length,
      cells: cells.map((cell) => ({ ...cell, expertId: userId, date: fromDateOnly(cell.date) })),
      names: await this.matchNames(
        weekday.map((item) => item.text),
        listed.map((row) => listedFirm(row.customer, row.shortName)),
      ),
    };
  }

  /**
   * Excel'deki her ad için Kokpit'teki firma. Önce uzmanın listesindeki adlara
   * bakılır. Tek firmaya uyan (firm) hazır gelir ("ADA CAM" → "ADA CAM SAN. LTD. ŞTİ.");
   * birden çoğuna uyan ya da yazımı benzeyenler (options) uzmana sorulur.
   */
  private async matchNames(texts: string[], listed: ReturnType<typeof listedFirm>[]) {
    const rows = await prisma.customer.findMany({
      where: { isActive: true, mergedIntoId: null, source: "CARI" },
      select: firmSelect,
      orderBy: { name: "asc" },
    });
    const firms = rows.map((row) => ({ row, name: normalizeSearch(row.name), label: normalizeSearch(toFirm(row).label) }));
    const unique = new Map(texts.map((text) => [normalizeSearch(text), text]));
    return [...unique].map(([key, text]) => {
      const own = listed.filter((firm) => normalizeSearch(firm.label) === key || normalizeSearch(firm.name) === key);
      if (own.length === 1) return { text, firm: own[0]!, options: [] };
      const exact = key ? firms.filter(({ name, label }) => name === key || label === key || name.startsWith(`${key} `)) : [];
      if (exact.length === 1 && key.length >= 4) return { text, firm: toFirm(exact[0]!.row), options: [] };
      const similar = exact.length ? exact : firms.filter(({ name }) => looksLike(key, name));
      // Benzerlerden biri zaten uzmanın listesindeyse odur: önceki yüklemede seçilen yeniden sorulmaz
      const known = listed.filter((firm) => similar.some(({ row }) => row.id === firm.id));
      if (known.length === 1) return { text, firm: known[0]!, options: [] };
      return { text, firm: null, options: similar.slice(0, MAX_OPTIONS).map(({ row }) => toFirm(row)) };
    });
  }

  async excel(userId: number, month: string) {
    const [{ cells, firms }, user] = await Promise.all([
      this.month(userId, month),
      prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } }),
    ]);
    const title = monthTitle(month);
    return {
      buffer: await writeProgram(month, title, cells, firms.map((firm) => firm.label)),
      fileName: `KVK Takvim - ${user ? `${user.firstName} ${user.lastName}` : ""} - ${title}.xlsx`,
    };
  }

  async pdf(userId: number, month: string) {
    const { buffer, fileName } = await this.excel(userId, month);
    try {
      const pdf = await convertOfficeBufferToPdf(buffer, "program.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      return { buffer: pdf, fileName: fileName.replace(/\.xlsx$/, ".pdf") };
    } catch (error) {
      console.error("[kvk-pdf] PDF'e çevirme başarısız:", error);
      throw new AppError(
        error instanceof PdfConverterMissingError
          ? "PDF servisi (Gotenberg) çalışmıyor. Yerelde \"docker compose up -d\" ile başlatın; sunucudaysa sistem yöneticisine bildirin."
          : "Takvim PDF'e çevrilemedi. Excel olarak indirip deneyin.",
        { statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR, code: "KVK_PDF_FAILED" },
      );
    }
  }
}

const excelError = (message: string) => new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code: "KVK_EXCEL_INVALID" });

/** Excel'deki bir ad için sorulan en çok firma; aranan burada yoksa ekranda aranır */
const MAX_OPTIONS = 6;

/** "KAYIKCI MAK" ~ "KAYIKCI MAKİNA SAN."; ilk kelimede tek harf hatası da kabul edilir ("BİLİMLANT" ~ "BİLİMPLANT") */
function looksLike(key: string, name: string): boolean {
  const [first = "", ...rest] = key.split(" ");
  const [start = "", ...others] = name.split(" ");
  if (first.length < 3 || !(start === first || (first.length >= 5 && oneLetterApart(first, start)))) return false;
  return rest.every((word) => others.some((other) => other.startsWith(word)));
}

function oneLetterApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return Math.max(a.length, b.length) - start - end <= 1;
}
