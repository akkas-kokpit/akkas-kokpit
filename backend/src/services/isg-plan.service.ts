import ExcelJS from "exceljs";

import { prisma } from "../config/env.js";
import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import { permissionHolderWhere } from "../utils/effective-permissions.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { PdfConverterMissingError, convertOfficeBufferToPdf } from "../utils/checkup-report/storage.js";
import { displayFirmName } from "../utils/isg-short-name.js";
import { fromDateOnly, todayInIstanbul } from "../utils/istanbul-date.js";
import { sendPushToUser } from "./push.service.js";
import { withNickname, type IsgActor, type IsgService } from "./isg.service.js";

/**
 * İSG: uzmanın aylık planını yöneticiye göndermesi.
 *
 * Bugün uzmanlar programı Excel'de hazırlayıp yöneticiye e-postayla atıyor.
 * Kokpit'te uzman "Yöneticiye gönder" der; "isg:view-all" izni olan
 * yöneticiler telefona bildirim alır, menüde rozet görür ve Plan Takibi
 * sayfasında bütün uzmanların durumunu tek tabloda izler.
 *
 * Şimdilik onay yok: yönetici yalnızca görür. Plan gönderildikten sonra da
 * düzenlenebilir; o zaman yönetici "gönderildikten sonra değişti" görür.
 */

const VIEW_ALL: Permission = "isg:view-all";
const CALENDAR_PAGE: Permission = "isg-calendar:manage";
const FIRMS_PAGE: Permission = "isg-firms:manage";

const MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

const KIND_LABEL: Record<string, string> = {
  OFFICE: "OFİS",
  HOME_OFFICE: "HOME OFİS",
  TRAINING: "EĞİTİM",
  LEAVE: "İZİN",
  OTHER: "DİĞER",
};

const NAVY = "FF0B3B4C";

type CheckCategory =
  | "MUKERRER"
  | "OP_OLAN_BURADA_OLMAYAN"
  | "OP_BULUNAMAYAN"
  | "OP_FARKLI_UZMANDA"
  | "GIDEN_VE_ATALI"
  | "IPTAL";

/** Kontrol tabloları: Kokpit'teki takvimle aynı sıra ve renkler (fill: takvimdeki hücre, head: tablo başlığı) */
const CHECK_TABLES: {
  category: CheckCategory;
  title: string;
  short: string;
  fill: string;
  head: string;
  headText?: string;
}[] = [
  { category: "MUKERRER", title: "MÜKERRER YAZILANLAR", short: "Mükerrer", fill: "FFFFEE4A", head: "FFFFEE4A", headText: "FF0F172A" },
  { category: "OP_OLAN_BURADA_OLMAYAN", title: "OP. OLAN BURADA OLMAYAN FİRMALAR", short: "Burada olmayan", fill: "FF94A3B8", head: "FF94A3B8", headText: "FF0F172A" },
  { category: "OP_BULUNAMAYAN", title: "OP. BULUNAMAYAN FİRMALAR", short: "Op. bulunamayan", fill: "FFFB923C", head: "FFFB923C", headText: "FF0F172A" },
  { category: "OP_FARKLI_UZMANDA", title: "OP. FARKLI UZMANDA OLAN FİRMALAR", short: "Farklı uzmanda", fill: "FF38BDF8", head: "FF38BDF8", headText: "FF0F172A" },
  { category: "GIDEN_VE_ATALI", title: "GİDEN VE ATALI UZMAN", short: "Giden ve atalı", fill: "FFA78BFA", head: "FFA78BFA", headText: "FF0F172A" },
  { category: "IPTAL", title: "İPTAL FİRMALAR", short: "İptal", fill: "FFF87171", head: "FFF87171", headText: "FF0F172A" },
];

export function monthLabel(month: string): string {
  const [year, index] = month.split("-").map(Number);
  return `${MONTHS[index - 1]} ${year}`;
}

/** Tarihin ait olduğu ay: "2026-12" */
export function monthOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

function monthRange(month: string) {
  const [year, index] = month.split("-").map(Number);
  return {
    start: new Date(Date.UTC(year, index - 1, 1)),
    end: new Date(Date.UTC(year, index, 1)),
  };
}

function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1 + delta, 1)).toISOString().slice(0, 7);
}

const fullName = (person: { firstName: string; lastName: string }) =>
  `${person.firstName} ${person.lastName}`.trim();

function forbidden() {
  return new AppError("Bu sayfayı görme yetkiniz yok.", {
    statusCode: HTTP_STATUS.FORBIDDEN,
    code: "ISG_FORBIDDEN",
  });
}

export type IsgPlanInfo = {
  id: number;
  submittedAt: string;
  submitCount: number;
  note: string | null;
  /** Gönderildikten sonra takvimde değişiklik yapıldı */
  changedAfterSubmit: boolean;
};

function toPlanInfo(plan: {
  id: number;
  submittedAt: Date;
  submitCount: number;
  note: string | null;
  lastChangeAt: Date | null;
}): IsgPlanInfo {
  return {
    id: plan.id,
    submittedAt: plan.submittedAt.toISOString(),
    submitCount: plan.submitCount,
    note: plan.note,
    changedAfterSubmit: !!plan.lastChangeAt && plan.lastChangeAt > plan.submittedAt,
  };
}

export class IsgPlanService {
  constructor(private readonly isg: IsgService) {}

  /** Takvimde bir değişiklik olunca gönderilmiş planın "son değişiklik" anı güncellenir */
  static async touch(expertId: number, dates: Date[]) {
    const months = [...new Set(dates.map(monthOf))];
    if (!months.length) return;
    await prisma.isgMonthPlan.updateMany({
      where: { expertId, month: { in: months } },
      data: { lastChangeAt: new Date() },
    });
  }

  async planFor(expertId: number, month: string): Promise<IsgPlanInfo | null> {
    const plan = await prisma.isgMonthPlan.findUnique({
      where: { expertId_month: { expertId, month } },
    });
    return plan ? toPlanInfo(plan) : null;
  }

  /** Yönetici planı açınca "gördü" sayılır (menü rozeti düşer) */
  async markSeen(actor: IsgActor, planId: number) {
    if (!this.isg.canViewAll(actor)) return;
    await prisma.isgPlanSeen.upsert({
      where: { userId_planId: { userId: actor.id, planId } },
      create: { userId: actor.id, planId },
      update: { seenAt: new Date() },
    });
  }

  /** Uzman planı yöneticiye gönderir (tekrar gönderebilir) */
  async submit(actor: IsgActor, input: { expertId?: number; month: string; note?: string | null }) {
    const expertId = await this.isg.resolveExpert(actor, input.expertId);
    const { start, end } = monthRange(input.month);
    const note = input.note?.trim() || null;

    const visitCount = await prisma.isgCalendarEntry.count({
      where: { expertId, kind: "VISIT", date: { gte: start, lt: end } },
    });
    if (visitCount === 0) {
      throw new AppError("Bu ayın takviminde ziyaret yok. Önce firmaları günlere yerleştirin.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "ISG_PLAN_EMPTY",
      });
    }

    const now = new Date();
    const plan = await prisma.$transaction(async (tx) => {
      const saved = await tx.isgMonthPlan.upsert({
        where: { expertId_month: { expertId, month: input.month } },
        create: { expertId, month: input.month, submittedAt: now, note },
        update: { submittedAt: now, submitCount: { increment: 1 }, note },
      });
      // Tekrar gönderilen plan yöneticilere yeniden "yeni" görünsün
      await tx.isgPlanSeen.deleteMany({ where: { planId: saved.id } });
      return saved;
    });

    void this.notifyManagers(expertId, actor.id, input.month, visitCount, plan.submitCount > 1);
    return toPlanInfo(plan);
  }

  private async notifyManagers(
    expertId: number,
    actorId: number,
    month: string,
    visitCount: number,
    resubmitted: boolean,
  ) {
    try {
      const [expert, managers] = await Promise.all([
        prisma.user.findUnique({ where: { id: expertId }, select: { firstName: true, lastName: true } }),
        prisma.user.findMany({
          where: { isActive: true, id: { not: actorId }, OR: permissionHolderWhere(VIEW_ALL) },
          select: { id: true },
        }),
      ]);
      if (!expert) return;
      const name = fullName(expert);
      await Promise.all(
        managers.map((manager) =>
          sendPushToUser(manager.id, {
            title: resubmitted ? "Ziyaret planı güncellendi" : "Ziyaret planı gönderildi",
            body: `${name}, ${monthLabel(month)} ziyaret planını ${resubmitted ? "yeniden " : ""}gönderdi (${visitCount} ziyaret).`,
            url: `/isg/ziyaret-takvimi?ay=${month}&uzman=${expertId}`,
            tag: `isg-plan-${expertId}-${month}`,
          }),
        ),
      );
    } catch (error) {
      console.error("[isg] plan bildirimi gönderilemedi:", error);
    }
  }

  /** Menü rozeti: yöneticinin henüz açmadığı gönderilmiş planlar (geçen ay → gelecek ay) */
  async unseenCount(actor: IsgActor): Promise<number> {
    if (!this.isg.canViewAll(actor)) return 0;
    const current = todayInIstanbul().slice(0, 7);
    const months = [shiftMonth(current, -1), current, shiftMonth(current, 1)];

    const plans = await prisma.isgMonthPlan.findMany({
      where: { month: { in: months }, expertId: { not: actor.id } },
      select: { submittedAt: true, seen: { where: { userId: actor.id }, select: { seenAt: true } } },
    });
    return plans.filter((plan) => !plan.seen[0] || plan.seen[0].seenAt < plan.submittedAt).length;
  }

  /**
   * Plan Takibi: bir ayda her uzmanın durumu. Uzman listesi unvanı iş güvenliği
   * uzmanı olanlar, İSG izni olan aktif kişiler ve firması olan herkestir.
   */
  async overview(actor: IsgActor, month: string) {
    if (!this.isg.canViewAll(actor)) throw forbidden();
    const { start, end } = monthRange(month);
    const titled = new Set(await this.isg.titledExpertIds());

    const users = await prisma.user.findMany({
      where: {
        OR: [
          { id: { in: [...titled] } },
          { isActive: true, OR: [...permissionHolderWhere(CALENDAR_PAGE), ...permissionHolderWhere(FIRMS_PAGE)] },
          { isgFirms: { some: { status: "ACTIVE" } } },
          { isgEntries: { some: { date: { gte: start, lt: end } } } },
        ],
      },
      select: { id: true, firstName: true, lastName: true, isActive: true },
    });
    const ids = users.map((user) => user.id);
    // Sadece yönetici olan (firması, ziyareti, planı olmayan) kişi tabloda görünmesin
    const managerIds = new Set(
      (
        await prisma.user.findMany({
          where: { id: { in: ids }, OR: permissionHolderWhere(VIEW_ALL) },
          select: { id: true },
        })
      ).map((user) => user.id),
    );

    const [firms, entries, plans] = await Promise.all([
      // Uzmanın gittiği firmalar: listesindekiler (atama sayılmaz)
      prisma.isgListedFirm.findMany({
        where: { expertId: { in: ids }, firm: { status: "ACTIVE" } },
        select: { expertId: true, firm: { select: { id: true, monthlyVisits: true } } },
      }),
      prisma.isgCalendarEntry.findMany({
        where: { expertId: { in: ids }, kind: "VISIT", date: { gte: start, lt: end } },
        select: { expertId: true, firmId: true, status: true },
      }),
      prisma.isgMonthPlan.findMany({
        where: { expertId: { in: ids }, month },
        include: { seen: { where: { userId: actor.id }, select: { seenAt: true } } },
      }),
    ]);

    const planByExpert = new Map(plans.map((plan) => [plan.expertId, plan]));

    const rows = users.map((user) => {
      const own = firms.filter((row) => row.expertId === user.id).map((row) => row.firm);
      const visits = entries.filter((entry) => entry.expertId === user.id);
      const plannedByFirm = new Map<number, number>();
      for (const visit of visits) {
        if (visit.status === "MISSED" || !visit.firmId) continue;
        plannedByFirm.set(visit.firmId, (plannedByFirm.get(visit.firmId) ?? 0) + 1);
      }
      const plan = planByExpert.get(user.id);
      const seen = plan?.seen[0];

      return {
        expert: { id: user.id, name: fullName(user), isActive: user.isActive },
        activeFirms: own.length,
        requiredVisits: own.reduce((sum, firm) => sum + firm.monthlyVisits, 0),
        plannedVisits: visits.filter((visit) => visit.status !== "MISSED").length,
        doneVisits: visits.filter((visit) => visit.status === "DONE").length,
        missedVisits: visits.filter((visit) => visit.status === "MISSED").length,
        missingFirms: own.filter((firm) => (plannedByFirm.get(firm.id) ?? 0) < firm.monthlyVisits).length,
        plan: plan ? toPlanInfo(plan) : null,
        /** Yönetici bu gönderimi henüz açmadı */
        unseen: !!plan && (!seen || seen.seenAt < plan.submittedAt),
      };
    });

    const visible = rows.filter(
      (row) => titled.has(row.expert.id) || !managerIds.has(row.expert.id) || row.activeFirms > 0 || row.plannedVisits > 0 || row.plan,
    );

    // Gönderilmemişler üstte, sonra ada göre
    visible.sort((a, b) =>
      !!a.plan === !!b.plan ? a.expert.name.localeCompare(b.expert.name, "tr") : a.plan ? 1 : -1,
    );

    return { month, rows: visible };
  }

  /**
   * Plan Takibi → Firmalar: atanmış ya da bir uzmanın listesinde olan her firma
   * (ve bu ay ziyaret yazılmış olanlar) tek satırda, bu ayki ziyaret tarihleriyle.
   */
  async firmsOverview(actor: IsgActor, month: string) {
    if (!this.isg.canViewAll(actor)) throw forbidden();
    const { start, end } = monthRange(month);

    const visitedIds = (
      await prisma.isgCalendarEntry.findMany({
        where: { kind: "VISIT", date: { gte: start, lt: end }, firmId: { not: null } },
        select: { firmId: true },
        distinct: ["firmId"],
      })
    ).map((row) => row.firmId!);

    const firms = await prisma.isgFirm.findMany({
      where: { OR: [{ expertId: { not: null } }, { listedBy: { some: {} } }, { id: { in: visitedIds } }] },
      select: {
        id: true,
        name: true,
        shortName: true,
        district: true,
        monthlyVisits: true,
        status: true,
        customerId: true,
        expertId: true,
        expert: { select: { firstName: true, lastName: true } },
      },
    });
    const ids = firms.map((firm) => firm.id);
    const entries = await prisma.isgCalendarEntry.findMany({
        where: { firmId: { in: ids }, kind: "VISIT", date: { gte: start, lt: end } },
        select: {
          firmId: true,
          date: true,
          status: true,
          withPhysician: true,
          expertId: true,
          expert: { select: { firstName: true, lastName: true } },
        },
        orderBy: { date: "asc" },
      });

    const rows = firms.map((firm) => {
      const thisMonth = entries.filter((entry) => entry.firmId === firm.id);
      const live = thisMonth.filter((entry) => entry.status !== "MISSED");
      return {
        id: firm.id,
        name: firm.name,
        displayName: displayFirmName(firm),
        district: firm.district,
        monthlyVisits: firm.monthlyVisits,
        ended: firm.status === "ENDED",
        unregistered: !firm.customerId,
        expert: firm.expertId && firm.expert ? { id: firm.expertId, name: fullName(firm.expert) } : null,
        visits: thisMonth.map((entry) => ({
          date: fromDateOnly(entry.date),
          status: entry.status,
          withPhysician: entry.withPhysician,
          /** Firmanın uzmanından başka biri gittiyse adı */
          by: entry.expertId !== firm.expertId ? fullName(entry.expert) : null,
        })),
        planned: live.length,
      };
    });
    rows.sort((a, b) => a.displayName.localeCompare(b.displayName, "tr", { numeric: true }));
    return { month, rows };
  }

  /**
   * Aylık programın Excel'i: Kokpit'teki takvimin aynısı. Ayın günleri 1'den
   * başlayıp sırayla (Pazar hariç) altışar yan yana; her günün altında tarih,
   * kiminle, bölge ve her firma ayrı satırda, kontrol rengiyle. Altta kontrol
   * tabloları (firma | açıklama). Takvimin sağında firma listesi (plan sayısıyla).
   */
  async excel(actor: IsgActor, month: string, expertIdInput?: number) {
    const expertId = await this.isg.resolveExpert(actor, expertIdInput);
    const { start, end } = monthRange(month);

    // Çıktıda firma adları uzmanın takvimindeki gibi: kendi kısa adı varsa o
    const nickname = { where: { expertId }, select: { shortName: true } };
    const [expert, entries, notes, firms, checkNotes] = await Promise.all([
      prisma.user.findUnique({ where: { id: expertId }, select: { firstName: true, lastName: true } }),
      prisma.isgCalendarEntry.findMany({
        where: { expertId, date: { gte: start, lt: end } },
        include: { firm: { select: { id: true, name: true, shortName: true, nicknames: nickname } } },
        orderBy: [{ date: "asc" }, { sortOrder: "asc" }, { id: "asc" }],
      }),
      prisma.isgDayNote.findMany({ where: { expertId, date: { gte: start, lt: end } } }),
      prisma.isgFirm.findMany({
        where: { listedBy: { some: { expertId } }, status: "ACTIVE" },
        include: { nicknames: nickname },
        orderBy: { name: "asc" },
      }),
      prisma.isgCheckNote.findMany({
        where: { expertId, month },
        orderBy: { id: "asc" },
        select: { category: true, firmId: true, text: true, note: true },
      }),
    ]);
    const name = expert ? fullName(expert) : "Uzman";

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Akkaş Kokpit";
    workbook.created = new Date();

    /* ---------- 1. sayfa: takvim ---------- */
    const sheet = workbook.addWorksheet(monthLabel(month), {
      pageSetup: {
        orientation: "landscape",
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
      },
      views: [{ showGridLines: false }],
    });
    const COLS = 6;
    // A–F takvim, G boşluk, H–I firma listesi (Kokpit'teki gibi takvimin sağında)
    sheet.columns = [...Array.from({ length: COLS }, () => ({ width: 30 })), { width: 2 }, { width: 36 }, { width: 8 }];

    const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
    /**
     * Firma birden çok tablodaysa hücre tek renk alır: en önemlisi. Mükerrer en
     * sondadır, çünkü tekrar sayısı adın yanında ayrıca yazar ("2 kez").
     */
    const RANK: CheckCategory[] = ["IPTAL", "OP_FARKLI_UZMANDA", "GIDEN_VE_ATALI", "OP_BULUNAMAYAN", "OP_OLAN_BURADA_OLMAYAN", "MUKERRER"];
    const checkColor = (categories: CheckCategory[]) => {
      const first = RANK.find((category) => categories.includes(category));
      return first ? CHECK_TABLES.find((table) => table.category === first)!.fill : null;
    };
    const line = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
    const box = { top: line, left: line, bottom: line, right: line };
    const center = { horizontal: "center" as const, vertical: "middle" as const, shrinkToFit: true };

    // Başlık
    sheet.mergeCells(1, 1, 1, COLS + 3);
    const title = sheet.getCell(1, 1);
    title.value = `${name.toLocaleUpperCase("tr-TR")} – OSGB FİRMALARI AYLIK ZİYARET PROGRAMI – ${monthLabel(month).toLocaleUpperCase("tr-TR")}`;
    title.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
    title.fill = solid(NAVY);
    title.alignment = { horizontal: "center", vertical: "middle" };
    sheet.getRow(1).height = 26;

    // Kontrol renkleri: Kokpit'teki takvimle aynı mantık
    const firmLabel = (firm: { name: string; shortName: string | null; nicknames: { shortName: string }[] }) =>
      displayFirmName(withNickname(firm));
    const key = (text: string) => text.trim().toLocaleLowerCase("tr-TR");
    const visits = entries.filter((entry) => entry.kind === "VISIT" && entry.firmId && entry.status !== "MISSED");
    const perFirm = new Map<number, string[]>();
    for (const entry of visits) {
      perFirm.set(entry.firmId!, [...(perFirm.get(entry.firmId!) ?? []), fromDateOnly(entry.date)]);
    }
    const monthFirms = new Map(
      entries.filter((entry) => entry.firm).map((entry) => [entry.firm!.id, entry.firm!]),
    );
    const manualByFirm = new Map<number, CheckCategory[]>();
    for (const row of checkNotes) {
      const firmId =
        row.firmId ??
        [...monthFirms.values()].find(
          (firm) => key(firmLabel(firm)) === key(row.text) || key(firm.name) === key(row.text),
        )?.id;
      if (firmId) manualByFirm.set(firmId, [...(manualByFirm.get(firmId) ?? []), row.category]);
    }
    const firmCategories = (firmId: number): CheckCategory[] => [
      ...((perFirm.get(firmId)?.length ?? 0) > 1 ? (["MUKERRER"] as const) : []),
      ...(manualByFirm.get(firmId) ?? []),
    ];

    const noteByDate = new Map(notes.map((note) => [fromDateOnly(note.date), note]));
    const byDate = new Map<string, typeof entries>();
    for (const entry of entries) {
      const day = fromDateOnly(entry.date);
      byDate.set(day, [...(byDate.get(day) ?? []), entry]);
    }

    // Haftalar: pazartesiden cumartesiye, her sütun aynı haftagünü (ekrandaki gibi)
    const blocks: Date[][] = [];
    const monday = new Date(start);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    for (; monday < end; monday.setUTCDate(monday.getUTCDate() + 7)) {
      const week = Array.from({ length: COLS }, (_, index) => {
        const date = new Date(monday);
        date.setUTCDate(monday.getUTCDate() + index);
        return date;
      });
      // Ayın 1'i Pazar ise ilk hafta tamamen geçen aydadır
      if (week.some((date) => date >= start && date < end)) blocks.push(week);
    }

    let row = 3;
    for (const block of blocks) {
      const dateRow = sheet.getRow(row);
      const companionRow = sheet.getRow(row + 1);
      const regionRow = sheet.getRow(row + 2);
      dateRow.height = 18;
      companionRow.height = 15;
      regionRow.height = 15;
      // En dolu günde de bir boş satır kalsın (elle yazılabilsin)
      const lines = Math.max(3, ...block.map((date) => (byDate.get(fromDateOnly(date))?.length ?? 0) + 1));

      for (let col = 1; col <= COLS; col += 1) {
        const date = block[col - 1];
        const cells = [dateRow, companionRow, regionRow].map((item) => item.getCell(col));
        for (let index = 0; index < lines; index += 1) cells.push(sheet.getRow(row + 3 + index).getCell(col));
        for (const cell of cells) cell.border = box;
        if (date < start || date >= end) {
          // Önceki / sonraki aya ait gün: yalnız tarihi soluk yazılır
          for (const cell of cells) cell.fill = solid("FFF8FAFC");
          cells[0].value = date.toLocaleDateString("tr-TR", {
            day: "numeric",
            month: "long",
            year: "numeric",
            weekday: "long",
            timeZone: "UTC",
          });
          cells[0].font = { size: 10, color: { argb: "FF94A3B8" } };
          cells[0].alignment = center;
          continue;
        }
        const day = fromDateOnly(date);
        const note = noteByDate.get(day);

        // Tarih bandı: "8 Aralık 2026 Salı"
        cells[0].value = date.toLocaleDateString("tr-TR", {
          day: "numeric",
          month: "long",
          year: "numeric",
          weekday: "long",
          timeZone: "UTC",
        });
        cells[0].font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
        cells[0].fill = solid(NAVY);
        cells[0].alignment = center;

        // Kiminle · bölge
        const companion = note?.companion?.trim();
        cells[1].value = companion
          ? /^bireysel$/i.test(companion)
            ? "BİREYSEL"
            : `DR. ${companion.replace(/^dr\.?\s*/i, "").toLocaleUpperCase("tr-TR")}`
          : "";
        cells[1].font = {
          bold: true,
          size: 9,
          color: { argb: companion && !/^bireysel$/i.test(companion) ? "FF0F766E" : "FF334155" },
        };
        cells[2].value = note?.text?.trim() ? note.text.trim().toLocaleUpperCase("tr-TR") : "";
        cells[2].font = { bold: true, size: 9, color: { argb: "FF0F172A" } };
        for (const cell of [cells[1], cells[2]]) {
          cell.fill = solid("FFF1F5F9");
          cell.alignment = center;
        }

        // Firmalar: her biri ayrı satır
        (byDate.get(day) ?? []).forEach((entry, index) => {
          const cell = cells[3 + index];
          cell.alignment = center;
          if (entry.kind !== "VISIT") {
            cell.value = entry.note ? `${KIND_LABEL[entry.kind]}: ${entry.note}` : KIND_LABEL[entry.kind];
            cell.font = { bold: true, size: 10, color: { argb: "FF164E63" } };
            cell.fill = solid("FFCFFAFE");
            return;
          }
          const doctor = entry.physicianName?.replace(/^dr\.?\s*/i, "").trim();
          const who = entry.withPhysician ? ` (DR${doctor ? `. ${doctor.toLocaleUpperCase("tr-TR")}` : ""})` : "";
          const label = `${entry.firm ? firmLabel(entry.firm) : "Firma"}${who}`;
          if (entry.status === "DONE") {
            cell.value = `✓ ${label}`;
            cell.font = { size: 10, color: { argb: "FF065F46" } };
            cell.fill = solid("FFD1FAE5");
          } else if (entry.status === "MISSED") {
            cell.value = label;
            cell.font = { size: 10, strike: true, color: { argb: "FF64748B" } };
            cell.fill = solid("FFF1F5F9");
          } else {
            cell.value = label;
            cell.font = { size: 10, color: { argb: "FF0F172A" } };
            const categories = entry.firmId ? firmCategories(entry.firmId) : [];
            const color = checkColor(categories);
            if (color) cell.fill = solid(color);
            const times = entry.firmId ? (perFirm.get(entry.firmId)?.length ?? 0) : 0;
            if (times > 1) {
              cell.value = {
                richText: [
                  { text: label, font: { size: 10, color: { argb: "FF0F172A" } } },
                  { text: `  (${times} kez)`, font: { size: 8, color: { argb: "FF334155" } } },
                ],
              };
            }
          }
        });
      }
      for (let index = 0; index < lines; index += 1) sheet.getRow(row + 3 + index).height = 16;
      row += 3 + lines + 1;
    }

    /* ---------- Firma listem: takvimin sağında, Kokpit'teki gibi ---------- */
    const LIST_COL = COLS + 2;
    const listed = [...firms].sort((a, b) =>
      firmLabel(a).localeCompare(firmLabel(b), "tr", { numeric: true }),
    );
    sheet.mergeCells(3, LIST_COL, 3, LIST_COL + 1);
    const listHead = sheet.getCell(3, LIST_COL);
    listHead.value = `FİRMA LİSTEM (${listed.length})`;
    listHead.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    listHead.fill = solid(NAVY);
    listHead.alignment = center;
    listHead.border = box;
    sheet.getCell(3, LIST_COL + 1).border = box;
    const listSub = [sheet.getCell(4, LIST_COL), sheet.getCell(4, LIST_COL + 1)];
    listSub[0].value = "FİRMA";
    listSub[1].value = "PLAN";
    for (const cell of listSub) {
      cell.font = { bold: true, size: 9, color: { argb: "FF475569" } };
      cell.fill = solid("FFF1F5F9");
      cell.border = box;
      cell.alignment = center;
    }
    listed.forEach((firm, index) => {
      const at = 5 + index;
      const planned = visits.filter((entry) => entry.firmId === firm.id).length;
      const nameCell = sheet.getCell(at, LIST_COL);
      const planCell = sheet.getCell(at, LIST_COL + 1);
      const doctor = firm.physicianName?.trim();
      const color = checkColor(firmCategories(firm.id));
      nameCell.value = {
        richText: [
          { text: firmLabel(firm), font: { bold: true, size: 10, color: { argb: "FF0F172A" } } },
          ...(doctor
            ? [{ text: ` (${/^dr\.?\s/i.test(doctor) ? doctor : `Dr. ${doctor}`})`, font: { size: 9, color: { argb: "FF0F766E" } } }]
            : []),
        ],
      };
      nameCell.alignment = { horizontal: "left", vertical: "middle", indent: 1, shrinkToFit: true };
      if (color) nameCell.fill = solid(color);
      planCell.value = `${planned}/${firm.monthlyVisits}`;
      planCell.alignment = center;
      // Bu ay eksik planlanan: turuncu, tamam: yeşil
      const short = planned < firm.monthlyVisits;
      planCell.font = { bold: true, size: 9, color: { argb: short ? "FF9A3412" : "FF065F46" } };
      planCell.fill = solid(short ? "FFFFEDD5" : "FFD1FAE5");
      nameCell.border = planCell.border = box;
      if (!sheet.getRow(at).height) sheet.getRow(at).height = 16;
    });

    // Açıklama: renkler
    const legend: { text: string; fill: string }[] = [
      { text: "✓ Gidildi", fill: "FFD1FAE5" },
      { text: "Gidilmedi (üstü çizili)", fill: "FFF1F5F9" },
      { text: "Ofis, eğitim, izin", fill: "FFCFFAFE" },
      ...CHECK_TABLES.map((table) => ({ text: table.short, fill: table.fill })),
    ];
    legend.forEach((item, index) => {
      const cell = sheet.getCell(row + Math.floor(index / COLS), (index % COLS) + 1);
      cell.value = item.text;
      cell.fill = solid(item.fill);
      cell.font = { size: 9, color: { argb: "FF334155" } };
      cell.alignment = center;
      cell.border = box;
    });
    row += Math.ceil(legend.length / COLS) + 1;
    const foot = sheet.getCell(row, 1);
    sheet.mergeCells(row, 1, row, COLS);
    foot.value = "DR: işyeri hekimiyle birlikte · Kokpit'ten oluşturuldu";
    foot.font = { italic: true, size: 9, color: { argb: "FF64748B" } };
    row += 2;

    /* ---------- Kontrol tabloları: üçer yan yana, firma | açıklama ---------- */
    const dayMonth = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}`;
    const tables = CHECK_TABLES.map((table) => {
      const rows: { firm: string; note: string; auto?: boolean }[] = [];
      if (table.category === "MUKERRER") {
        for (const [firmId, dates] of perFirm) {
          if (dates.length < 2) continue;
          const firm = monthFirms.get(firmId);
          rows.push({ firm: firm ? firmLabel(firm) : "Firma", note: dates.map(dayMonth).join(", "), auto: true });
        }
        rows.sort((a, b) => a.firm.localeCompare(b.firm, "tr", { numeric: true }));
      }
      for (const item of checkNotes.filter((note) => note.category === table.category)) {
        rows.push({ firm: item.text, note: item.note ?? "" });
      }
      return { ...table, rows };
    });

    for (let index = 0; index < tables.length; index += 3) {
      const group = tables.slice(index, index + 3);
      const height = Math.max(3, ...group.map((table) => table.rows.length));
      group.forEach((table, position) => {
        const col = position * 2 + 1;
        sheet.mergeCells(row, col, row, col + 1);
        const head = sheet.getCell(row, col);
        head.value = `${table.title} (${table.rows.length})`;
        head.font = { bold: true, size: 10, color: { argb: table.headText ?? "FFFFFFFF" } };
        head.fill = solid(table.head);
        head.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
        sheet.getCell(row, col + 1).border = box;
        head.border = box;

        const sub = [sheet.getCell(row + 1, col), sheet.getCell(row + 1, col + 1)];
        sub[0].value = "FİRMA";
        sub[1].value = "AÇIKLAMA";
        for (const cell of sub) {
          cell.font = { bold: true, size: 9, color: { argb: "FF475569" } };
          cell.fill = solid("FFF1F5F9");
          cell.border = box;
          cell.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
        }

        for (let line = 0; line < height; line += 1) {
          const item = table.rows[line];
          const firmCell = sheet.getCell(row + 2 + line, col);
          const noteCell = sheet.getCell(row + 2 + line, col + 1);
          firmCell.border = noteCell.border = box;
          firmCell.alignment = { horizontal: "left", vertical: "middle", indent: 1, shrinkToFit: true };
          noteCell.alignment = { horizontal: "left", vertical: "middle", indent: 1, wrapText: true };
          if (!item) continue;
          firmCell.value = item.firm;
          firmCell.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
          firmCell.fill = solid(table.fill);
          noteCell.value = item.note;
          noteCell.font = { size: 10, color: { argb: "FF334155" } };
        }
      });
      sheet.getRow(row).height = 18;
      sheet.getRow(row + 1).height = 16;
      for (let line = 0; line < height; line += 1) {
        // Uzun açıklama iki-üç satıra sarılır; satır ona göre yükselir
        const longest = Math.max(0, ...group.map((table) => table.rows[line]?.note.length ?? 0));
        sheet.getRow(row + 2 + line).height = 16 * Math.min(4, Math.max(1, Math.ceil(longest / 34)));
      }
      row += 2 + height + 1;
    }

    const fileBase = `${name} - ${monthLabel(month)} ziyaret programı`;

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    return { buffer, fileName: `${fileBase}.xlsx` };
  }

  /**
   * Aylık programın PDF'i: Excel'in aynısı (takvim, sağında firma listesi, altta kontrol tabloları), A4 yatay.
   * Excel, Check-Up raporlarının da kullandığı PDF servisiyle (Gotenberg) çevrilir.
   */
  async pdf(actor: IsgActor, month: string, expertIdInput?: number) {
    const { buffer, fileName } = await this.excel(actor, month, expertIdInput);
    try {
      const pdf = await convertOfficeBufferToPdf(
        buffer,
        "program.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      return { buffer: pdf, fileName: fileName.replace(/\.xlsx$/, ".pdf") };
    } catch (error) {
      console.error("[isg-pdf] PDF'e çevirme başarısız:", error);
      throw new AppError(
        error instanceof PdfConverterMissingError
          ? "PDF servisi (Gotenberg) çalışmıyor. Yerelde \"docker compose up -d\" ile başlatın; sunucudaysa sistem yöneticisine bildirin."
          : "Program PDF'e çevrilemedi. Excel olarak indirip deneyin.",
        { statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR, code: "ISG_PDF_FAILED" },
      );
    }
  }
}
