/**
 * Bordrolama: dönemler, ücret kartları, puantaj fişleri, ek ödeme/kesinti ve
 * bordro hesabı. Hesap motoru: payroll-engine.ts (saf fonksiyonlar).
 *
 * DİA'daki gibi her kişinin her ayı için bir puantaj fişi vardır; fiş
 * kaydedilince o kişinin o ayı hesaplanır (bordro satırı yazılır) ve aynı
 * yıldaki sonraki ayları kümülatif matrah değiştiği için yeniden hesaplanır.
 *
 * Bordro kalemleri:
 * - Esas ücret: Brüt'ten nete = aylık brüt × prim günü / 30.
 *   Net'ten brüte = net × prim günü / 30 hedefine göre bulunan brüt.
 * - Saatlik ücret = aylık brüt (net'ten brüte ise karşılığı) / (ay gün sayısı × günlük saat);
 *   gün sayısı, saat ve katsayılar Personel Parametreleri'nden (2026 GENEL: 30 × 7,5 = 225)
 * - Fazla mesai 1, fazla mesai 2 ve gece mesaisi: saatlik × katsayı
 * - Hafta tatili mesaisi: saatlik × (katsayı − 1); resmi tatil: günlük × (katsayı − 1) ilave
 *   (bu iki katsayı aylık ücretin içindeki günü de kapsar)
 * - İşverenin ödediği rapor günü: günlük ücret × gün (brüte eklenir)
 * - Geç kalma kesintisi: saatlik × kesintiye esas dakika / 60 (brütten düşer)
 * - B sekmesi (ek kazanç) brüte eklenir; D (sosyal yardım) vergisiz nete
 *   eklenir; C (kesinti) netten düşülür
 * - Kümülatif GV matrahı: aynı yıldaki bir önceki bordrodan; yoksa ücret
 *   kartındaki devreden matrahtan
 */

import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { max, min, money, mul, ratio, round2, toFixed2, ZERO, type Money } from "./money.js";
import { getPayrollParams, type ParameterScope, type PayrollYearParams } from "../../constants/payroll-params.js";
import { parameterScopes } from "./payroll-parameters.service.js";
import { calculateMonthlyPayroll, minimumWageTaxBase, proratedSalary, solveGrossForNet } from "./payroll-engine.js";
import { garnishmentLines, type GarnishmentFile } from "./garnishment-rules.js";
import { applyRecurringAdjustments } from "./payroll-personnel.service.js";
import { employerResolver } from "./payroll-workplace.service.js";
import { decryptOrNull } from "../../utils/crypto.js";
import { computeTimesheets, premiumDaysFor, type TimesheetFigures } from "./payroll-timesheet.service.js";

/** Toplu girişte sistem rakamlarına eklenebilen alanlar */
type BulkExtraFields = {
  overtime2Minutes?: number;
  nightWorkMinutes?: number;
  missingDayReason?: string | null;
  shortWorkDays?: number;
  remoteWorkDays?: number;
  costCenter?: string | null;
  projectCode?: string | null;
  authCode?: string | null;
};

/** Puantaj ayarı yoksa (parametre tanımı girilmemiş yıl): DİA varsayılanı */
const DEFAULT_TIMESHEET = { monthDays: 30, dailyHours: 7.5 };

/** Puantajın sayısal ayarları: ay gün sayısı, günlük saat ve katsayılar (Personel Parametreleri) */
export function timesheetSettings(params: PayrollYearParams) {
  const t = params.timesheet;
  const days = Number(t.monthDays);
  const hours = Number(t.dailyWorkHours);
  /** Katsayı → tam sayı (×10000) */
  const f = (value: string) => Math.round(Number(value) * 10_000);
  return {
    monthDays: days,
    dailyHours: hours,
    monthlyHours: Math.round(days * hours * 100) / 100,
    /** Saat × 100 (7,5 → 750) */
    hours100: Math.round(hours * 100),
    overtime1: f(t.overtime1Factor),
    overtime2: f(t.overtime2Factor),
    night: f(t.nightFactor),
    /** Hafta tatili ve resmi tatil: aylık ücrette 1 gün zaten var */
    weekendExtra: f(t.weekendFactor) - 10_000,
    holidayExtra: f(t.holidayFactor) - 10_000,
    rates: {
      monthDays: days,
      overtime1: Number(t.overtime1Factor),
      overtime2: Number(t.overtime2Factor),
      night: Number(t.nightFactor),
      weekend: Number(t.weekendFactor),
      holiday: Number(t.holidayFactor),
    },
  };
}

/** Kişinin puantaj ayarı; o yıl parametre yoksa varsayılan (ekranlarda gösterim için) */
function timesheetSettingsOr(year: number, month: number, scope?: ParameterScope | null) {
  try {
    return timesheetSettings(getPayrollParams(year, month, scope));
  } catch {
    return {
      ...DEFAULT_TIMESHEET,
      monthlyHours: DEFAULT_TIMESHEET.monthDays * DEFAULT_TIMESHEET.dailyHours,
      rates: { monthDays: 30, overtime1: 1.5, overtime2: 1.25, night: 1.5, weekend: 2.5, holiday: 2 },
    };
  }
}

type Decimalish = { toFixed(digits: number): string } | null | undefined;
type Method = "GROSS" | "NET";

export function m(value: Decimalish): Money {
  return value ? money(value.toFixed(2)) : ZERO;
}

function days(value: Decimalish): number {
  return value ? Number(value.toFixed(1)) : 0;
}

export function notFound(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code });
}

function conflict(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.CONFLICT, code });
}

export function badRequest(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });
}

export const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
  isActive: true,
  profile: {
    select: {
      officialStartDate: true,
      actualStartDate: true,
      leaveDate: true,
      company: { select: { id: true, name: true } },
      jobTitle: { select: { nameTr: true } },
    },
  },
  teamMemberships: { select: { team: { select: { name: true } } } },
} satisfies Prisma.UserSelect;

type PersonRow = Prisma.UserGetPayload<{ select: typeof personSelect }>;

/** Sicil no: Kokpit kullanıcı numarası, DİA gibi 8 hane */
export function sicilNo(userId: number) {
  return String(userId).padStart(8, "0");
}

export function person(user: PersonRow) {
  const start = user.profile?.officialStartDate ?? user.profile?.actualStartDate ?? null;
  const branches = [...new Set(user.teamMemberships.map(({ team }) => team.name))].sort((a, b) => a.localeCompare(b, "tr"));
  return {
    id: user.id,
    sicilNo: sicilNo(user.id),
    firstName: user.firstName,
    lastName: user.lastName,
    isActive: user.isActive,
    companyId: user.profile?.company?.id ?? null,
    company: user.profile?.company?.name ?? null,
    branch: branches[0] ?? null,
    jobTitle: user.profile?.jobTitle?.nameTr ?? null,
    startDate: start ? start.toISOString().slice(0, 10) : null,
    leaveDate: user.profile?.leaveDate ? user.profile.leaveDate.toISOString().slice(0, 10) : null,
  };
}

function byName(a: { lastName: string; firstName: string }, b: { lastName: string; firstName: string }) {
  return `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "tr");
}

export function monthDays(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// ---------------------------------------------------------------------------
// Dönem
// ---------------------------------------------------------------------------

export async function ensurePeriod(year: number, month: number) {
  return prisma.payrollPeriod.upsert({
    where: { year_month: { year, month } },
    create: { year, month },
    update: {},
  });
}

export async function openPeriod(year: number, month: number) {
  const period = await ensurePeriod(year, month);
  if (period.status === "CLOSED") {
    conflict("Bu dönem kapatıldı. Değişiklik için önce dönemi yeniden açın.", "PAYROLL_PERIOD_CLOSED");
  }
  return period;
}

export async function periodOfRecord(periodId: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { id: periodId } });
  if (!period) notFound("Dönem bulunamadı.", "PAYROLL_PERIOD_NOT_FOUND");
  if (period.status === "CLOSED") {
    conflict("Bu dönem kapatıldı. Değişiklik için önce dönemi yeniden açın.", "PAYROLL_PERIOD_CLOSED");
  }
  return period;
}

/** Puantaj ya da ek ödeme değişince dönem "hesaplandı" olmaktan çıkar */
export async function markDirty(periodId: number) {
  await prisma.payrollPeriod.updateMany({
    where: { id: periodId, status: "CALCULATED" },
    data: { status: "OPEN" },
  });
}

/** Bordrolama İşlemleri: dönem durumu ve sayılar */
export async function getPeriodSummary(year: number, month: number) {
  const period = await ensurePeriod(year, month);
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 0));
  const [cards, timesheets, approved, adjustments, slips, bankExported, sgkFiled, garnishments, pendingReports, returned] = await Promise.all([
    prisma.payrollWageCard.count({ where: { isActive: true, user: { isActive: true } } }),
    prisma.payrollTimesheet.count({ where: { periodId: period.id } }),
    prisma.payrollTimesheet.count({ where: { periodId: period.id, status: "APPROVED" } }),
    prisma.payrollAdjustment.count({ where: { periodId: period.id } }),
    prisma.payrollSlip.aggregate({
      where: { periodId: period.id },
      _count: true,
      _sum: { grossEarnings: true, payable: true, employerCost: true },
    }),
    prisma.payrollSlip.count({ where: { periodId: period.id, bankExportId: { not: null } } }),
    prisma.payrollSgkDocument.count({ where: { year, month, documentType: "ASIL" } }),
    prisma.payrollGarnishment.count({ where: { isClosed: false, date: { lte: monthEnd } } }),
    prisma.payrollSickReport.count({ where: { status: "PENDING", startDate: { lte: monthEnd }, endDate: { gte: monthStart } } }),
    prisma.payrollSlip.count({ where: { periodId: period.id, paymentStatus: "RETURNED" } }),
  ]);

  return {
    period: {
      id: period.id,
      year: period.year,
      month: period.month,
      status: period.status,
      calculatedAt: period.calculatedAt,
      closedAt: period.closedAt,
      paymentDate: period.paymentDate ? period.paymentDate.toISOString().slice(0, 10) : null,
    },
    counts: {
      wageCards: cards,
      timesheets,
      approvedTimesheets: approved,
      adjustments,
      slips: slips._count,
      bankExportedSlips: bankExported,
      sgkDocuments: sgkFiled,
      activeGarnishments: garnishments,
      pendingReports,
      /** Bankadan dönen, yeniden ödenmeyi bekleyen maaşlar */
      returnedPayments: returned,
    },
    totals: {
      gross: toFixed2(m(slips._sum.grossEarnings)),
      payable: toFixed2(m(slips._sum.payable)),
      employerCost: toFixed2(m(slips._sum.employerCost)),
    },
  };
}

export async function setPeriodClosed(year: number, month: number, closed: boolean, actorId: number) {
  const period = await ensurePeriod(year, month);
  if (closed && period.status !== "CALCULATED") {
    conflict("Dönemi kapatmak için önce bordroyu hesaplayın.", "PAYROLL_NOT_CALCULATED");
  }
  await prisma.payrollPeriod.update({
    where: { id: period.id },
    data: closed
      ? { status: "CLOSED", closedAt: new Date(), closedById: actorId }
      : { status: "CALCULATED", closedAt: null, closedById: null },
  });
  return getPeriodSummary(year, month);
}

// ---------------------------------------------------------------------------
// Ücret kartları
// ---------------------------------------------------------------------------

type CardRow = {
  monthlyGross: Decimalish;
  paymentMethod: Method;
  monthlyNet: Decimalish;
  besEnrolled: boolean;
  disabilityDegree: number;
  treasuryDiscount: string;
  openingTaxBase: Decimalish;
  openingYear: number | null;
  openingMonth: number | null;
  demoSalary: Decimalish | null;
  note: string | null;
  isActive: boolean;
  updatedAt: Date;
};

function serializeCard(card: CardRow) {
  return {
    monthlyGross: toFixed2(m(card.monthlyGross)),
    paymentMethod: card.paymentMethod,
    monthlyNet: card.monthlyNet ? toFixed2(m(card.monthlyNet)) : null,
    besEnrolled: card.besEnrolled,
    disabilityDegree: card.disabilityDegree,
    treasuryDiscount: card.treasuryDiscount,
    openingTaxBase: toFixed2(m(card.openingTaxBase)),
    openingYear: card.openingYear,
    openingMonth: card.openingMonth,
    /** Demo maaş: yalnız bilgi, hiçbir hesaba girmez */
    demoSalary: card.demoSalary != null ? toFixed2(m(card.demoSalary)) : null,
    note: card.note,
    isActive: card.isActive,
    updatedAt: card.updatedAt,
  };
}

/** Kartın fişe kopyalanan ücreti: yönteme göre brüt ya da net */
function cardWage(card: { paymentMethod: Method; monthlyGross: Decimalish; monthlyNet: Decimalish }) {
  return card.paymentMethod === "NET" ? m(card.monthlyNet) : m(card.monthlyGross);
}

/** Aktif bütün kullanıcılar ve (varsa) ücret kartları */
export async function listWageCards() {
  const users = await prisma.user.findMany({
    where: { OR: [{ isActive: true }, { payrollWageCard: { isNot: null } }] },
    select: {
      ...personSelect,
      payrollWageCard: true,
      payrollSgkPerson: { select: { kanunNo: true } },
      payrollPersonnelCard: { select: { insuranceGroup: true } },
    },
  });
  return users
    .map((user) => ({
      person: person(user),
      card: user.payrollWageCard ? serializeCard(user.payrollWageCard) : null,
      /** SGK kanun no (E-Bildirge "Personel SGK Bilgileri" ile aynı alan); boşsa hazine indiriminden */
      kanunNo: user.payrollSgkPerson?.kanunNo ?? null,
      /** Sigorta grubu (Personel Kartı ile aynı alan): SIGORTALI, EMEKLI, KISMI … */
      insuranceGroup: user.payrollPersonnelCard?.insuranceGroup ?? "SIGORTALI",
    }))
    .sort((a, b) => byName(a.person, b.person));
}

export type WageCardInput = {
  paymentMethod: Method;
  monthlyGross: string;
  monthlyNet: string | null;
  besEnrolled: boolean;
  disabilityDegree: number;
  treasuryDiscount: "NONE" | "STANDARD" | "MANUFACTURING";
  openingTaxBase: string;
  openingYear: number | null;
  openingMonth: number | null;
  /** Demo maaş: yalnız bilgi, hesaba girmez */
  demoSalary?: string | null;
  note: string | null;
  isActive: boolean;
  /**
   * SGK kanun no (05510, 06111, 17103…). E-Bildirge'deki "Personel SGK Bilgileri" ile
   * aynı kayıt (PayrollSgkPerson). null: boş (hazine indiriminden 05510 / 00000);
   * gönderilmezse dokunulmaz.
   */
  kanunNo?: string | null;
  /** Sigorta grubu: rotada Personel Kartı'na yazılır (payroll-personnel.service setInsuranceGroup) */
  insuranceGroup?: string;
};

export async function saveWageCard(userId: number, input: WageCardInput, actorId: number) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  const { kanunNo, insuranceGroup: _group, ...cardInput } = input;
  const data = { ...cardInput, updatedById: actorId };
  const card = await prisma.$transaction(async (tx) => {
    const saved = await tx.payrollWageCard.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    if (kanunNo !== undefined) {
      await tx.payrollSgkPerson.upsert({
        where: { userId },
        create: { userId, kanunNo, updatedById: actorId },
        update: { kanunNo, updatedById: actorId },
      });
    }
    return saved;
  });
  return serializeCard(card);
}

// ---------------------------------------------------------------------------
// Puantaj fişi
// ---------------------------------------------------------------------------

type TimesheetRow = Prisma.PayrollTimesheetGetPayload<{
  include: {
    user: { select: typeof personSelect };
    approvedBy: { select: { firstName: true; lastName: true } };
    createdBy: { select: { firstName: true; lastName: true } };
    updatedBy: { select: { firstName: true; lastName: true } };
    period: true;
  };
}>;

const timesheetInclude = {
  user: { select: personSelect },
  approvedBy: { select: { firstName: true, lastName: true } },
  createdBy: { select: { firstName: true, lastName: true } },
  updatedBy: { select: { firstName: true, lastName: true } },
  period: true,
} as const;

function serializeTimesheet(row: TimesheetRow) {
  return {
    id: row.id,
    year: row.period.year,
    month: row.period.month,
    periodStatus: row.period.status,
    person: person(row.user),
    status: row.status,
    wageAmount: row.wageAmount ? toFixed2(m(row.wageAmount)) : null,
    paymentMethod: row.paymentMethod,
    workedDays: row.workedDays,
    weekendDays: row.weekendDays,
    holidayDays: row.holidayDays,
    annualLeaveDays: days(row.annualLeaveDays),
    paidLeaveDays: days(row.paidLeaveDays),
    childCareLeaveDays: days(row.childCareLeaveDays),
    sickDays: days(row.sickDays),
    unpaidLeaveDays: days(row.unpaidLeaveDays),
    absentDays: days(row.absentDays),
    outOfEmploymentDays: row.outOfEmploymentDays,
    premiumDays: row.premiumDays,
    overtimeMinutes: row.overtimeMinutes,
    overtime2Minutes: row.overtime2Minutes,
    nightWorkMinutes: row.nightWorkMinutes,
    weekendWorkMinutes: row.weekendWorkMinutes,
    holidayWorkDays: row.holidayWorkDays,
    employerPaidSickDays: row.employerPaidSickDays,
    missingDayReason: row.missingDayReason,
    shortWorkDays: row.shortWorkDays,
    remoteWorkDays: row.remoteWorkDays,
    employerHealthInsurance: toFixed2(m(row.employerHealthInsurance)),
    costCenter: row.costCenter,
    projectCode: row.projectCode,
    authCode: row.authCode,
    lateMinutes: row.lateMinutes,
    lateDeductionMinutes: row.lateDeductionMinutes,
    noAttendanceData: row.noAttendanceData,
    isManual: row.isManual,
    note: row.note,
    generatedAt: row.generatedAt,
    updatedAt: row.updatedAt,
    approvedAt: row.approvedAt,
    approvedBy: row.approvedBy ? `${row.approvedBy.firstName} ${row.approvedBy.lastName}` : null,
    createdAt: row.createdAt,
    createdBy: row.createdBy ? `${row.createdBy.firstName} ${row.createdBy.lastName}` : null,
    updatedBy: row.updatedBy ? `${row.updatedBy.firstName} ${row.updatedBy.lastName}` : null,
  };
}

/** SGK eksik gün nedeni önerisi (puantajdaki eksik günlere göre) */
/**
 * SGK eksik gün nedeni önerisi. Kısmi süreli çalışanda (Personel Kartı / Ücret
 * Kartı → Sigorta grubu "Kısmi süreli") çalışılmayan günler 06 Kısmi istihdam;
 * diğerlerinde 15 Devamsızlık. Birden fazla neden varsa 12.
 */
export function suggestMissingDayReason(
  sheet: { sickDays: number; unpaidLeaveDays: number; absentDays: number },
  partTime = false,
) {
  const kinds = [sheet.sickDays > 0, sheet.unpaidLeaveDays > 0, sheet.absentDays > 0].filter(Boolean).length;
  if (kinds === 0) return null;
  if (kinds > 1) return "12";
  if (sheet.sickDays > 0) return "01";
  if (sheet.unpaidLeaveDays > 0) return "21";
  return partTime ? "06" : "15";
}

/** Sigorta grubu "Kısmi süreli" olanlar */
export async function partTimeUsers(userIds: number[]) {
  const rows = await prisma.payrollPersonnelCard.findMany({
    where: { userId: { in: userIds }, insuranceGroup: "KISMI" },
    select: { userId: true },
  });
  return new Set(rows.map((row) => row.userId));
}

export async function listTimesheets(year: number, month: number) {
  const period = await ensurePeriod(year, month);
  const rows = await prisma.payrollTimesheet.findMany({
    where: { periodId: period.id },
    include: timesheetInclude,
  });
  return {
    periodStatus: period.status,
    timesheets: rows.map(serializeTimesheet).sort((a, b) => byName(a.person, b.person)),
  };
}

/** Kişiler için puantajı ÇSYS'den üretip yazar ve hesaplar */
async function writeGeneratedTimesheets(
  periodId: number,
  year: number,
  month: number,
  userIds: number[],
  actorId: number | null,
  /** Toplu Puantaj Girişi öndeğerleri: sistem rakamlarını değiştirir */
  customize?: (values: TimesheetFigures) => TimesheetFigures & BulkExtraFields,
  manual = false,
  /** F sekmesindeki sabit kazanç-kesintileri de ekle */
  includeRecurring = true,
) {
  const figures = await computeTimesheets(year, month, userIds);
  const partTime = await partTimeUsers(userIds);
  const cards = await prisma.payrollWageCard.findMany({ where: { userId: { in: userIds } } });
  const cardOf = new Map(cards.map((card) => [card.userId, card]));
  const generatedAt = new Date();

  await prisma.$transaction(
    [...figures].map(([userId, values]) => {
      const card = cardOf.get(userId);
      const wage = card ? { wageAmount: toFixed2(cardWage(card)), paymentMethod: card.paymentMethod } : {};
      // Gün kodları yalnız puantaj cetveli içindir, veritabanına yazılmaz
      const { dayCodes: _dayCodes, ...custom } = customize ? customize(values) : { ...values };
      const fill = {
        ...custom,
        missingDayReason:
          custom.missingDayReason === undefined ? suggestMissingDayReason(custom, partTime.has(userId)) : custom.missingDayReason,
        generatedAt,
      };
      return prisma.payrollTimesheet.upsert({
        where: { periodId_userId: { periodId, userId } },
        create: { periodId, userId, ...fill, ...wage, isManual: manual, createdById: actorId, updatedById: actorId },
        update: {
          ...fill,
          ...wage,
          updatedById: actorId,
          isManual: manual,
          status: "DRAFT",
          approvedAt: null,
          approvedById: null,
        },
      });
    }),
  );
  if (includeRecurring) await applyRecurringAdjustments(periodId, year, month, [...figures.keys()]);
  return figures.size;
}

/**
 * Ücret kartı olan aktif kişiler için puantajı ÇSYS'den üretir (toplu).
 * Elle değiştirilmiş ya da onaylanmış fişler korunur (overwrite=true ise yenilenir).
 */
export async function generateTimesheets(year: number, month: number, overwrite: boolean, actorId: number | null = null) {
  const period = await openPeriod(year, month);
  const cards = await prisma.payrollWageCard.findMany({
    where: { isActive: true, user: { isActive: true } },
    select: { userId: true },
  });
  const existing = await prisma.payrollTimesheet.findMany({
    where: { periodId: period.id },
    select: { userId: true, isManual: true, status: true },
  });
  const kept = new Set(
    existing
      .filter((row) => !overwrite && (row.isManual || row.status === "APPROVED"))
      .map((row) => row.userId),
  );
  const userIds = cards.map((card) => card.userId).filter((id) => !kept.has(id));
  const generated = await writeGeneratedTimesheets(period.id, year, month, userIds, actorId);
  await recalculateUsers(year, month, userIds);
  if (generated > 0) await markDirty(period.id);

  return { generated, kept: kept.size, ...(await listTimesheets(year, month)) };
}

/** Ekle: tek kişiye puantaj fişi açar (ÇSYS'den doldurur ve hesaplar) */
export async function createTimesheet(year: number, month: number, userId: number, actorId: number | null = null) {
  const period = await openPeriod(year, month);
  const card = await prisma.payrollWageCard.findUnique({ where: { userId } });
  if (!card) badRequest("Bu kişinin ücret kartı yok. Önce Ücret Kartları'ndan ücretini girin.", "PAYROLL_NO_WAGE_CARD");
  const existing = await prisma.payrollTimesheet.findUnique({
    where: { periodId_userId: { periodId: period.id, userId } },
    select: { id: true },
  });
  if (existing) conflict("Bu kişinin bu ay için puantaj fişi zaten var.", "PAYROLL_TIMESHEET_EXISTS");
  await writeGeneratedTimesheets(period.id, year, month, [userId], actorId);
  await recalculateUsers(year, month, [userId]);
  await markDirty(period.id);
  const row = await prisma.payrollTimesheet.findUniqueOrThrow({
    where: { periodId_userId: { periodId: period.id, userId } },
    select: { id: true },
  });
  return { id: row.id };
}

/** Puantaj kartı sekmelerinde (B, C, D) düzenlenebilen kalemler; diğerleri yalnız fişten yönetilir */
export const CARD_KINDS = ["GROSS_EARNING", "NET_EARNING", "NET_DEDUCTION"] as const;
const CARD_MANAGED = { kind: { in: [...CARD_KINDS] }, includeInPayroll: true };

export type AdjustmentLine = {
  /** Var olan kaydın id'si (fiş bilgileri — tarih, işlem kodu — korunur) */
  id?: number | null;
  kind: "GROSS_EARNING" | "NET_EARNING" | "NET_DEDUCTION";
  title: string;
  amount: string;
  note: string | null;
  /** Sabit kazanç-kesintiden geldiyse bağlantısı korunur (tekrar eklenmesin) */
  recurringId?: number | null;
};

export type TimesheetInput = {
  wageAmount?: string;
  paymentMethod?: Method;
  workedDays: number;
  weekendDays: number;
  holidayDays: number;
  annualLeaveDays: number;
  paidLeaveDays: number;
  childCareLeaveDays?: number;
  sickDays: number;
  unpaidLeaveDays: number;
  absentDays: number;
  outOfEmploymentDays: number;
  premiumDays?: number;
  overtimeMinutes: number;
  overtime2Minutes?: number;
  nightWorkMinutes?: number;
  weekendWorkMinutes: number;
  holidayWorkDays: number;
  employerPaidSickDays?: number;
  missingDayReason?: string | null;
  shortWorkDays?: number;
  remoteWorkDays?: number;
  employerHealthInsurance?: string;
  costCenter?: string | null;
  projectCode?: string | null;
  authCode?: string | null;
  lateDeductionMinutes: number;
  note: string | null;
  /** Verilirse kişinin bu aydaki ek ödeme/kesintileri bununla değiştirilir (kart sekmeleri B, C, D) */
  adjustments?: AdjustmentLine[];
};

/** Puantaj kartında girilen kalemin fiş türü */
function adjustmentMeta(kind: AdjustmentLine["kind"]) {
  if (kind === "NET_DEDUCTION") return { category: "DEDUCTION", isNet: true };
  if (kind === "NET_EARNING") return { category: "AID", isNet: true };
  return { category: "EARNING", isNet: false };
}

/** Kaydet: fişi yazar, kişiyi (ve sonraki aylarını) hesaplar */
export async function updateTimesheet(id: number, input: TimesheetInput, actorId?: number) {
  const row = await prisma.payrollTimesheet.findUnique({ where: { id } });
  if (!row) notFound("Puantaj bulunamadı.", "PAYROLL_TIMESHEET_NOT_FOUND");
  const period = await periodOfRecord(row.periodId);
  const total = monthDays(period.year, period.month);
  const premiumDays =
    input.premiumDays ??
    premiumDaysFor(total - input.outOfEmploymentDays, total, {
      sick: input.sickDays,
      unpaid: input.unpaidLeaveDays,
      absent: input.absentDays,
    });

  const data = {
    ...(input.wageAmount !== undefined ? { wageAmount: input.wageAmount } : {}),
    ...(input.paymentMethod !== undefined ? { paymentMethod: input.paymentMethod } : {}),
    workedDays: input.workedDays,
    weekendDays: input.weekendDays,
    holidayDays: input.holidayDays,
    annualLeaveDays: input.annualLeaveDays,
    paidLeaveDays: input.paidLeaveDays,
    // Engelli çocuk izni ücretli iznin içindedir, ondan fazla olamaz
    childCareLeaveDays: Math.min(input.childCareLeaveDays ?? Number(row.childCareLeaveDays), input.paidLeaveDays),
    sickDays: input.sickDays,
    unpaidLeaveDays: input.unpaidLeaveDays,
    absentDays: input.absentDays,
    outOfEmploymentDays: input.outOfEmploymentDays,
    premiumDays,
    overtimeMinutes: input.overtimeMinutes,
    overtime2Minutes: input.overtime2Minutes ?? row.overtime2Minutes,
    nightWorkMinutes: input.nightWorkMinutes ?? row.nightWorkMinutes,
    weekendWorkMinutes: input.weekendWorkMinutes,
    holidayWorkDays: input.holidayWorkDays,
    employerPaidSickDays: input.employerPaidSickDays ?? row.employerPaidSickDays,
    missingDayReason: input.missingDayReason === undefined ? row.missingDayReason : input.missingDayReason,
    shortWorkDays: input.shortWorkDays ?? row.shortWorkDays,
    remoteWorkDays: input.remoteWorkDays ?? row.remoteWorkDays,
    ...(input.employerHealthInsurance !== undefined ? { employerHealthInsurance: input.employerHealthInsurance } : {}),
    ...(input.costCenter !== undefined ? { costCenter: input.costCenter } : {}),
    ...(input.projectCode !== undefined ? { projectCode: input.projectCode } : {}),
    ...(input.authCode !== undefined ? { authCode: input.authCode } : {}),
    lateDeductionMinutes: input.lateDeductionMinutes,
    note: input.note,
    updatedById: actorId ?? null,
    isManual: true,
    status: "DRAFT" as const,
    approvedAt: null,
    approvedById: null,
  };

  const adjustmentWrites: Prisma.PrismaPromise<unknown>[] = [];
  if (input.adjustments) {
    const existing = await prisma.payrollAdjustment.findMany({
      where: { periodId: row.periodId, userId: row.userId, ...CARD_MANAGED },
      select: { id: true },
    });
    const existingIds = new Set(existing.map((item) => item.id));
    const keptIds = new Set(input.adjustments.map((line) => line.id).filter((v): v is number => !!v && existingIds.has(v)));
    const removed = [...existingIds].filter((v) => !keptIds.has(v));
    if (removed.length) adjustmentWrites.push(prisma.payrollAdjustment.deleteMany({ where: { id: { in: removed } } }));
    for (const line of input.adjustments) {
      const meta = adjustmentMeta(line.kind);
      if (line.id && keptIds.has(line.id)) {
        adjustmentWrites.push(
          prisma.payrollAdjustment.update({
            where: { id: line.id },
            data: { kind: line.kind, title: line.title, amount: line.amount, unitAmount: line.amount, note: line.note, ...meta, updatedById: actorId ?? null },
          }),
        );
      } else {
        adjustmentWrites.push(
          prisma.payrollAdjustment.create({
            data: {
              periodId: row.periodId,
              userId: row.userId,
              kind: line.kind,
              title: line.title,
              amount: line.amount,
              unitAmount: line.amount,
              note: line.note,
              ...meta,
              date: new Date(Date.UTC(period.year, period.month - 1, 1)),
              recurringId: line.recurringId ?? null,
              createdById: actorId ?? null,
            },
          }),
        );
      }
    }
  }
  await prisma.$transaction([prisma.payrollTimesheet.update({ where: { id }, data }), ...adjustmentWrites]);

  await recalculateUsers(period.year, period.month, [row.userId]);
  await markDirty(period.id);
  return getTimesheetCard(id);
}

export async function setTimesheetsApproved(ids: number[], approved: boolean, actorId: number) {
  const rows = await prisma.payrollTimesheet.findMany({
    where: { id: { in: ids } },
    select: { periodId: true },
  });
  const periodIds = [...new Set(rows.map((row) => row.periodId))];
  for (const periodId of periodIds) await periodOfRecord(periodId);
  const result = await prisma.payrollTimesheet.updateMany({
    where: { id: { in: ids } },
    data: approved
      ? { status: "APPROVED", approvedAt: new Date(), approvedById: actorId }
      : { status: "DRAFT", approvedAt: null, approvedById: null },
  });
  for (const periodId of periodIds) await markDirty(periodId);
  return { updated: result.count };
}

/** Sil: fişleri, o kişilerin o aydaki kartta girilen ek ödeme/kesinti ve bordrolarını siler (Ek Ödeme ve Kesinti Fişleri kalır) */
export async function deleteTimesheets(ids: number[]) {
  const rows = await prisma.payrollTimesheet.findMany({
    where: { id: { in: ids } },
    include: { period: true },
  });
  for (const periodId of new Set(rows.map((row) => row.periodId))) await periodOfRecord(periodId);
  await prisma.$transaction(
    rows.flatMap((row) => [
      prisma.payrollSlip.deleteMany({ where: { periodId: row.periodId, userId: row.userId } }),
      prisma.payrollGarnishmentDeduction.deleteMany({ where: { periodId: row.periodId, userId: row.userId } }),
      prisma.payrollAdjustment.deleteMany({ where: { periodId: row.periodId, userId: row.userId, code: null } }),
      prisma.payrollTimesheet.delete({ where: { id: row.id } }),
    ]),
  );
  // Sonraki ayların kümülatif matrahı değişti
  for (const row of rows) {
    await recalculateUsers(row.period.year, row.period.month + 1, [row.userId]);
    await markDirty(row.periodId);
  }
  return { deleted: rows.length };
}

/** Puantaj kartı: fiş, ücret kartı, ek ödeme/kesintiler ve hesap sonucu */
/** Engelli / süreğen hastalıklı çocuk izni (4857 ek md. 2): yılda en çok 10 gün */
export const CHILD_CARE_YEARLY_DAYS = 10;

/** Yılın puantajlarındaki engelli çocuk izni günleri, hak ve uyarı */
export async function childCareUsage(userId: number, year: number, eligible: boolean) {
  const sheets = await prisma.payrollTimesheet.findMany({
    where: { userId, period: { year } },
    select: { childCareLeaveDays: true },
  });
  const used = sheets.reduce((total, sheet) => total + Number(sheet.childCareLeaveDays), 0);
  const warnings: string[] = [];
  if (used > 0 && !eligible) warnings.push("Personel Kartı'nda engelli / süreğen hastalıklı çocuk işaretli değil.");
  if (used > CHILD_CARE_YEARLY_DAYS) warnings.push(`Yıllık ${CHILD_CARE_YEARLY_DAYS} gün aşıldı.`);
  return { eligible, used, limit: CHILD_CARE_YEARLY_DAYS, remaining: Math.max(0, CHILD_CARE_YEARLY_DAYS - used), warnings };
}

export async function getTimesheetCard(id: number) {
  const row = await prisma.payrollTimesheet.findUnique({ where: { id }, include: timesheetInclude });
  if (!row) notFound("Puantaj bulunamadı.", "PAYROLL_TIMESHEET_NOT_FOUND");
  const [card, adjustments, slip, neighbours, personnelCard] = await Promise.all([
    prisma.payrollWageCard.findUnique({ where: { userId: row.userId } }),
    prisma.payrollAdjustment.findMany({
      where: { periodId: row.periodId, userId: row.userId },
      orderBy: { id: "asc" },
    }),
    prisma.payrollSlip.findUnique({
      where: { periodId_userId: { periodId: row.periodId, userId: row.userId } },
      include: { user: { select: personSelect } },
    }),
    prisma.payrollTimesheet.findMany({
      where: { periodId: row.periodId },
      select: { id: true, userId: true },
      orderBy: { userId: "desc" },
    }),
    prisma.payrollPersonnelCard.findUnique({
      where: { userId: row.userId },
      select: { insuranceGroup: true, disabledChildCare: true, disabilityRate: true, disabilityReportUntil: true, applyDisabilityDeduction: true, dependentDisabilityDegree: true },
    }),
  ]);
  const index = neighbours.findIndex((item) => item.id === id);
  // Engelli çalışan: fazla mesai / gece / tatil çalışması girilince kartta uyarı
  const disabled = isDisabledInMonth(
    card?.disabilityDegree ?? 0,
    personnelCard
      ? {
          apply: personnelCard.applyDisabilityDeduction,
          rate: personnelCard.disabilityRate,
          reportUntil: personnelCard.disabilityReportUntil,
          dependentDegree: personnelCard.dependentDisabilityDegree,
        }
      : undefined,
    row.period.year,
    row.period.month,
  );
  const childCare = await childCareUsage(row.userId, row.period.year, personnelCard?.disabledChildCare ?? false);
  const group = personnelCard?.insuranceGroup ?? "SIGORTALI";
  const settings = timesheetSettingsOr(
    row.period.year,
    row.period.month,
    (await parameterScopes([row.userId])).get(row.userId),
  );
  return {
    timesheet: serializeTimesheet(row),
    /** Personel Kartı'ndaki sigorta grubu (Emekli → SGDP ile hesaplanır) */
    insuranceGroup: INSURANCE_LABELS[group] ?? group,
    monthDays: monthDays(row.period.year, row.period.month),
    dailyHours: settings.dailyHours,
    monthlyHours: settings.monthlyHours,
    /** Personel Parametreleri: ücret gün sayısı ve katsayılar (ekrandaki tahmini tutarlar için) */
    rates: settings.rates,
    /** Engelli / süreğen hastalıklı çocuk izni: bu yıl puantajlara giren gün ve hak */
    childCare,
    /** Kişi bu ay engelli (raporu geçerli): fazla çalışma girilirse uyarı */
    disabled,
    wageCard: card ? serializeCard(card) : null,
    adjustments: adjustments
      .filter((item) => (CARD_KINDS as readonly string[]).includes(item.kind) && item.includeInPayroll)
      .map((item) => ({
        id: item.id,
        kind: item.kind,
        title: item.title,
        amount: toFixed2(m(item.amount)),
        note: item.note,
        recurringId: item.recurringId,
      })),
    /** Yalnız Ek Ödeme ve Kesinti Fişleri'nden düzenlenen kalemler (kartta salt okunur) */
    otherAdjustments: adjustments
      .filter((item) => !(CARD_KINDS as readonly string[]).includes(item.kind) || !item.includeInPayroll)
      .map((item) => ({
        id: item.id,
        kind: item.kind,
        title: item.title,
        amount: toFixed2(m(item.amount)),
        isNet: item.isNet,
        category: item.category,
        includeInPayroll: item.includeInPayroll,
      })),
    slip: slip ? serializeSlip(slip) : null,
    nextId: neighbours[index + 1]?.id ?? null,
  };
}

// ---------------------------------------------------------------------------
// Toplu Puantaj Girişi (DİA PER2100)
// ---------------------------------------------------------------------------

const MARITAL_LABELS: Record<string, string> = { SINGLE: "Bekar", MARRIED: "Evli" };
export const INSURANCE_LABELS: Record<string, string> = {
  SIGORTALI: "Sigortalı",
  EMEKLI: "Emekli (SGDP)",
  CIRAK: "Çırak (MESEM)",
  STAJYER: "Stajyer (3308)",
  YABANCI: "Yabancı",
  KISMI: "Kısmi süreli",
};
const DISABILITY_LABELS = ["Sağlam", "1. derece", "2. derece", "3. derece"];

function isEmployedOn(date: string, start: string | null, leave: string | null, isActive: boolean) {
  if (!start) return isActive;
  return start <= date && (!leave || leave >= date);
}

/** Toplu Puantaj Girişi: personel listesi ve ay sayaçları */
export async function getBulkScreen(year: number, month: number) {
  const period = await ensurePeriod(year, month);
  const total = monthDays(year, month);
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const last = `${year}-${String(month).padStart(2, "0")}-${String(total).padStart(2, "0")}`;

  const users = await prisma.user.findMany({
    where: { OR: [{ isActive: true }, { payrollWageCard: { isNot: null } }] },
    select: {
      ...personSelect,
      profile: { select: { ...personSelect.profile.select, maritalStatus: true, gender: true } },
      payrollWageCard: true,
      payrollPersonnelCard: {
        select: {
          departmentCode: true,
          groupCode: true,
          specialCode: true,
          spouseWorking: true,
          childrenCount: true,
          accountCode: true,
          agencyAccount: true,
          insuranceGroup: true,
          applyDisabilityDeduction: true,
        },
      },
      payrollTimesheets: { where: { periodId: period.id }, select: { id: true } },
      payrollSlips: { select: { period: { select: { year: true, month: true } } } },
    },
  });

  // Son 6 ayın sigortalı sayısı (prim günü olan bordrolar)
  const sixMonths = Array.from({ length: 6 }, (_, index) => {
    const value = year * 12 + (month - 1) - (index + 1);
    return { year: Math.floor(value / 12), month: (value % 12) + 1 };
  });
  const insuredCounts = await Promise.all(
    sixMonths.map((item) =>
      prisma.payrollSlip.count({ where: { premiumDays: { gt: 0 }, period: { year: item.year, month: item.month } } }),
    ),
  );
  const monthsWithData = insuredCounts.filter((count) => count > 0);
  const sixMonthAverage = monthsWithData.length
    ? Math.round(monthsWithData.reduce((sum, count) => sum + count, 0) / monthsWithData.length)
    : 0;

  const people = users
    .map((user) => {
      const base = person(user);
      const card = user.payrollWageCard;
      const lastSlip = user.payrollSlips
        .map((slip) => slip.period)
        .sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month))[0];
      const method: Method = card?.paymentMethod ?? "GROSS";
      return {
        ...base,
        department: [...new Set(user.teamMemberships.map(({ team }) => team.name))].join(", ") || null,
        status: base.leaveDate && base.leaveDate < first ? "Ayrıldı (P)" : "Çalışıyor (A)",
        hasCard: Boolean(card?.isActive),
        wage: card ? toFixed2(cardWage(card)) : "0.00",
        method,
        disability: DISABILITY_LABELS[card?.disabilityDegree ?? 0] ?? "Sağlam",
        lawNo: card && card.treasuryDiscount !== "NONE" ? "05510" : "",
        bes: Boolean(card?.besEnrolled),
        maritalStatus: user.profile?.maritalStatus ? MARITAL_LABELS[user.profile.maritalStatus] : null,
        gender: user.profile?.gender === "FEMALE" ? "Kadın" : user.profile?.gender === "MALE" ? "Erkek" : null,
        departmentCode: user.payrollPersonnelCard?.departmentCode ?? null,
        groupCode: user.payrollPersonnelCard?.groupCode ?? null,
        specialCode: user.payrollPersonnelCard?.specialCode ?? null,
        spouseWorking: user.payrollPersonnelCard ? user.payrollPersonnelCard.spouseWorking : null,
        childrenCount: user.payrollPersonnelCard?.childrenCount ?? 0,
        accountCode: user.payrollPersonnelCard?.accountCode ?? null,
        agencyAccount: user.payrollPersonnelCard?.agencyAccount ?? null,
        insuranceGroup: INSURANCE_LABELS[user.payrollPersonnelCard?.insuranceGroup ?? "SIGORTALI"] ?? "Sigortalı",
        lastPayroll: lastSlip
          ? `${String(monthDays(lastSlip.year, lastSlip.month)).padStart(2, "0")}.${String(lastSlip.month).padStart(2, "0")}.${lastSlip.year}`
          : null,
        timesheetId: user.payrollTimesheets[0]?.id ?? null,
      };
    })
    .sort((a, b) => a.id - b.id);

  const employedAt = (date: string) =>
    people.filter((item) => isEmployedOn(date, item.startDate, item.leaveDate, item.isActive)).length;

  return {
    period: { year, month, status: period.status },
    /** Personel Parametreleri (GENEL): gün ↔ saat çevirisi için günlük çalışma saati */
    dailyHours: timesheetSettingsOr(year, month).dailyHours,
    stats: {
      sixMonthAverage,
      monthStart: employedAt(first),
      joined: people.filter((item) => item.startDate && item.startDate >= first && item.startDate <= last).length,
      left: people.filter((item) => item.leaveDate && item.leaveDate >= first && item.leaveDate <= last).length,
      monthEnd: employedAt(last),
    },
    prepared: people.filter((item) => item.timesheetId).length,
    notPrepared: people.filter((item) => !item.timesheetId).length,
    people,
  };
}

type DayDefault = { mode: "system" | "value"; days: number };

export type BulkDefaults = {
  workedDays: DayDefault;
  weekendDays: DayDefault;
  holidayDays: DayDefault;
  annualLeaveDays: DayDefault;
  unpaidLeaveDays: DayDefault;
  sickDays: DayDefault;
  /** null: sistemden (ÇSYS, onaylı fazla mesai talepleri) */
  holidayWorkDays: number | null;
  weekendWorkMinutes: number | null;
  nightWorkMinutes: number | null;
  overtimeMinutes: number | null;
  overtime2Minutes: number | null;
  missingDayReason: string | null;
  /** 0 ya da boş: otomatik */
  premiumDays: number | null;
  shortWorkDays: number;
  remoteWorkDays: number;
  costCenter: string | null;
  projectCode: string | null;
  authCode: string | null;
  /** Sabit ve hareketli ek kazanç-kesinti-sosyal yardımları bordroya ekle */
  includeRecurring: boolean;
};

/** Puantajları Oluştur: seçilen kişilere öndeğerlerle puantaj fişi açar ve hesaplar */
export async function bulkCreateTimesheets(
  year: number,
  month: number,
  userIds: number[],
  defaults: BulkDefaults,
  overwrite: boolean,
  actorId: number,
) {
  const period = await openPeriod(year, month);
  const total = monthDays(year, month);
  const [cards, existing] = await Promise.all([
    prisma.payrollWageCard.findMany({
      where: { userId: { in: userIds } },
      include: { user: { select: { firstName: true, lastName: true } } },
    }),
    prisma.payrollTimesheet.findMany({ where: { periodId: period.id, userId: { in: userIds } }, select: { userId: true } }),
  ]);
  const cardOf = new Map(cards.map((card) => [card.userId, card]));
  const has = new Set(existing.map((row) => row.userId));
  const warnings: string[] = [];
  const targets: number[] = [];
  let skipped = 0;
  for (const userId of userIds) {
    const card = cardOf.get(userId);
    if (!card || !card.isActive) {
      skipped += 1;
      continue;
    }
    if (has.has(userId) && !overwrite) {
      skipped += 1;
      continue;
    }
    targets.push(userId);
  }
  const noCard = userIds.filter((id) => !cardOf.get(id)?.isActive).length;
  if (noCard) warnings.push(`${noCard} kişinin ücret kartı yok, puantajı oluşturulmadı.`);
  const already = userIds.filter((id) => has.has(id) && cardOf.get(id)?.isActive).length;
  if (already && !overwrite) warnings.push(`${already} kişinin bu ay puantajı zaten vardı, dokunulmadı.`);

  const dayKeys = ["workedDays", "weekendDays", "holidayDays", "annualLeaveDays", "unpaidLeaveDays", "sickDays"] as const;
  const usesValues =
    dayKeys.some((key) => defaults[key].mode === "value") ||
    [defaults.holidayWorkDays, defaults.weekendWorkMinutes, defaults.nightWorkMinutes, defaults.overtimeMinutes, defaults.overtime2Minutes]
      .some((value) => value !== null) ||
    Boolean(defaults.premiumDays);

  const customize = (values: TimesheetFigures) => {
    const next: TimesheetFigures & BulkExtraFields = { ...values };
    for (const key of dayKeys) if (defaults[key].mode === "value") next[key] = defaults[key].days;
    if (defaults.holidayWorkDays !== null) next.holidayWorkDays = defaults.holidayWorkDays;
    if (defaults.weekendWorkMinutes !== null) next.weekendWorkMinutes = defaults.weekendWorkMinutes;
    if (defaults.overtimeMinutes !== null) next.overtimeMinutes = defaults.overtimeMinutes;
    if (defaults.nightWorkMinutes !== null) next.nightWorkMinutes = defaults.nightWorkMinutes;
    if (defaults.overtime2Minutes !== null) next.overtime2Minutes = defaults.overtime2Minutes;
    next.premiumDays = defaults.premiumDays
      ? Math.min(30, defaults.premiumDays)
      : premiumDaysFor(total - next.outOfEmploymentDays, total, {
          sick: next.sickDays,
          unpaid: next.unpaidLeaveDays,
          absent: next.absentDays,
        });
    if (defaults.missingDayReason) next.missingDayReason = defaults.missingDayReason;
    next.shortWorkDays = defaults.shortWorkDays;
    next.remoteWorkDays = defaults.remoteWorkDays;
    next.costCenter = defaults.costCenter;
    next.projectCode = defaults.projectCode;
    next.authCode = defaults.authCode;
    return next;
  };

  const created = await writeGeneratedTimesheets(
    period.id,
    year,
    month,
    targets,
    actorId,
    customize,
    usesValues,
    defaults.includeRecurring,
  );
  const result = await recalculateUsers(year, month, targets);
  if (created > 0) await markDirty(period.id);
  return { created, skipped, warnings: [...warnings, ...result.warnings] };
}

/** Puantajları Sil: seçilen kişilerin bu aydaki fişlerini siler */
export async function bulkDeleteTimesheets(year: number, month: number, userIds: number[]) {
  const period = await ensurePeriod(year, month);
  const rows = await prisma.payrollTimesheet.findMany({
    where: { periodId: period.id, userId: { in: userIds } },
    select: { id: true },
  });
  if (rows.length === 0) return { deleted: 0 };
  return deleteTimesheets(rows.map((row) => row.id));
}

// ---------------------------------------------------------------------------
// Personel Puantaj Listesi (yıl ya da ay)
// ---------------------------------------------------------------------------

const SGK_STATUS_RANK: Record<string, number> = { SAVED: 1, SUBMITTED: 2, ACCRUED: 3 };

/**
 * Puantaj listesinin E sütunu: kişi o ay E-Bildirge (aylık prim ve hizmet belgesi) dosyasına alındı mı.
 * İptal belgeleri düşülür (Asıl + Ek − İptal). Durum, kişinin girdiği belgelerin en ilerisidir.
 */
async function sgkFiledStatus(year: number, month: number | null) {
  const docs = await prisma.payrollSgkDocument.findMany({
    where: { year, ...(month ? { month } : {}) },
    select: { month: true, documentType: true, status: true, rows: true },
    orderBy: { id: "asc" },
  });
  const days = new Map<string, number>();
  const status = new Map<string, string>();
  for (const doc of docs) {
    const sign = doc.documentType === "IPTAL" ? -1 : 1;
    for (const line of (doc.rows as unknown as Array<{ userId: number; days: number }>) ?? []) {
      const key = `${doc.month}|${line.userId}`;
      days.set(key, (days.get(key) ?? 0) + sign * Number(line.days ?? 0));
      if (sign > 0 && (SGK_STATUS_RANK[doc.status] ?? 0) > (SGK_STATUS_RANK[status.get(key) ?? ""] ?? 0)) {
        status.set(key, doc.status);
      }
    }
  }
  const result = new Map<string, { status: string }>();
  for (const [key, total] of days) if (total > 0) result.set(key, { status: status.get(key) ?? "SAVED" });
  return result;
}

export async function listPuantajFisleri(year: number, month: number | null) {
  const periods = await prisma.payrollPeriod.findMany({
    where: { year, ...(month ? { month } : {}) },
  });
  const periodIds = periods.map((period) => period.id);
  const [sheets, slips, companies, adjustments] = await Promise.all([
    prisma.payrollTimesheet.findMany({ where: { periodId: { in: periodIds } }, include: timesheetInclude }),
    prisma.payrollSlip.findMany({
      where: { periodId: { in: periodIds } },
      include: { user: { select: personSelect } },
    }),
    prisma.groupCompany.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.payrollAdjustment.findMany({
      where: { periodId: { in: periodIds } },
      select: { periodId: true, userId: true, kind: true, title: true, amount: true },
    }),
  ]);
  // Yemek yardımı: D sekmesindeki (vergisiz) ve B sekmesindeki (vergili) "yemek" kalemleri
  const mealOf = new Map<string, { exempt: Money; taxable: Money }>();
  for (const item of adjustments) {
    if (!/yemek/i.test(item.title)) continue;
    const key = `${item.periodId}|${item.userId}`;
    const current = mealOf.get(key) ?? { exempt: ZERO, taxable: ZERO };
    if (item.kind === "NET_EARNING") current.exempt += m(item.amount);
    if (item.kind === "GROSS_EARNING") current.taxable += m(item.amount);
    mealOf.set(key, current);
  }
  const slipOf = new Map(slips.map((slip) => [`${slip.periodId}|${slip.userId}`, slip]));
  const monthOf = new Map(periods.map((period) => [period.id, period.month]));
  const sgkOf = await sgkFiledStatus(year, month);

  const rows = sheets
    .map((sheet) => {
      const key = `${sheet.periodId}|${sheet.userId}`;
      const slip = slipOf.get(key);
      const meal = mealOf.get(key) ?? { exempt: ZERO, taxable: ZERO };
      const health = m(sheet.employerHealthInsurance);
      const extras = {
        mealExempt: toFixed2(meal.exempt),
        mealTaxable: toFixed2(meal.taxable),
        healthInsurance: toFixed2(health),
        // GVK 63/3: ücretin %15'ine kadar istisna (yıllık asgari ücret sınırı ayrıca izlenmeli)
        healthInsuranceExempt: toFixed2(
          slip
            ? min(health, round2(mul(m(slip.grossEarnings), money(getPayrollParams(year, sheet.period.month).exemptions?.employerHealthInsuranceGvPercent ?? "15") / 100n)))
            : ZERO,
        ),
      };
      const sgk = sgkOf.get(`${monthOf.get(sheet.periodId)}|${sheet.userId}`) ?? null;
      if (!slip) return { timesheet: serializeTimesheet(sheet), slip: null, extras, sgk };
      // DİA'daki "G.V. Matrahı": asgari ücretin (gün oranında) matrahı düşülmüş kısım
      const exemptBase = ratio(minimumWageTaxBase(getPayrollParams(year, sheet.period.month)), slip.premiumDays, 30);
      const taxBaseAboveMinimum = toFixed2(max(ZERO, m(slip.incomeTaxBase) - exemptBase));
      return { timesheet: serializeTimesheet(sheet), slip: { ...serializeSlip(slip), taxBaseAboveMinimum }, extras, sgk };
    })
    .sort(
      (a, b) =>
        b.timesheet.month - a.timesheet.month || b.timesheet.person.id - a.timesheet.person.id,
    );

  const branches = [...new Set(rows.map((row) => row.timesheet.person.branch).filter((name): name is string => Boolean(name)))]
    .sort((a, b) => a.localeCompare(b, "tr"));

  return {
    year,
    month,
    periods: periods.map((period) => ({ month: period.month, status: period.status })),
    companies,
    branches,
    rows,
  };
}

// ---------------------------------------------------------------------------
// Ek ödeme / kesinti
// ---------------------------------------------------------------------------

export async function listAdjustments(year: number, month: number) {
  const period = await ensurePeriod(year, month);
  const rows = await prisma.payrollAdjustment.findMany({
    where: { periodId: period.id },
    include: { user: { select: personSelect }, createdBy: { select: { firstName: true, lastName: true } } },
    orderBy: { createdAt: "asc" },
  });
  return {
    periodStatus: period.status,
    adjustments: rows.map((row) => ({
      id: row.id,
      person: person(row.user),
      kind: row.kind,
      title: row.title,
      amount: toFixed2(m(row.amount)),
      note: row.note,
      createdAt: row.createdAt,
      createdBy: row.createdBy ? `${row.createdBy.firstName} ${row.createdBy.lastName}` : null,
    })),
  };
}

export type AdjustmentInput = {
  year: number;
  month: number;
  userIds: number[];
  kind: "GROSS_EARNING" | "NET_EARNING" | "NET_DEDUCTION";
  title: string;
  amount: string;
  note: string | null;
};

/** Aynı kalemi birden çok kişiye ekler (toplu ek ödeme) */
export async function createAdjustments(input: AdjustmentInput, actorId: number) {
  const period = await openPeriod(input.year, input.month);
  const userIds = [...new Set(input.userIds)];
  const found = await prisma.user.count({ where: { id: { in: userIds } } });
  if (found !== userIds.length) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  await prisma.payrollAdjustment.createMany({
    data: userIds.map((userId) => ({
      periodId: period.id,
      userId,
      kind: input.kind,
      title: input.title,
      amount: input.amount,
      unitAmount: input.amount,
      note: input.note,
      ...adjustmentMeta(input.kind),
      date: new Date(Date.UTC(input.year, input.month - 1, 1)),
      createdById: actorId,
    })),
  });
  await recalculateUsers(input.year, input.month, userIds);
  await markDirty(period.id);
  return listAdjustments(input.year, input.month);
}

export async function deleteAdjustment(id: number) {
  const row = await prisma.payrollAdjustment.findUnique({ where: { id }, include: { period: true } });
  if (!row) notFound("Kayıt bulunamadı.", "PAYROLL_ADJUSTMENT_NOT_FOUND");
  await periodOfRecord(row.periodId);
  await prisma.payrollAdjustment.delete({ where: { id } });
  await recalculateUsers(row.period.year, row.period.month, [row.userId]);
  await markDirty(row.periodId);
}

// ---------------------------------------------------------------------------
// Bordro hesabı
// ---------------------------------------------------------------------------

type SheetForPay = {
  premiumDays: number;
  overtimeMinutes: number;
  overtime2Minutes: number;
  nightWorkMinutes: number;
  weekendWorkMinutes: number;
  holidayWorkDays: number;
  employerPaidSickDays: number;
  /** Rapor günü (işverenin ödeyeceği gün parametreden bulunurken) */
  sickDays?: unknown;
  /** Fiilen çalışılan gün (yemek yardımı muafiyeti) */
  workedDays?: number;
  lateDeductionMinutes: number;
};

/** Puantaj ve aylık brütten (ya da net'ten brüte bulunan karşılığından) ek brüt kalemler */
export function extraItems(monthlyGross: Money, sheet: SheetForPay, params: PayrollYearParams) {
  const t = timesheetSettings(params);
  // Saat ücreti = aylık brüt / (gün × saat); dakika × katsayı (×10000) / (gün × saat×100 × 60 × 100)
  const minuteDivisor = t.monthDays * t.hours100 * 60 * 100;
  const at = (minutes: number, factor: number) => round2(ratio(monthlyGross, minutes * factor, minuteDivisor));
  const overtimePay = at(sheet.overtimeMinutes, t.overtime1);
  const overtime2Pay = at(sheet.overtime2Minutes, t.overtime2);
  const nightWorkPay = at(sheet.nightWorkMinutes, t.night);
  const weekendPay = at(sheet.weekendWorkMinutes, t.weekendExtra);
  const holidayPay = round2(ratio(monthlyGross, sheet.holidayWorkDays * t.holidayExtra, t.monthDays * 10_000));
  // Puantajda girilmemişse Personel Parametreleri → "İşverenin ödeyeceği istirahat günü" (rapor günü kadar)
  const paidSickDays =
    sheet.employerPaidSickDays > 0
      ? sheet.employerPaidSickDays
      : Math.min(params.exemptions?.employerPaidSickDays ?? 0, Math.floor(Number(String(sheet.sickDays ?? 0)) || 0));
  const employerSickPay = round2(ratio(monthlyGross, paidSickDays, t.monthDays));
  const lateDeduction = at(sheet.lateDeductionMinutes, 10_000);
  return { overtimePay, overtime2Pay, nightWorkPay, weekendPay, holidayPay, employerSickPay, lateDeduction };
}

/** Eski adıyla: brüt'ten nete kalemler (testler ve geriye uyum için) */
export function grossItems(monthlyGross: Money, sheet: SheetForPay, grossAdjustments: Money, params: PayrollYearParams) {
  const baseSalary = proratedSalary(monthlyGross, sheet.premiumDays);
  const extra = extraItems(monthlyGross, sheet, params);
  const grossEarnings = max(
    ZERO,
    baseSalary + extra.overtimePay + extra.overtime2Pay + extra.nightWorkPay + extra.weekendPay +
      extra.holidayPay + extra.employerSickPay - extra.lateDeduction + grossAdjustments,
  );
  return { baseSalary, ...extra, grossEarnings };
}

/** Ücret kartı + Personel Kartı'ndaki sigorta grubundan "emekli mi" (SGDP) */
type CardForPay = NonNullable<Awaited<ReturnType<typeof prisma.payrollWageCard.findUnique>>> & {
  sgdp?: boolean;
  /** Personel Parametreleri'nde kişiye uyan tanım için firma / şube / departman */
  paramsScope?: ParameterScope;
  trainee?: boolean;
  /** SGK teşvik kanunu (Ücret Kartı → kanun no) */
  incentive?: string | null;
  /** Personel Kartı'ndaki engellilik bilgileri */
  disability?: DisabilityInfo;
  /** Personel Kartı → çocuk sayısı (çocuk yardımı SGK muafiyeti, en çok 2 çocuk) */
  childrenCount?: number;
  /** Özlük bilgilerindeki çocukların doğum tarihleri (0-6 yaş GV muafiyeti) */
  childBirthDates?: (Date | null)[];
};

/** Muafiyeti Personel Parametreleri'nden gelen yardımlar: işlem kodu ya da adından */
export type AidKind = "MEAL" | "CHILD" | "FAMILY" | "KRES";
export function aidKindOf(row: { code?: string | null; title: string }): AidKind | null {
  if (row.code === "71" || /yemek/i.test(row.title)) return "MEAL";
  if (row.code === "76" || /kreş|kres|gündüz bakım/i.test(row.title)) return "KRES";
  if (row.code === "73" || /çocuk|cocuk/i.test(row.title)) return "CHILD";
  if (row.code === "74" || /aile/i.test(row.title)) return "FAMILY";
  return null;
}

/** Çocuk bilgisi: kaç çocuk ve bunların kaçı ay başında 6 yaşını doldurmamış */
export type ChildInfo = { count: number; underSix: number };

/** Personel Kartı'ndaki çocuk sayısı ve özlük bilgilerindeki çocuk doğum tarihlerinden */
export function childInfoOf(childrenCount: number, birthDates: (Date | null)[], year: number, month: number): ChildInfo {
  const monthStart = Date.UTC(year, month - 1, 1);
  const sixYearsAgo = Date.UTC(year - 6, month - 1, 1);
  const underSix = birthDates.filter((d) => d && d.getTime() > sixYearsAgo && d.getTime() <= monthStart + 31 * 86400000).length;
  const count = Math.max(childrenCount, birthDates.length);
  return { count, underSix: Math.min(underSix, count) };
}

/**
 * Yardımın (nete eklenen, vergisiz kabul edilen kalem) muafiyet sınırları
 * (Personel Parametreleri → Sosyal Yardım). Sınırı aşan kısım brüte girer:
 * - Yemek (GVK 23/8, SGK SSİY 80): SGK / GV / DV günlük muafiyet × fiilen çalışılan gün
 * - Çocuk: SGK aylık muafiyet (asgari ücretin %2'si) × en çok 2 çocuk; GV muafiyeti
 *   0-6 yaş ve 6 yaş üstü için ayrı tutar, en çok 2 çocuk (önce 0-6 yaş); DV'ye tabi
 * - Aile: SGK aylık muafiyet; GV ve DV'ye tabi (GV muafiyeti yalnız kamu)
 * - Kreş / gündüz bakımevi (GVK 23/1-16): bedel doğrudan kreşe ödenirse SGK'ya tabi
 *   değil; GV muafiyeti çocuk başı aylık tutar × 0-6 yaş çocuk sayısı; DV'ye tabi
 * Dönen tutarlar brüte eklenen ve matrahlardan düşülecek kısımlardır.
 */
export function aidExemptions(
  aids: { kind: AidKind; amount: Money }[],
  params: PayrollYearParams,
  mealDays: number,
  children: ChildInfo | number,
) {
  const e = params.exemptions;
  const child = typeof children === "number" ? { count: children, underSix: 0 } : children;
  const total = (kind: AidKind) => aids.filter((a) => a.kind === kind).reduce((t, a) => t + a.amount, ZERO);
  const meal = total("MEAL");
  const childAid = total("CHILD");
  const family = total("FAMILY");
  const kres = total("KRES");
  const gross = meal + childAid + family + kres;
  if (!e) return { gross, sgkExcluded: gross, taxExcluded: gross, stampExcluded: gross };
  const days = Math.max(0, mealDays);
  const daily = (value: string) => ratio(money(value), days, 1);
  const eligible = Math.min(2, Math.max(0, child.count));
  const young = Math.min(child.underSix, eligible);
  let sgkExcluded = ZERO;
  let taxExcluded = ZERO;
  let stampExcluded = ZERO;
  // Yemek
  sgkExcluded += min(meal, daily(e.mealSgkDaily));
  taxExcluded += min(meal, daily(e.mealGvDaily));
  stampExcluded += min(meal, daily(e.mealDvDaily));
  // Çocuk
  sgkExcluded += min(childAid, ratio(money(e.childSgkMonthly), eligible, 1));
  taxExcluded += min(childAid, ratio(money(e.childGvUnderSix), young, 1) + ratio(money(e.childGvMonthly), eligible - young, 1));
  // Aile
  sgkExcluded += min(family, money(e.familySgkMonthly));
  // Kreş: doğrudan kreşe ödenen bedel prime tabi değil
  sgkExcluded += kres;
  // Kreş okul öncesi: 0-6 yaş çocuk sayısı (doğum tarihi hiç girilmemişse çocuk sayısı, en az 1)
  const kresChildren = child.underSix > 0 ? child.underSix : Math.max(1, child.count);
  taxExcluded += min(kres, ratio(money(e.kresGvMonthly), kresChildren, 1));
  return { gross, sgkExcluded, taxExcluded, stampExcluded };
}

type DisabilityInfo = {
  /** "Sakatlık indirimi uygulansın mı?" */
  apply: boolean;
  /** Rapordaki oran (%); varsa derece buradan */
  rate: number | null;
  /** Süreli raporun bitişi (boş: süresiz) */
  reportUntil: Date | null;
  dependentDegree: number;
};

/** Çalışma gücü kaybı oranından engellilik derecesi (GVK md. 31): ≥80 1., 60–79 2., 40–59 3. */
export function disabilityDegreeOf(rate: number | null | undefined): 0 | 1 | 2 | 3 {
  if (rate == null) return 0;
  if (rate >= 80) return 1;
  if (rate >= 60) return 2;
  if (rate >= 40) return 3;
  return 0;
}

/**
 * Ayın engellilik indirimi dereceleri. Derece rapordaki orandan, oran yoksa
 * Ücret Kartı'ndaki dereceden. "İndirim uygulansın mı" hayırsa ya da süreli
 * rapor ay başından önce bittiyse kendi indirimi uygulanmaz.
 */
export function disabilityDegrees(
  wageDegree: number,
  info: DisabilityInfo | undefined,
  year: number,
  month: number,
): { own: 0 | 1 | 2 | 3; dependent: 0 | 1 | 2 | 3 } {
  const clamp = (value: number) => Math.min(3, Math.max(0, value)) as 0 | 1 | 2 | 3;
  if (info && !info.apply) return { own: 0, dependent: 0 };
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const expired = Boolean(info?.reportUntil && info.reportUntil < monthStart);
  const own = expired ? 0 : info?.rate != null ? disabilityDegreeOf(info.rate) : clamp(wageDegree);
  return { own, dependent: clamp(info?.dependentDegree ?? 0) };
}

/**
 * Kişi bu ay engelli sayılır mı (indirim seçeneğinden bağımsız): oran ya da Ücret
 * Kartı derecesi var ve süreli raporu ay başından önce bitmemiş. 14857 teşviki ve
 * fazla mesai uyarısı buna bakar.
 */
export function isDisabledInMonth(wageDegree: number, info: DisabilityInfo | undefined, year: number, month: number) {
  const degree = info?.rate != null ? disabilityDegreeOf(info.rate) : Math.min(3, Math.max(0, wageDegree));
  if (degree === 0) return false;
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  return !(info?.reportUntil && info.reportUntil < monthStart);
}

/** 14857 (engelli) teşviki yalnız raporu geçerli engelliye; rapor bitince / engelli değilse uygulanmaz */
export function incentiveFor(code: string | null | undefined, disabled: boolean) {
  if (!code) return null;
  return code === "14857" && !disabled ? null : code;
}

/**
 * Personel Kartı'ndaki sigorta grubundan hesaba giren durum:
 * "Emekli (SGDP)" → sgdp, "Çırak" ve "Stajyer" (3308 sayılı Kanun) → trainee
 */
async function insuranceFlags(userIds: number[]) {
  const [rows, sgkPeople, children] = await Promise.all([
    prisma.payrollPersonnelCard.findMany({
      where: { userId: { in: userIds } },
      select: {
        userId: true,
        insuranceGroup: true,
        applyDisabilityDeduction: true,
        disabilityRate: true,
        disabilityReportUntil: true,
        dependentDisabilityDegree: true,
        childrenCount: true,
      },
    }),
    // SGK teşvik kanunu (Ücret Kartı / E-Bildirge → Personel SGK Bilgileri)
    prisma.payrollSgkPerson.findMany({
      where: { userId: { in: userIds }, kanunNo: { not: null } },
      select: { userId: true, kanunNo: true },
    }),
    // Özlük bilgilerindeki çocuklar (0-6 yaş çocuk yardımı GV muafiyeti)
    prisma.dependent.findMany({
      where: { userId: { in: userIds }, relation: "CHILD" },
      select: { userId: true, birthDate: true },
    }),
  ]);
  const cardOf = new Map(rows.map((row) => [row.userId, row]));
  const kanunOf = new Map(sgkPeople.map((row) => [row.userId, row.kanunNo]));
  const birthDatesOf = new Map<number, (Date | null)[]>();
  for (const child of children) birthDatesOf.set(child.userId, [...(birthDatesOf.get(child.userId) ?? []), child.birthDate]);
  return (userId: number) => {
    const card = cardOf.get(userId);
    const group = card?.insuranceGroup;
    return {
      sgdp: group === "EMEKLI",
      trainee: group === "CIRAK" || group === "STAJYER",
      incentive: kanunOf.get(userId) ?? null,
      childrenCount: card?.childrenCount ?? 0,
      childBirthDates: birthDatesOf.get(userId) ?? [],
      disability: card
        ? {
            apply: card.applyDisabilityDeduction,
            rate: card.disabilityRate,
            reportUntil: card.disabilityReportUntil,
            dependentDegree: card.dependentDisabilityDegree,
          }
        : undefined,
    };
  };
}
type SheetRow = NonNullable<Awaited<ReturnType<typeof prisma.payrollTimesheet.findUnique>>>;
type AdjustmentRow = Awaited<ReturnType<typeof prisma.payrollAdjustment.findMany>>[number];

function engineOptions(card: CardForPay, year: number, month: number) {
  const degrees = disabilityDegrees(card.disabilityDegree, card.disability, year, month);
  return {
    besEnrolled: card.besEnrolled,
    disabilityDegree: degrees.own,
    dependentDisabilityDegree: degrees.dependent,
    treasuryDiscount: (card.treasuryDiscount === "NONE"
      ? "none"
      : card.treasuryDiscount === "MANUFACTURING"
        ? "manufacturing"
        : "standard") as "none" | "standard" | "manufacturing",
    sgdp: card.sgdp === true,
    trainee: card.trainee === true,
    incentive: incentiveFor(card.incentive, isDisabledInMonth(card.disabilityDegree, card.disability, year, month)),
  };
}

/** Bir kişinin bir ayının bordro satırı (veritabanına yazmaz) */
function computeSlip(
  year: number,
  month: number,
  card: CardForPay,
  sheet: SheetRow,
  adjustments: AdjustmentRow[],
  cumulativeBefore: Money,
  /** İcra/nafaka: (net, kesilebilecek tutar) → dosya başına kesinti */
  garnish?: (net: Money, available: Money) => { garnishmentId: number; amount: Money }[],
) {
  const method: Method = sheet.paymentMethod ?? card.paymentMethod;
  const wage = sheet.wageAmount ? m(sheet.wageAmount) : cardWage(card);
  const active = adjustments.filter((row) => row.includeInPayroll !== false);
  // Tutarı boş, birimi (gün/saat) girilmiş fiş: ücretten hesaplanır (aşağıda aylık brüt bulununca)
  let unitBase: Money = ZERO;
  // Kişiye uyan Personel Parametresi (firma / şube / departman; yoksa GENEL)
  const params = getPayrollParams(year, month, card.paramsScope);
  const unitSettings = timesheetSettings(params);
  const amountOf = (row: AdjustmentRow) => {
    const amount = m(row.amount);
    if (amount > ZERO || !row.quantity) return amount;
    const qty = Number(row.quantity.toFixed(2));
    // Günlük ücret = aylık / ay gün sayısı; saat ücreti = aylık / (gün × günlük saat) (Personel Parametreleri)
    if (row.paymentUnit === "GUN") return round2(ratio(unitBase, Math.round(qty * 100), unitSettings.monthDays * 100));
    if (row.paymentUnit === "SAAT") {
      return round2(ratio(unitBase, Math.round(qty * 100), unitSettings.monthDays * unitSettings.hours100));
    }
    return amount;
  };
  const sum = (kind: string) =>
    active.filter((row) => row.kind === kind).reduce((total, row) => total + amountOf(row), ZERO);
  const base = {
    year,
    month,
    premiumDays: sheet.premiumDays,
    cumulativeTaxBaseBefore: cumulativeBefore,
    ...engineOptions(card, year, month),
    params,
  };

  // Esas ücret ve saatlik ücrete esas aylık brüt
  let baseSalary: Money;
  let monthlyGross: Money;
  if (method === "NET") {
    const target = round2(ratio(wage, sheet.premiumDays, 30));
    baseSalary = sheet.premiumDays > 0 ? solveGrossForNet(target, base).grossEarnings : ZERO;
    monthlyGross = sheet.premiumDays > 0 ? round2(ratio(baseSalary, 30, sheet.premiumDays)) : ZERO;
  } else {
    monthlyGross = wage;
    baseSalary = proratedSalary(wage, sheet.premiumDays);
  }
  unitBase = monthlyGross;
  const grossDeductions = sum("GROSS_DEDUCTION");
  let grossAdjustments = sum("GROSS_EARNING") - grossDeductions;
  const netGrossUp = sum("NET_GROSSUP_EARNING");

  const extra = extraItems(monthlyGross, sheet, base.params);
  // Yemek / çocuk / aile yardımı: muafiyet tutarına kadar vergisiz, aşan kısım SGK ve vergiye tabi
  const aidRows = active.filter((row) => row.kind === "NET_EARNING" && aidKindOf(row));
  const aid = aidExemptions(
    aidRows.map((row) => ({ kind: aidKindOf(row)!, amount: amountOf(row) })),
    params,
    // Yemek muafiyeti fiilen çalışılan gün üzerinden (puantajda yoksa prim günü)
    sheet.workedDays && sheet.workedDays > 0 ? sheet.workedDays : sheet.premiumDays,
    childInfoOf(card.childrenCount ?? 0, card.childBirthDates ?? [], year, month),
  );
  const exclusions = { sgkExcluded: aid.sgkExcluded, taxExcluded: aid.taxExcluded, stampExcluded: aid.stampExcluded };
  const grossWithout = max(
    ZERO,
    baseSalary + extra.overtimePay + extra.overtime2Pay + extra.nightWorkPay + extra.weekendPay +
      extra.holidayPay + extra.employerSickPay - extra.lateDeduction + grossAdjustments,
  );
  let result = calculateMonthlyPayroll({ ...base, ...exclusions, grossEarnings: grossWithout + aid.gross });
  if (netGrossUp > ZERO) {
    // Net ek kazanç (DİA "Net"): kişinin eline net tutar kadar fazla geçecek brüt bulunur
    result = solveGrossForNet(result.netBeforeBes + netGrossUp, { ...base, ...exclusions });
    grossAdjustments += result.grossEarnings - grossWithout - aid.gross;
  }
  // Yardımlar brütte (ek kazançlarla birlikte gösterilir); net yardım sütununda yalnız diğer vergisiz kalemler kalır
  grossAdjustments += aid.gross;
  const netEarnings = sum("NET_EARNING") - aidRows.reduce((t, row) => t + amountOf(row), ZERO);
  const fisDeductions = sum("NET_DEDUCTION");
  const garnishments = garnish ? garnish(result.netBeforeBes, result.netPay + netEarnings - fisDeductions) : [];
  const garnishmentDeduction = garnishments.reduce((total, line) => total + line.amount, ZERO);
  const netDeductions = fisDeductions + garnishmentDeduction;
  const payable = result.netPay + netEarnings - netDeductions;

  const s = toFixed2;
  return {
    payableNegative: payable < ZERO,
    garnishments,
    data: {
      monthlyGross: s(monthlyGross),
      paymentMethod: method,
      premiumDays: result.premiumDays,
      baseSalary: s(baseSalary),
      overtimePay: s(extra.overtimePay),
      overtime2Pay: s(extra.overtime2Pay),
      nightWorkPay: s(extra.nightWorkPay),
      employerSickPay: s(extra.employerSickPay),
      weekendPay: s(extra.weekendPay),
      holidayPay: s(extra.holidayPay),
      lateDeduction: s(extra.lateDeduction),
      grossAdjustments: s(grossAdjustments),
      grossEarnings: s(result.grossEarnings),
      sgkBase: s(result.sgkBase),
      employeeSgk: s(result.employeeSgk),
      employeeUnemployment: s(result.employeeUnemployment),
      disabilityDeduction: s(result.disabilityDeduction),
      incomeTaxBase: s(result.incomeTaxBase),
      cumulativeTaxBaseBefore: s(cumulativeBefore),
      cumulativeTaxBaseAfter: s(result.cumulativeTaxBaseAfter),
      incomeTaxCalculated: s(result.incomeTaxCalculated),
      minimumWageIncomeTaxExemption: s(result.minimumWageIncomeTaxExemption),
      incomeTaxPayable: s(result.incomeTaxPayable),
      stampTaxCalculated: s(result.stampTaxCalculated),
      minimumWageStampExemption: s(result.minimumWageStampExemption),
      stampTaxPayable: s(result.stampTaxPayable),
      netBeforeBes: s(result.netBeforeBes),
      besDeduction: s(result.besDeduction),
      netPay: s(result.netPay),
      netEarnings: s(netEarnings),
      netDeductions: s(netDeductions),
      garnishmentDeduction: s(garnishmentDeduction),
      payable: s(payable),
      employerSgk: s(result.employerSgk),
      employerUnemployment: s(result.employerUnemployment),
      treasuryDiscount: s(result.treasuryDiscount),
      incentiveCode: result.incentiveCode,
      incentiveDiscount: s(result.incentiveDiscount),
      employerCost: s(result.employerCost),
    },
  };
}

/**
 * İcra/nafaka dosyaları ve kalan borçları. Kalan = toplam − önceki kesilen −
 * yeniden hesaplanmayacak aylarda (kapalı dönemler, başka yıllar, önceki aylar)
 * kesilenler. excludePeriodId verilirse o ayın kesintisi de sayılmaz (önizleme).
 */
async function loadGarnishments(userIds: number[], year: number, fromMonth: number, excludePeriodId?: number) {
  const rows = await prisma.payrollGarnishment.findMany({
    where: { userId: { in: userIds } },
    include: { deductions: { include: { period: { select: { year: true, month: true, status: true } } } } },
  });
  const files = new Map<number, GarnishmentFile[]>();
  const remaining = new Map<number, Money>();
  for (const row of rows) {
    const counted = row.deductions.filter((d) =>
      excludePeriodId !== undefined
        ? d.periodId !== excludePeriodId
        : !(d.period.year === year && d.period.month >= fromMonth && d.period.status !== "CLOSED"),
    );
    const done = m(row.previouslyPaid) + counted.reduce((total, d) => total + m(d.amount), ZERO);
    remaining.set(row.id, max(ZERO, m(row.totalAmount) - done));
    const list = files.get(row.userId) ?? [];
    list.push({
      id: row.id,
      type: row.type,
      sequence: row.sequence,
      date: row.date,
      endDate: row.isClosed ? (row.endDate ?? row.updatedAt) : row.endDate,
      monthlyAmount: m(row.monthlyAmount),
      ratio: row.ratio,
    });
    files.set(row.userId, list);
  }
  return { files, remaining };
}

/**
 * Kişilerin verilen aydan yıl sonuna kadar puantaj fişi olan aylarını sırayla
 * hesaplar. Kapalı dönemlere dokunmaz (kapalı ayın matrahı sonrakine devreder).
 * Ücret kartı olmayan ya da pasif kartlı kişinin bordrosu silinir.
 */
export async function recalculateUsers(year: number, fromMonth: number, userIds: number[]) {
  const warnings: string[] = [];
  if (userIds.length === 0 || fromMonth > 12) return { calculated: 0, warnings };

  const [cards, periods, sheets, adjustments, previousSlips] = await Promise.all([
    prisma.payrollWageCard.findMany({
      where: { userId: { in: userIds } },
      include: { user: { select: { firstName: true, lastName: true } } },
    }),
    prisma.payrollPeriod.findMany({ where: { year, month: { gte: fromMonth } }, orderBy: { month: "asc" } }),
    prisma.payrollTimesheet.findMany({ where: { userId: { in: userIds }, period: { year, month: { gte: fromMonth } } } }),
    prisma.payrollAdjustment.findMany({ where: { userId: { in: userIds }, period: { year, month: { gte: fromMonth } } } }),
    prisma.payrollSlip.findMany({
      where: { userId: { in: userIds }, period: { year, month: { lt: fromMonth } } },
      select: { userId: true, cumulativeTaxBaseAfter: true, period: { select: { month: true } } },
    }),
  ]);
  const [flagsOf, scopes] = await Promise.all([insuranceFlags(userIds), parameterScopes(userIds)]);
  const cardOf = new Map(
    cards.map((card) => [card.userId, { ...card, ...flagsOf(card.userId), paramsScope: scopes.get(card.userId) }]),
  );
  const garnish = await loadGarnishments(userIds, year, fromMonth);
  const cumulative = new Map<number, { month: number; value: Money }>();
  for (const slip of previousSlips) {
    const current = cumulative.get(slip.userId);
    if (!current || slip.period.month > current.month) {
      cumulative.set(slip.userId, { month: slip.period.month, value: m(slip.cumulativeTaxBaseAfter) });
    }
  }

  const writes: Prisma.PrismaPromise<unknown>[] = [];
  let calculated = 0;
  for (const period of periods) {
    for (const userId of userIds) {
      const card = cardOf.get(userId);
      const sheet = sheets.find((row) => row.periodId === period.id && row.userId === userId);
      if (period.status !== "CLOSED") {
        writes.push(prisma.payrollGarnishmentDeduction.deleteMany({ where: { periodId: period.id, userId } }));
      }
      if (!sheet) continue;
      const key = { periodId_userId: { periodId: period.id, userId } };

      if (period.status === "CLOSED") {
        // Kapalı ayın kayıtlı matrahı aynen devreder
        const closedSlip = await prisma.payrollSlip.findUnique({ where: key, select: { cumulativeTaxBaseAfter: true } });
        if (closedSlip) cumulative.set(userId, { month: period.month, value: m(closedSlip.cumulativeTaxBaseAfter) });
        continue;
      }
      if (!card || !card.isActive) {
        writes.push(prisma.payrollSlip.deleteMany({ where: { periodId: period.id, userId } }));
        if (card) warnings.push(`${card.user.firstName} ${card.user.lastName}: ücret kartı pasif, bordro hesaplanmadı.`);
        continue;
      }

      const opening =
        card.openingYear === year && (card.openingMonth ?? 0) < period.month ? m(card.openingTaxBase) : ZERO;
      const before = cumulative.get(userId)?.value ?? opening;
      const own = adjustments.filter((row) => row.periodId === period.id && row.userId === userId);
      const { data, payableNegative, garnishments } = computeSlip(
        year,
        period.month,
        card,
        sheet,
        own,
        before,
        (net, available) => garnishmentLines(garnish.files.get(userId) ?? [], garnish.remaining, year, period.month, net, available),
      );
      for (const line of garnishments) {
        garnish.remaining.set(line.garnishmentId, (garnish.remaining.get(line.garnishmentId) ?? ZERO) - line.amount);
      }
      if (garnishments.length) {
        writes.push(
          prisma.payrollGarnishmentDeduction.createMany({
            data: garnishments.map((line) => ({
              garnishmentId: line.garnishmentId,
              periodId: period.id,
              userId,
              amount: toFixed2(line.amount),
            })),
          }),
        );
      }
      if (payableNegative) warnings.push(`${card.user.firstName} ${card.user.lastName}: kesintiler neti aşıyor.`);

      cumulative.set(userId, { month: period.month, value: money(data.cumulativeTaxBaseAfter) });
      writes.push(
        prisma.payrollSlip.upsert({
          where: key,
          create: { periodId: period.id, userId, ...data },
          update: { ...data, calculatedAt: new Date() },
        }),
      );
      calculated += 1;
    }
  }
  await prisma.$transaction(writes);
  return { calculated, warnings };
}

/**
 * Puantaj kartında "Hesapla": kartta girilenlerle kaydetmeden hesaplar.
 * Kümülatif matrah, aynı yılın bir önceki bordrosundan (yoksa devreden matrahtan).
 */
export async function previewTimesheet(id: number, input: TimesheetInput) {
  const row = await prisma.payrollTimesheet.findUnique({ where: { id }, include: { period: true } });
  if (!row) notFound("Puantaj bulunamadı.", "PAYROLL_TIMESHEET_NOT_FOUND");
  const wageCard = await prisma.payrollWageCard.findUnique({ where: { userId: row.userId } });
  if (!wageCard) badRequest("Bu kişinin ücret kartı yok.", "PAYROLL_NO_WAGE_CARD");
  const card = {
    ...wageCard,
    ...(await insuranceFlags([row.userId]))(row.userId),
    paramsScope: (await parameterScopes([row.userId])).get(row.userId),
  };
  const { year, month } = row.period;
  const total = monthDays(year, month);
  const previous = await prisma.payrollSlip.findFirst({
    where: { userId: row.userId, period: { year, month: { lt: month } } },
    orderBy: { period: { month: "desc" } },
    select: { cumulativeTaxBaseAfter: true },
  });
  const opening = card.openingYear === year && (card.openingMonth ?? 0) < month ? m(card.openingTaxBase) : ZERO;
  const before = previous ? m(previous.cumulativeTaxBaseAfter) : opening;

  const sheet: SheetRow = {
    ...row,
    wageAmount: (input.wageAmount ? { toFixed: () => input.wageAmount! } : row.wageAmount) as SheetRow["wageAmount"],
    paymentMethod: input.paymentMethod ?? row.paymentMethod,
    premiumDays:
      input.premiumDays ??
      premiumDaysFor(total - input.outOfEmploymentDays, total, {
        sick: input.sickDays,
        unpaid: input.unpaidLeaveDays,
        absent: input.absentDays,
      }),
    overtimeMinutes: input.overtimeMinutes,
    overtime2Minutes: input.overtime2Minutes ?? row.overtime2Minutes,
    nightWorkMinutes: input.nightWorkMinutes ?? row.nightWorkMinutes,
    weekendWorkMinutes: input.weekendWorkMinutes,
    holidayWorkDays: input.holidayWorkDays,
    employerPaidSickDays: input.employerPaidSickDays ?? row.employerPaidSickDays,
    lateDeductionMinutes: input.lateDeductionMinutes,
  };
  const stored = await prisma.payrollAdjustment.findMany({ where: { periodId: row.periodId, userId: row.userId } });
  const adjustments: AdjustmentRow[] = input.adjustments
    ? [
        // Kart sekmelerinde görünmeyen fişler (net ek kazanç, brüt kesinti, bordroya aktarılmayan) aynen kalır
        ...stored.filter((item) => !(CARD_KINDS as readonly string[]).includes(item.kind) || !item.includeInPayroll),
        ...input.adjustments.map((line, index) => ({
          ...(stored[0] ?? ({} as AdjustmentRow)),
          id: -index - 1,
          periodId: row.periodId,
          userId: row.userId,
          kind: line.kind,
          title: line.title,
          amount: { toFixed: () => line.amount } as AdjustmentRow["amount"],
          note: line.note,
          quantity: null,
          paymentUnit: "AY",
          includeInPayroll: true,
          recurringId: null,
          createdById: null,
          createdAt: new Date(),
        })),
      ]
    : stored;

  const garnish = await loadGarnishments([row.userId], year, month, row.periodId);
  const { data, payableNegative } = computeSlip(year, month, card, sheet, adjustments, before, (net, available) =>
    garnishmentLines(garnish.files.get(row.userId) ?? [], garnish.remaining, year, month, net, available),
  );
  return { result: data, warnings: payableNegative ? ["Kesintiler neti aşıyor."] : [] };
}

/** Bütün dönemi hesaplar (Bordrolama İşlemleri → Hesapla) */
export async function calculatePeriod(year: number, month: number) {
  const period = await openPeriod(year, month);
  const [cards, sheets] = await Promise.all([
    prisma.payrollWageCard.findMany({
      where: { isActive: true },
      include: { user: { select: { firstName: true, lastName: true } } },
    }),
    prisma.payrollTimesheet.findMany({ where: { periodId: period.id }, select: { userId: true, status: true } }),
  ]);
  const warnings: string[] = [];
  const sheetOf = new Map(sheets.map((sheet) => [sheet.userId, sheet]));
  for (const card of cards) {
    const name = `${card.user.firstName} ${card.user.lastName}`;
    const sheet = sheetOf.get(card.userId);
    if (!sheet) warnings.push(`${name}: puantaj fişi yok, bordro hesaplanmadı.`);
    else if (sheet.status !== "APPROVED") warnings.push(`${name}: puantaj onaylanmadı.`);
  }

  const result = await recalculateUsers(year, month, sheets.map((sheet) => sheet.userId));
  await prisma.payrollPeriod.update({
    where: { id: period.id },
    data: { status: "CALCULATED", calculatedAt: new Date() },
  });
  return {
    calculated: result.calculated,
    warnings: [...warnings, ...result.warnings],
    summary: await getPeriodSummary(year, month),
  };
}

/** Seçilen fişleri hesaplar (Diğer → Hesapla) */
export async function calculateTimesheets(ids: number[]) {
  const rows = await prisma.payrollTimesheet.findMany({ where: { id: { in: ids } }, include: { period: true } });
  let calculated = 0;
  const warnings: string[] = [];
  const groups = new Map<string, { year: number; month: number; userIds: number[] }>();
  for (const row of rows) {
    const key = `${row.period.year}-${row.period.month}`;
    const group = groups.get(key) ?? { year: row.period.year, month: row.period.month, userIds: [] };
    group.userIds.push(row.userId);
    groups.set(key, group);
  }
  for (const group of [...groups.values()].sort((a, b) => a.month - b.month)) {
    const result = await recalculateUsers(group.year, group.month, group.userIds);
    calculated += result.calculated;
    warnings.push(...result.warnings);
  }
  return { calculated, warnings: [...new Set(warnings)] };
}

// ---------------------------------------------------------------------------
// Bordro listesi ve detay
// ---------------------------------------------------------------------------

const MONEY_FIELDS = [
  "monthlyGross",
  "baseSalary",
  "overtimePay",
  "overtime2Pay",
  "nightWorkPay",
  "employerSickPay",
  "weekendPay",
  "holidayPay",
  "lateDeduction",
  "grossAdjustments",
  "grossEarnings",
  "sgkBase",
  "employeeSgk",
  "employeeUnemployment",
  "disabilityDeduction",
  "incomeTaxBase",
  "cumulativeTaxBaseBefore",
  "cumulativeTaxBaseAfter",
  "incomeTaxCalculated",
  "minimumWageIncomeTaxExemption",
  "incomeTaxPayable",
  "stampTaxCalculated",
  "minimumWageStampExemption",
  "stampTaxPayable",
  "netBeforeBes",
  "besDeduction",
  "netPay",
  "netEarnings",
  "netDeductions",
  "garnishmentDeduction",
  "payable",
  "employerSgk",
  "employerUnemployment",
  "treasuryDiscount",
  "incentiveDiscount",
  "employerCost",
] as const;

type SlipRow = Prisma.PayrollSlipGetPayload<{ include: { user: { select: typeof personSelect } } }>;

function serializeSlip(row: SlipRow) {
  const amounts = Object.fromEntries(MONEY_FIELDS.map((field) => [field, toFixed2(m(row[field]))])) as Record<
    (typeof MONEY_FIELDS)[number],
    string
  >;
  return {
    id: row.id,
    person: person(row.user),
    premiumDays: row.premiumDays,
    paymentMethod: row.paymentMethod,
    calculatedAt: row.calculatedAt,
    bankExportId: row.bankExportId,
    /** Bankadan gelen sonuç: PAID ödendi, RETURNED döndü (boş: gönderildi ya da listede değil) */
    paymentStatus: row.paymentStatus,
    /** Muhasebe fişine alındıysa (Personel Puantaj Listesi "M") */
    accountingExportedAt: row.accountingExportedAt,
    // Emekli (SGDP): matrah var ama işsizlik primi yok
    sgdp: m(row.sgkBase) > ZERO && m(row.employeeUnemployment) === ZERO && m(row.employeeSgk) > ZERO,
    // Çırak / stajyer: kazanç var ama SGK matrahı yok
    trainee: m(row.sgkBase) === ZERO && m(row.grossEarnings) > ZERO,
    /** SGK teşvik kanunu (06111 / 14857); yoksa null */
    incentiveCode: row.incentiveCode,
    ...amounts,
  };
}

export async function listSlips(year: number, month: number) {
  const period = await ensurePeriod(year, month);
  const rows = await prisma.payrollSlip.findMany({
    where: { periodId: period.id },
    include: { user: { select: personSelect } },
  });
  const slips = rows.map(serializeSlip).sort((a, b) => byName(a.person, b.person));
  const total = (field: (typeof MONEY_FIELDS)[number]) =>
    toFixed2(slips.reduce((sum, slip) => sum + money(slip[field]), ZERO));
  return {
    period: { id: period.id, year, month, status: period.status, calculatedAt: period.calculatedAt },
    slips,
    totals: {
      grossEarnings: total("grossEarnings"),
      employeeSgk: total("employeeSgk"),
      employeeUnemployment: total("employeeUnemployment"),
      incomeTaxPayable: total("incomeTaxPayable"),
      stampTaxPayable: total("stampTaxPayable"),
      besDeduction: total("besDeduction"),
      netPay: total("netPay"),
      payable: total("payable"),
      employerCost: total("employerCost"),
    },
  };
}

export async function getSlip(id: number) {
  const [detail] = await getSlipDetails([id]);
  if (!detail) notFound("Bordro bulunamadı.", "PAYROLL_SLIP_NOT_FOUND");
  return detail;
}

/**
 * Ücret pusulası ve bordro için ayrıntılar (bir ya da birçok kişi).
 * - Bordroya aktarılmayan fişler pusulaya girmez; icra/nafaka kesintileri
 *   dosya bazında gelir.
 * - actorId verilirse (PDF bordro) TC kimlik no açılır ve her kişi için
 *   SensitiveAccessLog'a EXPORT yazılır; verilmezse TC gelmez.
 * - İşveren bilgileri: firma (İşyeri bilgileri) + kişinin SGK işyeri (şube).
 * - Ödeme tarihi: dönemde girilen; yoksa son banka dosyasının ödeme tarihi.
 */
export async function getSlipDetails(ids: number[], actorId?: number) {
  const rows = await prisma.payrollSlip.findMany({
    where: { id: { in: ids } },
    include: { user: { select: personSelect }, period: true },
  });
  if (rows.length === 0) return [];
  const pairs = rows.map((row) => ({ periodId: row.periodId, userId: row.userId }));
  const userIds = [...new Set(rows.map((row) => row.userId))];
  const periodIds = [...new Set(rows.map((row) => row.periodId))];
  const [sheets, adjustments, garnishments, profiles, cards, bankExports, resolveWorkplace] = await Promise.all([
    prisma.payrollTimesheet.findMany({ where: { OR: pairs }, include: timesheetInclude }),
    prisma.payrollAdjustment.findMany({ where: { OR: pairs, includeInPayroll: true }, orderBy: { createdAt: "asc" } }),
    prisma.payrollGarnishmentDeduction.findMany({
      where: { OR: pairs },
      include: { garnishment: { select: { type: true, fileNo: true } } },
      orderBy: { id: "asc" },
    }),
    prisma.personnelProfile.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, tcNoEnc: true, company: { select: { id: true, name: true } } },
    }),
    prisma.payrollPersonnelCard.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, sgkNumber: true, position: true, profession: true },
    }),
    prisma.payrollBankExport.findMany({
      where: { periodId: { in: periodIds } },
      select: { periodId: true, paymentDate: true },
      orderBy: { createdAt: "desc" },
    }),
    employerResolver(userIds),
  ]);

  const profileOf = new Map(profiles.map((row) => [row.userId, row]));
  const cardOf = new Map(cards.map((row) => [row.userId, row]));
  const tcOf = new Map<number, string | null>();
  if (actorId !== undefined) {
    for (const userId of userIds) tcOf.set(userId, decryptOrNull(profileOf.get(userId)?.tcNoEnc));
    const withTc = userIds.filter((userId) => tcOf.get(userId));
    if (withTc.length > 0) {
      await prisma.sensitiveAccessLog.createMany({
        data: withTc.map((userId) => ({ viewerId: actorId, targetUserId: userId, field: "TC_NO" as const, action: "EXPORT" as const })),
      });
    }
  }
  const day = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);

  const key = (periodId: number, userId: number) => `${periodId}:${userId}`;
  const order = new Map(ids.map((id, index) => [id, index]));
  return rows
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    .map((row) => {
      const k = key(row.periodId, row.userId);
      const sheet = sheets.find((item) => key(item.periodId, item.userId) === k);
      const card = cardOf.get(row.userId);
      const tcNo = tcOf.get(row.userId) ?? null;
      const bankDate = bankExports.find((item) => item.periodId === row.periodId)?.paymentDate;
      return {
        slip: serializeSlip(row),
        period: {
          year: row.period.year,
          month: row.period.month,
          status: row.period.status,
          paymentDate: day(row.period.paymentDate) ?? day(bankDate),
        },
        identity: {
          tcNo,
          // 2008'den beri SGK sicil no TC kimlik no ile aynıdır; kartta ayrıca girildiyse o
          sgkNo: card?.sgkNumber ?? tcNo,
          jobTitle: row.user.profile?.jobTitle?.nameTr ?? card?.position ?? card?.profession ?? null,
        },
        employer: resolveWorkplace(row.userId, profileOf.get(row.userId)?.company ?? null),
        timesheet: sheet ? serializeTimesheet(sheet) : null,
        adjustments: adjustments
          .filter((item) => key(item.periodId, item.userId) === k)
          .map((item) => ({
            id: item.id,
            kind: item.kind,
            title: item.title,
            amount: toFixed2(m(item.amount)),
            /** Gün/saat ile girilen fişte birim sayısı (tutar ücretten hesaplanır) */
            quantity: item.quantity ? item.quantity.toString() : null,
            paymentUnit: item.paymentUnit,
          })),
        garnishments: garnishments
          .filter((item) => key(item.periodId, item.userId) === k)
          .map((item) => ({ type: item.garnishment.type, fileNo: item.garnishment.fileNo, amount: toFixed2(m(item.amount)) })),
      };
    });
}

// ---------------------------------------------------------------------------
// Demo maaş farkı (bilgi): demo maaşla hesaplanacak net ile bordrodaki net
// arasındaki fark. Ödeme kararı alınırsa fark bir sonraki ayın bordrosuna ek
// ödeme olarak girer (vergisi orada kesilir); bu liste hiçbir şey yazmaz.
// ---------------------------------------------------------------------------

/**
 * Demo Maaş sayfası: ayın bordrosu olan herkes; demo maaşı girilenlerde demo neti ve fark.
 * Demo maaş Ücret Kartı'nda saklanır (Kıdem-İhbar da oradan okur) ama bu sayfadan girilir.
 */
export async function getDemoSalaryDifferences(year: number, month: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year, month } } });
  if (!period) return { year, month, rows: [], totals: { count: 0, bordroNet: "0.00", demoNet: "0.00", difference: "0.00" } };
  const slips = await prisma.payrollSlip.findMany({
    where: { periodId: period.id, user: { payrollWageCard: { isNot: null } } },
    select: {
      userId: true,
      premiumDays: true,
      cumulativeTaxBaseBefore: true,
      user: { select: { firstName: true, lastName: true, profile: { select: { company: { select: { name: true } } } } } },
    },
  });
  const userIds = slips.map((slip) => slip.userId);
  const cards = await prisma.payrollWageCard.findMany({ where: { userId: { in: userIds } } });
  const [flagsOf, scopes] = await Promise.all([insuranceFlags(userIds), parameterScopes(userIds)]);
  const cardOf = new Map(cards.map((card) => [card.userId, { ...card, ...flagsOf(card.userId), paramsScope: scopes.get(card.userId) }]));

  const rows = slips
    .map((slip) => {
      const card = cardOf.get(slip.userId)!;
      const params = getPayrollParams(year, month, card.paramsScope);
      const base = {
        year,
        month,
        premiumDays: slip.premiumDays,
        cumulativeTaxBaseBefore: m(slip.cumulativeTaxBaseBefore),
        ...engineOptions(card, year, month),
        params,
      };
      // Yalnız esas ücret karşılaştırılır (fazla mesai, ek ödeme ve kesintiler iki tarafta da aynı)
      // Netten brüte: aylık net ve demo maaş ikisi de net yazılır; fark doğrudan çıkarma (demo − aylık net)
      const netOf = (wage: Money) => {
        if (card.paymentMethod === "NET") return wage;
        if (slip.premiumDays <= 0) return ZERO;
        return calculateMonthlyPayroll({ ...base, grossEarnings: proratedSalary(wage, slip.premiumDays) }).netPay;
      };
      const bordroNet = netOf(cardWage(card));
      const demoNet = card.demoSalary != null ? netOf(m(card.demoSalary)) : null;
      return {
        userId: slip.userId,
        sicilNo: sicilNo(slip.userId),
        name: `${slip.user.firstName} ${slip.user.lastName}`,
        company: slip.user.profile?.company?.name ?? null,
        method: card.paymentMethod,
        premiumDays: slip.premiumDays,
        wage: toFixed2(cardWage(card)),
        demoSalary: card.demoSalary != null ? toFixed2(m(card.demoSalary)) : null,
        bordroNet,
        demoNet,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  // Toplamlar yalnız demo maaşı girilenlerden
  const withDemo = rows.filter((row) => row.demoNet !== null);
  const bordroTotal = withDemo.reduce((sum, row) => sum + row.bordroNet, ZERO);
  const demoTotal = withDemo.reduce((sum, row) => sum + (row.demoNet ?? ZERO), ZERO);
  return {
    year,
    month,
    rows: rows.map((row) => ({
      ...row,
      bordroNet: toFixed2(row.bordroNet),
      demoNet: row.demoNet !== null ? toFixed2(row.demoNet) : null,
      difference: row.demoNet !== null ? toFixed2(row.demoNet - row.bordroNet) : null,
    })),
    totals: { count: withDemo.length, bordroNet: toFixed2(bordroTotal), demoNet: toFixed2(demoTotal), difference: toFixed2(demoTotal - bordroTotal) },
  };
}

/** Demo Maaş sayfasından toplu kayıt: Ücret Kartı'ndaki demo maaş alanı (boş = silinir) */
export async function saveDemoSalaries(items: { userId: number; demoSalary: string | null }[], actorId: number) {
  const cards = await prisma.payrollWageCard.findMany({ where: { userId: { in: items.map((item) => item.userId) } }, select: { userId: true } });
  const known = new Set(cards.map((card) => card.userId));
  const missing = items.filter((item) => !known.has(item.userId));
  if (missing.length) badRequest("Ücret kartı olmayan personele demo maaş girilemez.", "PAYROLL_DEMO_NO_CARD");
  await prisma.$transaction(
    items.map((item) =>
      prisma.payrollWageCard.update({ where: { userId: item.userId }, data: { demoSalary: item.demoSalary, updatedById: actorId } }),
    ),
  );
  return { saved: items.length };
}

// ---------------------------------------------------------------------------
// Aylık puantaj cetveli (Personel Puantaj Listesi → Excel): ÇSYS'den gün gün kod
// ---------------------------------------------------------------------------

/**
 * Ayın puantaj fişi olan ve ÇSYS'de giriş-çıkışı izlenen kişiler (izlenmeyen /
 * boş olanlar hariç) için gün gün X / İ / Ü / R / T / RT / D kodları. Her
 * indirmede ÇSYS'den yeniden hesaplanır; fişlere ve bordroya bir şey yazmaz.
 */
export async function getTimesheetChart(year: number, month: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year, month } } });
  const sheets = period
    ? await prisma.payrollTimesheet.findMany({ where: { periodId: period.id }, select: { userId: true } })
    : [];
  const userIds = sheets.map((sheet) => sheet.userId);
  const [figures, users] = await Promise.all([
    computeTimesheets(year, month, userIds),
    prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, firstName: true, lastName: true, teamMemberships: { select: { team: { select: { name: true } } } } },
    }),
  ]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const rows = users
    .map((user) => ({ user, values: figures.get(user.id) }))
    .filter(({ values }) => values && !values.noAttendanceData && values.dayCodes?.some((code) => code !== ""))
    .map(({ user, values }) => ({
      userId: user.id,
      sicilNo: sicilNo(user.id),
      name: `${user.firstName} ${user.lastName}`,
      department: [...new Set(user.teamMemberships.map(({ team }) => team.name))].join(", ") || null,
      codes: values!.dayCodes!,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  return { year, month, daysInMonth, generatedAt: new Date().toISOString(), rows, skipped: userIds.length - rows.length };
}
