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
