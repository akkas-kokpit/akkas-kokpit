/**
 * Bordrolama: dönemler, ücret kartları, puantaj, ek ödeme/kesinti ve bordro
 * hesabı. Hesap motoru: payroll-engine.ts (saf fonksiyonlar).
 *
 * Bordro kalemleri:
 * - Esas ücret = aylık brüt × prim günü / 30
 * - Saatlik ücret = aylık brüt / 225
 * - Fazla mesai ve hafta tatili çalışması: saatlik × 1,5
 * - Resmi tatil çalışması: her gün için bir günlük ücret ilave
 * - Geç kalma kesintisi: saatlik × kesintiye esas dakika / 60 (brütten düşer)
 * - Brüt ek ödemeler brüte eklenir (SGK ve vergiye tabi)
 * - Vergisiz ek ödemeler nete eklenir, kesintiler netten düşer
 * - Kümülatif GV matrahı: aynı yıldaki bir önceki bordrodan; yoksa ücret
 *   kartındaki devreden matrahtan
 */

import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { max, money, ratio, round2, toFixed2, ZERO, type Money } from "./money.js";
import { calculateMonthlyPayroll, proratedSalary } from "./payroll-engine.js";
import { computeTimesheets, premiumDaysFor } from "./payroll-timesheet.service.js";

const MONTHLY_HOURS = 225;
const OVERTIME_NUMERATOR = 3; // 1,5 = 3 / 2
const OVERTIME_DENOMINATOR = 2;

type Decimalish = { toFixed(digits: number): string } | null | undefined;

function m(value: Decimalish): Money {
  return value ? money(value.toFixed(2)) : ZERO;
}

function days(value: Decimalish): number {
  return value ? Number(value.toFixed(1)) : 0;
}

function notFound(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code });
}

function conflict(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.CONFLICT, code });
}

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
  isActive: true,
  profile: {
    select: {
      officialStartDate: true,
      actualStartDate: true,
      leaveDate: true,
      company: { select: { name: true } },
      jobTitle: { select: { nameTr: true } },
    },
  },
} satisfies Prisma.UserSelect;

type PersonRow = Prisma.UserGetPayload<{ select: typeof personSelect }>;

function person(user: PersonRow) {
  const start = user.profile?.officialStartDate ?? user.profile?.actualStartDate ?? null;
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    isActive: user.isActive,
    company: user.profile?.company?.name ?? null,
    jobTitle: user.profile?.jobTitle?.nameTr ?? null,
    startDate: start ? start.toISOString().slice(0, 10) : null,
    leaveDate: user.profile?.leaveDate ? user.profile.leaveDate.toISOString().slice(0, 10) : null,
  };
}

function byName(a: { lastName: string; firstName: string }, b: { lastName: string; firstName: string }) {
  return `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "tr");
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

async function openPeriod(year: number, month: number) {
  const period = await ensurePeriod(year, month);
  if (period.status === "CLOSED") {
    conflict("Bu dönem kapatıldı. Değişiklik için önce dönemi yeniden açın.", "PAYROLL_PERIOD_CLOSED");
  }
  return period;
}

async function periodOfRecord(periodId: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { id: periodId } });
  if (!period) notFound("Dönem bulunamadı.", "PAYROLL_PERIOD_NOT_FOUND");
  if (period.status === "CLOSED") {
    conflict("Bu dönem kapatıldı. Değişiklik için önce dönemi yeniden açın.", "PAYROLL_PERIOD_CLOSED");
  }
  return period;
}

/**
 * Puantaj ya da ek ödeme değişince hesaplanmış bordro eskir: dönem yeniden
 * "Açık" olur, kapatmadan önce yeniden hesaplanması gerekir.
 */
async function markDirty(periodId: number) {
  await prisma.payrollPeriod.updateMany({
    where: { id: periodId, status: "CALCULATED" },
    data: { status: "OPEN" },
  });
}

/** Bordrolama ana sayfası: dönem durumu ve sayılar */
export async function getPeriodSummary(year: number, month: number) {
  const period = await ensurePeriod(year, month);
  const [cards, timesheets, approved, adjustments, slips] = await Promise.all([
    prisma.payrollWageCard.count({ where: { isActive: true, user: { isActive: true } } }),
    prisma.payrollTimesheet.count({ where: { periodId: period.id } }),
    prisma.payrollTimesheet.count({ where: { periodId: period.id, status: "APPROVED" } }),
    prisma.payrollAdjustment.count({ where: { periodId: period.id } }),
    prisma.payrollSlip.aggregate({
      where: { periodId: period.id },
      _count: true,
      _sum: { grossEarnings: true, payable: true, employerCost: true },
    }),
  ]);

  return {
    period: {
      id: period.id,
      year: period.year,
      month: period.month,
      status: period.status,
      calculatedAt: period.calculatedAt,
      closedAt: period.closedAt,
    },
    counts: { wageCards: cards, timesheets, approvedTimesheets: approved, adjustments, slips: slips._count },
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

function serializeCard(card: {
  monthlyGross: Decimalish;
  besEnrolled: boolean;
  disabilityDegree: number;
  treasuryDiscount: string;
  openingTaxBase: Decimalish;
  openingYear: number | null;
  openingMonth: number | null;
  note: string | null;
  isActive: boolean;
  updatedAt: Date;
}) {
  return {
    monthlyGross: toFixed2(m(card.monthlyGross)),
    besEnrolled: card.besEnrolled,
    disabilityDegree: card.disabilityDegree,
    treasuryDiscount: card.treasuryDiscount,
    openingTaxBase: toFixed2(m(card.openingTaxBase)),
    openingYear: card.openingYear,
    openingMonth: card.openingMonth,
    note: card.note,
    isActive: card.isActive,
    updatedAt: card.updatedAt,
  };
}

/** Aktif bütün kullanıcılar ve (varsa) ücret kartları */
export async function listWageCards() {
  const users = await prisma.user.findMany({
    where: { OR: [{ isActive: true }, { payrollWageCard: { isNot: null } }] },
    select: { ...personSelect, payrollWageCard: true },
  });
  return users
    .map((user) => ({
      person: person(user),
      card: user.payrollWageCard ? serializeCard(user.payrollWageCard) : null,
    }))
    .sort((a, b) => byName(a.person, b.person));
}

export type WageCardInput = {
  monthlyGross: string;
  besEnrolled: boolean;
  disabilityDegree: number;
  treasuryDiscount: "NONE" | "STANDARD" | "MANUFACTURING";
  openingTaxBase: string;
  openingYear: number | null;
  openingMonth: number | null;
  note: string | null;
  isActive: boolean;
};

export async function saveWageCard(userId: number, input: WageCardInput, actorId: number) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  const data = { ...input, updatedById: actorId };
  const card = await prisma.payrollWageCard.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
  return serializeCard(card);
}

// ---------------------------------------------------------------------------
// Puantaj
// ---------------------------------------------------------------------------

type TimesheetRow = Prisma.PayrollTimesheetGetPayload<{
  include: { user: { select: typeof personSelect }; approvedBy: { select: { firstName: true; lastName: true } } };
}>;

function serializeTimesheet(row: TimesheetRow) {
  return {
    id: row.id,
    person: person(row.user),
    status: row.status,
    workedDays: row.workedDays,
    weekendDays: row.weekendDays,
    holidayDays: row.holidayDays,
    annualLeaveDays: days(row.annualLeaveDays),
    paidLeaveDays: days(row.paidLeaveDays),
    sickDays: days(row.sickDays),
    unpaidLeaveDays: days(row.unpaidLeaveDays),
    absentDays: days(row.absentDays),
    outOfEmploymentDays: row.outOfEmploymentDays,
    premiumDays: row.premiumDays,
    overtimeMinutes: row.overtimeMinutes,
    weekendWorkMinutes: row.weekendWorkMinutes,
    holidayWorkDays: row.holidayWorkDays,
    lateMinutes: row.lateMinutes,
    lateDeductionMinutes: row.lateDeductionMinutes,
    noAttendanceData: row.noAttendanceData,
    isManual: row.isManual,
    note: row.note,
    generatedAt: row.generatedAt,
    approvedAt: row.approvedAt,
    approvedBy: row.approvedBy ? `${row.approvedBy.firstName} ${row.approvedBy.lastName}` : null,
  };
}

const timesheetInclude = {
  user: { select: personSelect },
  approvedBy: { select: { firstName: true, lastName: true } },
} as const;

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

/**
 * Ücret kartı olan aktif kişiler için puantajı ÇSYS'den üretir. Elle
 * değiştirilmiş ya da onaylanmış puantajlar korunur (overwrite=true ise yenilenir).
 */
export async function generateTimesheets(year: number, month: number, overwrite: boolean) {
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
  const figures = await computeTimesheets(year, month, userIds);
  const generatedAt = new Date();

  await prisma.$transaction(
    [...figures].map(([userId, values]) =>
      prisma.payrollTimesheet.upsert({
        where: { periodId_userId: { periodId: period.id, userId } },
        create: { periodId: period.id, userId, ...values, generatedAt },
        update: {
          ...values,
          generatedAt,
          isManual: false,
          status: "DRAFT",
          approvedAt: null,
          approvedById: null,
        },
      }),
    ),
  );

  if (figures.size > 0) await markDirty(period.id);
  return { generated: figures.size, kept: kept.size, ...(await listTimesheets(year, month)) };
}

export type TimesheetInput = {
  workedDays: number;
  weekendDays: number;
  holidayDays: number;
  annualLeaveDays: number;
  paidLeaveDays: number;
  sickDays: number;
  unpaidLeaveDays: number;
  absentDays: number;
  outOfEmploymentDays: number;
  premiumDays?: number;
  overtimeMinutes: number;
  weekendWorkMinutes: number;
  holidayWorkDays: number;
  lateDeductionMinutes: number;
  note: string | null;
};

export async function updateTimesheet(id: number, input: TimesheetInput) {
  const row = await prisma.payrollTimesheet.findUnique({ where: { id } });
  if (!row) notFound("Puantaj bulunamadı.", "PAYROLL_TIMESHEET_NOT_FOUND");
  const period = await periodOfRecord(row.periodId);
  const monthDays = new Date(Date.UTC(period.year, period.month, 0)).getUTCDate();
  const premiumDays =
    input.premiumDays ??
    premiumDaysFor(monthDays - input.outOfEmploymentDays, monthDays, {
      sick: input.sickDays,
      unpaid: input.unpaidLeaveDays,
      absent: input.absentDays,
    });

  const updated = await prisma.payrollTimesheet.update({
    where: { id },
    data: {
      workedDays: input.workedDays,
      weekendDays: input.weekendDays,
      holidayDays: input.holidayDays,
      annualLeaveDays: input.annualLeaveDays,
      paidLeaveDays: input.paidLeaveDays,
      sickDays: input.sickDays,
      unpaidLeaveDays: input.unpaidLeaveDays,
      absentDays: input.absentDays,
      outOfEmploymentDays: input.outOfEmploymentDays,
      premiumDays,
      overtimeMinutes: input.overtimeMinutes,
      weekendWorkMinutes: input.weekendWorkMinutes,
      holidayWorkDays: input.holidayWorkDays,
      lateDeductionMinutes: input.lateDeductionMinutes,
      note: input.note,
      isManual: true,
      status: "DRAFT",
      approvedAt: null,
      approvedById: null,
    },
    include: timesheetInclude,
  });
  await markDirty(period.id);
  return serializeTimesheet(updated);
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
  const found = await prisma.user.count({ where: { id: { in: input.userIds } } });
  if (found !== new Set(input.userIds).size) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  await prisma.payrollAdjustment.createMany({
    data: [...new Set(input.userIds)].map((userId) => ({
      periodId: period.id,
      userId,
      kind: input.kind,
      title: input.title,
      amount: input.amount,
      note: input.note,
      createdById: actorId,
    })),
  });
  await markDirty(period.id);
  return listAdjustments(input.year, input.month);
}

export async function deleteAdjustment(id: number) {
  const row = await prisma.payrollAdjustment.findUnique({ where: { id } });
  if (!row) notFound("Kayıt bulunamadı.", "PAYROLL_ADJUSTMENT_NOT_FOUND");
  await periodOfRecord(row.periodId);
  await prisma.payrollAdjustment.delete({ where: { id } });
  await markDirty(row.periodId);
}

// ---------------------------------------------------------------------------
// Bordro hesabı
// ---------------------------------------------------------------------------

/** Puantaj ve ücretten brüt kalemler */
export function grossItems(
  monthlyGross: Money,
  sheet: {
    premiumDays: number;
    overtimeMinutes: number;
    weekendWorkMinutes: number;
    holidayWorkDays: number;
    lateDeductionMinutes: number;
  },
  grossAdjustments: Money,
) {
  const overtimeDivisor = MONTHLY_HOURS * 60 * OVERTIME_DENOMINATOR;
  const baseSalary = proratedSalary(monthlyGross, sheet.premiumDays);
  const overtimePay = round2(ratio(monthlyGross, OVERTIME_NUMERATOR * sheet.overtimeMinutes, overtimeDivisor));
  const weekendPay = round2(ratio(monthlyGross, OVERTIME_NUMERATOR * sheet.weekendWorkMinutes, overtimeDivisor));
  const holidayPay = round2(ratio(monthlyGross, sheet.holidayWorkDays, 30));
  const lateDeduction = round2(ratio(monthlyGross, sheet.lateDeductionMinutes, MONTHLY_HOURS * 60));
  const grossEarnings = max(
    ZERO,
    baseSalary + overtimePay + weekendPay + holidayPay - lateDeduction + grossAdjustments,
  );
  return { baseSalary, overtimePay, weekendPay, holidayPay, lateDeduction, grossEarnings };
}

export async function calculatePeriod(year: number, month: number) {
  const period = await openPeriod(year, month);
  const [cards, sheets, adjustments, previousSlips] = await Promise.all([
    prisma.payrollWageCard.findMany({
      where: { isActive: true },
      include: { user: { select: { id: true, firstName: true, lastName: true } } },
    }),
    prisma.payrollTimesheet.findMany({ where: { periodId: period.id } }),
    prisma.payrollAdjustment.findMany({ where: { periodId: period.id } }),
    prisma.payrollSlip.findMany({
      where: { period: { year, month: { lt: month } } },
      select: { userId: true, cumulativeTaxBaseAfter: true, period: { select: { month: true } } },
    }),
  ]);

  const sheetOf = new Map(sheets.map((sheet) => [sheet.userId, sheet]));
  const lastCumulative = new Map<number, { month: number; value: Money }>();
  for (const slip of previousSlips) {
    const current = lastCumulative.get(slip.userId);
    if (!current || slip.period.month > current.month) {
      lastCumulative.set(slip.userId, { month: slip.period.month, value: m(slip.cumulativeTaxBaseAfter) });
    }
  }

  const warnings: string[] = [];
  const rows: Prisma.PayrollSlipCreateManyInput[] = [];

  for (const card of cards) {
    const name = `${card.user.firstName} ${card.user.lastName}`;
    const sheet = sheetOf.get(card.userId);
    if (!sheet) {
      warnings.push(`${name}: puantaj yok, bordro hesaplanmadı.`);
      continue;
    }
    if (sheet.status !== "APPROVED") warnings.push(`${name}: puantaj onaylanmadı.`);

    const own = adjustments.filter((row) => row.userId === card.userId);
    const sum = (kind: string) =>
      own.filter((row) => row.kind === kind).reduce((total, row) => total + m(row.amount), ZERO);
    const monthlyGross = m(card.monthlyGross);
    const items = grossItems(monthlyGross, sheet, sum("GROSS_EARNING"));

    const previous = lastCumulative.get(card.userId);
    const opening =
      card.openingYear === year && (card.openingMonth ?? 0) < month ? m(card.openingTaxBase) : ZERO;
    const cumulativeBefore = previous?.value ?? opening;

    const result = calculateMonthlyPayroll({
      year,
      month,
      grossEarnings: items.grossEarnings,
      premiumDays: sheet.premiumDays,
      cumulativeTaxBaseBefore: cumulativeBefore,
      besEnrolled: card.besEnrolled,
      disabilityDegree: Math.min(3, Math.max(0, card.disabilityDegree)) as 0 | 1 | 2 | 3,
      treasuryDiscount:
        card.treasuryDiscount === "NONE" ? "none" : card.treasuryDiscount === "MANUFACTURING" ? "manufacturing" : "standard",
    });
    const netEarnings = sum("NET_EARNING");
    const netDeductions = sum("NET_DEDUCTION");
    const payable = result.netPay + netEarnings - netDeductions;
    if (payable < ZERO) warnings.push(`${name}: kesintiler neti aşıyor.`);

    const s = toFixed2;
    rows.push({
      periodId: period.id,
      userId: card.userId,
      monthlyGross: s(monthlyGross),
      premiumDays: result.premiumDays,
      baseSalary: s(items.baseSalary),
      overtimePay: s(items.overtimePay),
      weekendPay: s(items.weekendPay),
      holidayPay: s(items.holidayPay),
      lateDeduction: s(items.lateDeduction),
      grossAdjustments: s(sum("GROSS_EARNING")),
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
      payable: s(payable),
      employerSgk: s(result.employerSgk),
      employerUnemployment: s(result.employerUnemployment),
      treasuryDiscount: s(result.treasuryDiscount),
      employerCost: s(result.employerCost),
    });
  }

  await prisma.$transaction([
    prisma.payrollSlip.deleteMany({ where: { periodId: period.id } }),
    prisma.payrollSlip.createMany({ data: rows }),
    prisma.payrollPeriod.update({
      where: { id: period.id },
      data: { status: "CALCULATED", calculatedAt: new Date() },
    }),
  ]);

  return { calculated: rows.length, warnings, summary: await getPeriodSummary(year, month) };
}

// ---------------------------------------------------------------------------
// Bordro listesi ve detay
// ---------------------------------------------------------------------------

const MONEY_FIELDS = [
  "monthlyGross",
  "baseSalary",
  "overtimePay",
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
  "payable",
  "employerSgk",
  "employerUnemployment",
  "treasuryDiscount",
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
    calculatedAt: row.calculatedAt,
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
  const row = await prisma.payrollSlip.findUnique({
    where: { id },
    include: { user: { select: personSelect }, period: true },
  });
  if (!row) notFound("Bordro bulunamadı.", "PAYROLL_SLIP_NOT_FOUND");
  const [sheet, adjustments] = await Promise.all([
    prisma.payrollTimesheet.findUnique({
      where: { periodId_userId: { periodId: row.periodId, userId: row.userId } },
      include: timesheetInclude,
    }),
    prisma.payrollAdjustment.findMany({
      where: { periodId: row.periodId, userId: row.userId },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  return {
    slip: serializeSlip(row),
    period: { year: row.period.year, month: row.period.month, status: row.period.status },
    timesheet: sheet ? serializeTimesheet(sheet) : null,
    adjustments: adjustments.map((item) => ({
      id: item.id,
      kind: item.kind,
      title: item.title,
      amount: toFixed2(m(item.amount)),
    })),
  };
}
