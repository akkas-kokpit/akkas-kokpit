import { apiFetch } from "@/lib/api";

/**
 * Bordro hesaplama (backend: /payroll). Tutarlar kuruş kaybı olmasın diye
 * metin olarak gider ve gelir: "34000.00".
 */

export type TreasuryDiscount = "none" | "standard" | "manufacturing";

export type MonthlyPayrollRequest = {
  mode: "gross" | "net";
  amount: string;
  year: number;
  month: number;
  premiumDays: number;
  cumulativeTaxBaseBefore: string;
  besEnrolled: boolean;
  disabilityDegree: 0 | 1 | 2 | 3;
  treasuryDiscount: TreasuryDiscount;
};

export type MonthlyPayrollResult = {
  grossEarnings: string;
  premiumDays: number;
  sgkBase: string;
  employeeSgk: string;
  employeeUnemployment: string;
  disabilityDeduction: string;
  incomeTaxBase: string;
  cumulativeTaxBaseAfter: string;
  incomeTaxCalculated: string;
  minimumWageIncomeTaxExemption: string;
  incomeTaxPayable: string;
  stampTaxCalculated: string;
  minimumWageStampExemption: string;
  stampTaxPayable: string;
  netBeforeBes: string;
  besDeduction: string;
  netPay: string;
  employerSgk: string;
  employerUnemployment: string;
  treasuryDiscount: string;
  employerCost: string;
};

export type SeveranceRequest = {
  startDate: string;
  endDate: string;
  monthlyGross: string;
  otherPayments: string;
  cumulativeTaxBase: string;
  unpaidLeaveDays: number;
  includeSeverance: boolean;
  includeNotice: boolean;
};

export type SeveranceResult = {
  totalDays: number;
  years: number;
  months: number;
  days: number;
  severanceEligible: boolean;
  dressedWage: string;
  severanceBase: string;
  ceiling: string;
  severanceGross: string;
  severanceStampTax: string;
  severanceNet: string;
  noticeWeeks: number;
  noticeDays: number;
  noticeGross: string;
  noticeIncomeTax: string;
  noticeStampTax: string;
  noticeNet: string;
  totalNet: string;
};

export async function calculateMonthlyPayroll(body: MonthlyPayrollRequest) {
  const data = await apiFetch<{ result: MonthlyPayrollResult }>("/payroll/calculate", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return data.result;
}

export async function calculateSeverance(body: SeveranceRequest) {
  const data = await apiFetch<{ result: SeveranceResult }>("/payroll/severance", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return data.result;
}

/**
 * Kullanıcının yazdığı tutarı API biçimine çevirir: "34.000,50" → "34000.50".
 * Tek nokta ve en çok iki hane varsa ("34000.5") ondalık sayılır.
 * Geçersizse null.
 */
export function parseAmount(input: string): string | null {
  let text = input.replace(/\s|₺|TL/gi, "");
  if (!text) return null;
  if (text.includes(",")) {
    text = text.replace(/\./g, "").replace(",", ".");
  } else if (!/^\d+\.\d{1,2}$/.test(text)) {
    text = text.replace(/\./g, "");
  }
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(text)) return null;
  return text;
}

const tl = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "34000.5" → "34.000,50" */
export function formatAmount(value: string) {
  return tl.format(Number(value));
}

// ---------------------------------------------------------------------------
// Bordrolama (backend: /payroll, izin "payroll:manage")
// ---------------------------------------------------------------------------

export type PeriodStatus = "OPEN" | "CALCULATED" | "CLOSED";

export const PERIOD_STATUS_LABELS: Record<PeriodStatus, string> = {
  OPEN: "Açık",
  CALCULATED: "Hesaplandı",
  CLOSED: "Kapatıldı",
};

export const MONTH_NAMES = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

export type PayrollPerson = {
  id: number;
  firstName: string;
  lastName: string;
  isActive: boolean;
  company: string | null;
  jobTitle: string | null;
  startDate: string | null;
  leaveDate: string | null;
};

export type PeriodSummary = {
  period: {
    id: number;
    year: number;
    month: number;
    status: PeriodStatus;
    calculatedAt: string | null;
    closedAt: string | null;
  };
  counts: { wageCards: number; timesheets: number; approvedTimesheets: number; adjustments: number; slips: number };
  totals: { gross: string; payable: string; employerCost: string };
};

export type WageCard = {
  monthlyGross: string;
  besEnrolled: boolean;
  disabilityDegree: number;
  treasuryDiscount: "NONE" | "STANDARD" | "MANUFACTURING";
  openingTaxBase: string;
  openingYear: number | null;
  openingMonth: number | null;
  note: string | null;
  isActive: boolean;
  updatedAt: string;
};

export type WageCardRow = { person: PayrollPerson; card: WageCard | null };

export type WageCardInput = Omit<WageCard, "updatedAt">;

export type Timesheet = {
  id: number;
  person: PayrollPerson;
  status: "DRAFT" | "APPROVED";
  workedDays: number;
  weekendDays: number;
  holidayDays: number;
  annualLeaveDays: number;
  paidLeaveDays: number;
  sickDays: number;
  unpaidLeaveDays: number;
  absentDays: number;
  outOfEmploymentDays: number;
  premiumDays: number;
  overtimeMinutes: number;
  weekendWorkMinutes: number;
  holidayWorkDays: number;
  lateMinutes: number;
  lateDeductionMinutes: number;
  noAttendanceData: boolean;
  isManual: boolean;
  note: string | null;
  generatedAt: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
};

export type TimesheetInput = Pick<
  Timesheet,
  | "workedDays"
  | "weekendDays"
  | "holidayDays"
  | "annualLeaveDays"
  | "paidLeaveDays"
  | "sickDays"
  | "unpaidLeaveDays"
  | "absentDays"
  | "outOfEmploymentDays"
  | "overtimeMinutes"
  | "weekendWorkMinutes"
  | "holidayWorkDays"
  | "lateDeductionMinutes"
  | "note"
> & { premiumDays?: number };

export type AdjustmentKind = "GROSS_EARNING" | "NET_EARNING" | "NET_DEDUCTION";

export const ADJUSTMENT_KIND_LABELS: Record<AdjustmentKind, string> = {
  GROSS_EARNING: "Brüt ek ödeme (vergili)",
  NET_EARNING: "Net ek ödeme (vergisiz)",
  NET_DEDUCTION: "Kesinti (netten)",
};

export type Adjustment = {
  id: number;
  person: PayrollPerson;
  kind: AdjustmentKind;
  title: string;
  amount: string;
  note: string | null;
  createdAt: string;
  createdBy: string | null;
};

export type Slip = {
  id: number;
  person: PayrollPerson;
  premiumDays: number;
  calculatedAt: string;
  monthlyGross: string;
  baseSalary: string;
  overtimePay: string;
  weekendPay: string;
  holidayPay: string;
  lateDeduction: string;
  grossAdjustments: string;
  grossEarnings: string;
  sgkBase: string;
  employeeSgk: string;
  employeeUnemployment: string;
  disabilityDeduction: string;
  incomeTaxBase: string;
  cumulativeTaxBaseBefore: string;
  cumulativeTaxBaseAfter: string;
  incomeTaxCalculated: string;
  minimumWageIncomeTaxExemption: string;
  incomeTaxPayable: string;
  stampTaxCalculated: string;
  minimumWageStampExemption: string;
  stampTaxPayable: string;
  netBeforeBes: string;
  besDeduction: string;
  netPay: string;
  netEarnings: string;
  netDeductions: string;
  payable: string;
  employerSgk: string;
  employerUnemployment: string;
  treasuryDiscount: string;
  employerCost: string;
};

export type SlipTotals = Pick<
  Slip,
  | "grossEarnings"
  | "employeeSgk"
  | "employeeUnemployment"
  | "incomeTaxPayable"
  | "stampTaxPayable"
  | "besDeduction"
  | "netPay"
  | "payable"
  | "employerCost"
>;

export type SlipDetail = {
  slip: Slip;
  period: { year: number; month: number; status: PeriodStatus };
  timesheet: Timesheet | null;
  adjustments: { id: number; kind: AdjustmentKind; title: string; amount: string }[];
};

const q = (year: number, month: number) => `year=${year}&month=${month}`;
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });
const put = (body: unknown) => ({ method: "PUT", body: JSON.stringify(body) });

export const fetchPeriodSummary = (year: number, month: number) =>
  apiFetch<PeriodSummary>(`/payroll/period?${q(year, month)}`);

export const setPeriodClosed = (year: number, month: number, closed: boolean) =>
  apiFetch<PeriodSummary>("/payroll/period/close", post({ year, month, closed }));

export const fetchWageCards = () => apiFetch<{ cards: WageCardRow[] }>("/payroll/wage-cards").then((r) => r.cards);

export const saveWageCard = (userId: number, body: WageCardInput) =>
  apiFetch<{ card: WageCard }>(`/payroll/wage-cards/${userId}`, put(body)).then((r) => r.card);

export const fetchTimesheets = (year: number, month: number) =>
  apiFetch<{ periodStatus: PeriodStatus; timesheets: Timesheet[] }>(`/payroll/timesheets?${q(year, month)}`);

export const generateTimesheets = (year: number, month: number, overwrite: boolean) =>
  apiFetch<{ periodStatus: PeriodStatus; timesheets: Timesheet[]; generated: number; kept: number }>(
    "/payroll/timesheets/generate",
    post({ year, month, overwrite }),
  );

export const updateTimesheet = (id: number, body: TimesheetInput) =>
  apiFetch<{ timesheet: Timesheet }>(`/payroll/timesheets/${id}`, put(body)).then((r) => r.timesheet);

export const setTimesheetsApproved = (ids: number[], approved: boolean) =>
  apiFetch<{ updated: number }>("/payroll/timesheets/approval", post({ ids, approved }));

export const fetchAdjustments = (year: number, month: number) =>
  apiFetch<{ periodStatus: PeriodStatus; adjustments: Adjustment[] }>(`/payroll/adjustments?${q(year, month)}`);

export const createAdjustments = (body: {
  year: number;
  month: number;
  userIds: number[];
  kind: AdjustmentKind;
  title: string;
  amount: string;
  note: string | null;
}) => apiFetch<{ periodStatus: PeriodStatus; adjustments: Adjustment[] }>("/payroll/adjustments", post(body));

export const deleteAdjustment = (id: number) =>
  apiFetch<void>(`/payroll/adjustments/${id}`, { method: "DELETE" });

export const runPayroll = (year: number, month: number) =>
  apiFetch<{ calculated: number; warnings: string[]; summary: PeriodSummary }>("/payroll/run", post({ year, month }));

export const fetchSlips = (year: number, month: number) =>
  apiFetch<{
    period: { id: number; year: number; month: number; status: PeriodStatus; calculatedAt: string | null };
    slips: Slip[];
    totals: SlipTotals;
  }>(`/payroll/slips?${q(year, month)}`);

export const fetchSlip = (id: number) => apiFetch<SlipDetail>(`/payroll/slips/${id}`);

export function personName(person: Pick<PayrollPerson, "firstName" | "lastName">) {
  return `${person.firstName} ${person.lastName}`;
}

/** 615 → "10 sa 15 dk" */
export function formatMinutes(minutes: number) {
  if (!minutes) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h} sa ${m} dk` : h ? `${h} sa` : `${m} dk`;
}

/** 2.5 → "2,5" */
export function formatDays(value: number) {
  return value ? value.toLocaleString("tr-TR", { maximumFractionDigits: 1 }) : "—";
}
