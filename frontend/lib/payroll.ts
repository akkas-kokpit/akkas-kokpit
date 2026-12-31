import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/auth-storage";

/** Bordro (backend: /payroll). Tutarlar kuruş kaybı olmasın diye metin olarak gider ve gelir: "34000.00". */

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

export type PaymentMethod = "GROSS" | "NET";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  GROSS: "Brüt'ten Nete (B)",
  NET: "Net'ten Brüte (N)",
};

export type PayrollPerson = {
  id: number;
  sicilNo: string;
  companyId: number | null;
  branch: string | null;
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
    /** Maaş ödeme tarihi (YYYY-AA-GG) */
    paymentDate: string | null;
  };
  counts: {
    wageCards: number;
    timesheets: number;
    approvedTimesheets: number;
    adjustments: number;
    slips: number;
    /** Banka maaş dosyasına girmiş bordro sayısı */
    bankExportedSlips: number;
    /** Ay için kaydedilmiş asıl e-bildirge belgesi */
    sgkDocuments: number;
    activeGarnishments: number;
    /** Ayla kesişen, onaylanmamış istirahat raporları */
    pendingReports: number;
    /** Bankadan dönen, yeniden ödenmeyi bekleyen maaşlar */
    returnedPayments?: number;
  };
  totals: { gross: string; payable: string; employerCost: string };
};

export type WageCard = {
  paymentMethod: PaymentMethod;
  monthlyNet: string | null;
  monthlyGross: string;
  besEnrolled: boolean;
  disabilityDegree: number;
  treasuryDiscount: "NONE" | "STANDARD" | "MANUFACTURING";
  openingTaxBase: string;
  openingYear: number | null;
  openingMonth: number | null;
  /** Demo maaş: yalnız bilgi; hiçbir hesaba girmez */
  demoSalary?: string | null;
  note: string | null;
  isActive: boolean;
  updatedAt: string;
};

export type WageCardRow = {
  person: PayrollPerson;
  card: WageCard | null;
  /** SGK kanun no (E-Bildirge "Personel SGK Bilgileri" ile aynı); null: hazine indiriminden */
  kanunNo?: string | null;
  /** Sigorta grubu (Personel Kartı ile aynı): SIGORTALI, EMEKLI, CIRAK, STAJYER, YABANCI, KISMI */
  insuranceGroup?: string;
};

/**
 * kanunNo: null = boş (hazine indiriminden 05510 / 00000); verilmezse değişmez.
 * insuranceGroup: Personel Kartı'na yazılır; verilmezse değişmez.
 */
export type WageCardInput = Omit<WageCard, "updatedAt"> & { kanunNo?: string | null; insuranceGroup?: string };

/** Sigorta grubu seçenekleri (Personel Kartı → Sigorta Grubu ile aynı) */
export const INSURANCE_GROUP_OPTIONS: [string, string][] = [
  ["SIGORTALI", "Sürekli (tüm sigorta kolları)"],
  ["KISMI", "Kısmi süreli"],
  ["EMEKLI", "Emekli (SGDP)"],
  ["CIRAK", "Çırak (MESEM)"],
  ["STAJYER", "Stajyer (3308)"],
  ["YABANCI", "Yabancı"],
];

export type Timesheet = {
  id: number;
  year: number;
  month: number;
  periodStatus: PeriodStatus;
  person: PayrollPerson;
  status: "DRAFT" | "APPROVED";
  wageAmount: string | null;
  paymentMethod: PaymentMethod | null;
  overtime2Minutes: number;
  nightWorkMinutes: number;
  employerPaidSickDays: number;
  missingDayReason: string | null;
  shortWorkDays: number;
  remoteWorkDays: number;
  employerHealthInsurance: string;
  costCenter: string | null;
  projectCode: string | null;
  authCode: string | null;
  createdAt: string;
  createdBy: string | null;
  updatedBy: string | null;
  updatedAt: string;
  workedDays: number;
  weekendDays: number;
  holidayDays: number;
  annualLeaveDays: number;
  paidLeaveDays: number;
  /** Ücretli izinlerin içinden engelli / süreğen hastalıklı çocuk izni */
  childCareLeaveDays: number;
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
> & {
  premiumDays?: number;
  childCareLeaveDays?: number;
  wageAmount?: string;
  paymentMethod?: PaymentMethod;
  overtime2Minutes?: number;
  nightWorkMinutes?: number;
  employerPaidSickDays?: number;
  missingDayReason?: string | null;
  shortWorkDays?: number;
  remoteWorkDays?: number;
  employerHealthInsurance?: string;
  costCenter?: string | null;
  projectCode?: string | null;
  authCode?: string | null;
  adjustments?: { id?: number | null; kind: AdjustmentKind; title: string; amount: string; note: string | null; recurringId?: number | null }[];
};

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
  /** Banka maaş ödeme listesine aktarıldıysa dosya numarası */
  bankExportId?: number | null;
  /** Emekli çalışan: SGK yerine SGDP kesildi (işçi %7,5, işveren %24,75) */
  sgdp?: boolean;
  /** Çırak / stajyer (3308): SGK primi yok */
  trainee?: boolean;
  /** Bankadan gelen sonuç: PAID ödendi, RETURNED döndü */
  paymentStatus?: "PAID" | "RETURNED" | null;
  /** Muhasebe fişine alındıysa */
  accountingExportedAt?: string | null;
  paymentMethod: PaymentMethod;
  overtime2Pay: string;
  nightWorkPay: string;
  employerSickPay: string;
  /** DİA'daki "G.V. Matrahı": asgari ücret matrahı düşülmüş kısım (yalnız listede) */
  taxBaseAboveMinimum?: string;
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
  /** İcra/nafaka kesintisi (netDeductions'a dahil) */
  garnishmentDeduction?: string;
  payable: string;
  employerSgk: string;
  employerUnemployment: string;
  treasuryDiscount: string;
  /** SGK teşvik indirimi (06111 / 14857); eski bordrolarda yok */
  incentiveDiscount?: string;
  incentiveCode?: string | null;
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

/** Bordroya yansıyan bütün kalem türleri (Ek Ödeme ve Kesinti Fişleri dahil) */
export type SlipAdjustmentKind = AdjustmentKind | "NET_GROSSUP_EARNING" | "GROSS_DEDUCTION";

/** Firma başına işveren bilgileri (Bordrolama › İşyeri bilgileri) */
export type WorkplaceInfo = {
  tradeName: string | null;
  taxOffice: string | null;
  taxNumber: string | null;
  address: string | null;
  /** Maaşların ödendiği banka ve firma hesabı IBAN'ı */
  bankName?: string | null;
  bankIban?: string | null;
  /** Banka maaş dosyası (Garanti BBVA): kurum kodu, ödeme şubesi, hesap no */
  bankCorporateCode?: string | null;
  bankBranchCode?: string | null;
  bankAccountNo?: string | null;
};

export type Workplace = WorkplaceInfo & {
  /** null: firması girilmemiş personel */
  companyId: number | null;
  companyName: string | null;
  /** Ücret kartı olan aktif personel sayısı */
  personCount: number;
};

export type SlipDetail = {
  slip: Slip;
  period: { year: number; month: number; status: PeriodStatus; paymentDate?: string | null };
  /** PDF bordro için: TC kimlik no, SGK sicil no, görevi */
  identity?: { tcNo: string | null; sgkNo: string | null; jobTitle: string | null };
  /** Firma bilgileri + kişinin SGK işyeri (şube; E-Bildirge › İşyerleri) */
  employer?: WorkplaceInfo & {
    companyName: string | null;
    /** SGK işyeri sicil no (26 hane); kişinin SGK işyeri belli değilse null */
    sgkWorkplaceNo: string | null;
    /** Şube (SGK işyeri) adı, ör. "OSGB · MERKEZ" */
    branchName: string | null;
    /** Bordroyu şubeye göre bölmek için */
    workplaceKey: string;
  };
  timesheet: Timesheet | null;
  adjustments: {
    id: number;
    kind: SlipAdjustmentKind;
    title: string;
    amount: string;
    /** Gün/saat ile girilen fişte birim sayısı */
    quantity?: string | null;
    paymentUnit?: string;
  }[];
  /** İcra/nafaka kesintileri, dosya bazında */
  garnishments?: { type: "ICRA" | "NAFAKA"; fileNo: string; amount: string }[];
};

const q = (year: number, month: number) => `year=${year}&month=${month}`;
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });
const put = (body: unknown) => ({ method: "PUT", body: JSON.stringify(body) });

export const fetchPeriodSummary = (year: number, month: number) =>
  apiFetch<PeriodSummary>(`/payroll/period?${q(year, month)}`);

export const setPeriodClosed = (year: number, month: number, closed: boolean) =>
  apiFetch<PeriodSummary>("/payroll/period/close", post({ year, month, closed }));

export const setPaymentDate = (year: number, month: number, paymentDate: string | null) =>
  apiFetch<PeriodSummary>("/payroll/period/payment-date", put({ year, month, paymentDate }));

export const fetchWorkplaces = () => apiFetch<{ workplaces: Workplace[] }>("/payroll/workplaces").then((r) => r.workplaces);
export const saveWorkplace = (body: WorkplaceInfo & { companyId: number | null }) =>
  apiFetch<{ workplaces: Workplace[] }>("/payroll/workplaces", put(body)).then((r) => r.workplaces);

export const fetchWageCards = () => apiFetch<{ cards: WageCardRow[] }>("/payroll/wage-cards").then((r) => r.cards);

/** Ücret Kartları ekranı: kartlar ve SGK kanun listesi */
export const fetchWageCardsWithKanun = () =>
  apiFetch<{ cards: WageCardRow[]; kanunlar: SgkOption[] }>("/payroll/wage-cards");

export const saveWageCard = (userId: number, body: WageCardInput) =>
  apiFetch<{ card: WageCard }>(`/payroll/wage-cards/${userId}`, put(body)).then((r) => r.card);

export const fetchTimesheets = (year: number, month: number) =>
  apiFetch<{ periodStatus: PeriodStatus; timesheets: Timesheet[] }>(`/payroll/timesheets?${q(year, month)}`);

export const generateTimesheets = (year: number, month: number, overwrite: boolean) =>
  apiFetch<{ periodStatus: PeriodStatus; timesheets: Timesheet[]; generated: number; kept: number }>(
    "/payroll/timesheets/generate",
    post({ year, month, overwrite }),
  );

export type TimesheetCard = {
  timesheet: Timesheet;
  /** Personel Kartı'ndaki sigorta grubu, ör. "Emekli (SGDP)" */
  insuranceGroup?: string;
  monthDays: number;
  dailyHours: number;
  monthlyHours: number;
  /** Personel Parametreleri: ücret gün sayısı ve katsayılar */
  rates?: { monthDays: number; overtime1: number; overtime2: number; night: number; weekend: number; holiday: number };
  /** Engelli / süreğen hastalıklı çocuk izni: bu yıl puantajlara giren gün ve hak */
  childCare?: { eligible: boolean; used: number; limit: number; remaining: number; warnings: string[] };
  /** Kişi bu ay engelli (raporu geçerli) */
  disabled?: boolean;
  wageCard: WageCard | null;
  adjustments: { id: number; kind: AdjustmentKind; title: string; amount: string; note: string | null; recurringId: number | null }[];
  /** Yalnız Ek Ödeme ve Kesinti Fişleri'nden düzenlenen kalemler (net ek kazanç, brüt kesinti, bordroya aktarılmayan) */
  otherAdjustments?: { id: number; kind: string; title: string; amount: string; isNet: boolean; category: FisCategory; includeInPayroll: boolean }[];
  slip: Slip | null;
  nextId: number | null;
};

/** Kaydet: fişi yazar ve hesaplar, güncel kartı döner */
export const updateTimesheet = (id: number, body: TimesheetInput) =>
  apiFetch<TimesheetCard>(`/payroll/timesheets/${id}`, put(body));

export type SlipPreview = Omit<Slip, "id" | "person" | "calculatedAt" | "taxBaseAboveMinimum">;

/** Hesapla: kaydetmeden hesaplar */
export const previewTimesheet = (id: number, body: TimesheetInput) =>
  apiFetch<{ result: SlipPreview; warnings: string[] }>(`/payroll/timesheets/${id}/preview`, post(body));

export const fetchTimesheetCard = (id: number) => apiFetch<TimesheetCard>(`/payroll/timesheets/${id}/card`);

export type PuantajRow = {
  timesheet: Timesheet;
  slip: Slip | null;
  extras: { mealExempt: string; mealTaxable: string; healthInsurance: string; healthInsuranceExempt: string };
  /** E-Bildirge'ye alındı mı: SAVED (dosya kaydedildi), SUBMITTED (SGK'ya verildi), ACCRUED (tahakkuk etti) */
  sgk?: { status: "SAVED" | "SUBMITTED" | "ACCRUED" | string } | null;
};

export const fetchPuantajFisleri = (year: number, month: number | null) =>
  apiFetch<{
    year: number;
    month: number | null;
    periods: { month: number; status: PeriodStatus }[];
    companies: { id: number; name: string }[];
    branches: string[];
    rows: PuantajRow[];
  }>(`/payroll/puantaj-fisleri?year=${year}${month ? `&month=${month}` : ""}`);

export const createTimesheet = (year: number, month: number, userId: number) =>
  apiFetch<{ id: number }>("/payroll/timesheets", post({ year, month, userId }));

export const deleteTimesheets = (ids: number[]) =>
  apiFetch<{ deleted: number }>("/payroll/timesheets/delete", post({ ids }));

export const calculateTimesheets = (ids: number[]) =>
  apiFetch<{ calculated: number; warnings: string[] }>("/payroll/timesheets/calculate", post({ ids }));

/** SGK eksik gün nedenleri */
export const MISSING_DAY_REASONS: [string, string][] = [
  ["01", "İstirahat"],
  ["03", "Disiplin cezası"],
  ["04", "Gözaltına alınma"],
  ["05", "Tutukluluk"],
  ["06", "Kısmi istihdam"],
  ["07", "Puantaj kayıtları"],
  ["08", "Grev"],
  ["09", "Lokavt"],
  ["10", "Genel hayatı etkileyen olaylar"],
  ["11", "Doğal afet"],
  ["12", "Birden fazla"],
  ["13", "Diğer nedenler"],
  ["15", "Devamsızlık"],
  ["16", "Fesih tarihinde çalışmamış"],
  ["17", "Ev hizmetlerinde 30 günden az çalışma"],
  ["18", "Kısa çalışma ödeneği"],
  ["19", "Ücretsiz doğum izni"],
  ["20", "Ücretsiz yol izni"],
  ["21", "Diğer ücretsiz izin"],
  ["23", "Yarım çalışma ödeneği"],
  ["24", "Yarım çalışma ödeneği ve diğer nedenler"],
  ["25", "Diğer belge/kanun türlerinden gün tamamlama"],
  ["27", "Kısa çalışma ödeneği ve diğer nedenler"],
];

/** "Ocak-2026" */
export function periodLabel(year: number, month: number) {
  return `${MONTH_NAMES[month - 1]}-${year}`;
}

/** Ayın son günü: "31.01.2026" (DİA'daki Düzenleme T.) */
export function periodEndDate(year: number, month: number) {
  const day = new Date(year, month, 0).getDate();
  return `${String(day).padStart(2, "0")}.${String(month).padStart(2, "0")}.${year}`;
}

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
/** Birçok kişinin ücret pusulası ayrıntısı (en çok 1000) */
export const fetchSlipDetails = (ids: number[]) => apiFetch<SlipDetail[]>("/payroll/slips/details", post({ ids }));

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

// ---------------------------------------------------------------------------
// Toplu Puantaj Girişi
// ---------------------------------------------------------------------------

export type BulkPerson = PayrollPerson & {
  department: string | null;
  status: string;
  hasCard: boolean;
  wage: string;
  method: PaymentMethod;
  disability: string;
  lawNo: string;
  bes: boolean;
  maritalStatus: string | null;
  gender: string | null;
  departmentCode: string | null;
  groupCode: string | null;
  specialCode: string | null;
  spouseWorking: boolean | null;
  childrenCount: number;
  accountCode: string | null;
  agencyAccount: string | null;
  insuranceGroup: string;
  lastPayroll: string | null;
  timesheetId: number | null;
};

export type BulkScreen = {
  period: { year: number; month: number; status: PeriodStatus };
  /** Günlük çalışma saati (Personel Parametreleri) */
  dailyHours?: number;
  stats: { sixMonthAverage: number; monthStart: number; joined: number; left: number; monthEnd: number };
  prepared: number;
  notPrepared: number;
  people: BulkPerson[];
};

export type DayDefault = { mode: "system" | "value"; days: number };

export type BulkDefaults = {
  workedDays: DayDefault;
  weekendDays: DayDefault;
  holidayDays: DayDefault;
  annualLeaveDays: DayDefault;
  unpaidLeaveDays: DayDefault;
  sickDays: DayDefault;
  holidayWorkDays: number | null;
  weekendWorkMinutes: number | null;
  nightWorkMinutes: number | null;
  overtimeMinutes: number | null;
  overtime2Minutes: number | null;
  missingDayReason: string | null;
  premiumDays: number | null;
  shortWorkDays: number;
  remoteWorkDays: number;
  costCenter: string | null;
  projectCode: string | null;
  authCode: string | null;
  includeRecurring: boolean;
};

export const fetchBulkScreen = (year: number, month: number) =>
  apiFetch<BulkScreen>(`/payroll/toplu-puantaj?${q(year, month)}`);

export const bulkCreateTimesheets = (body: {
  year: number;
  month: number;
  userIds: number[];
  overwrite: boolean;
  defaults: BulkDefaults;
}) => apiFetch<{ created: number; skipped: number; warnings: string[] }>("/payroll/toplu-puantaj", post(body));

export const bulkDeleteTimesheets = (year: number, month: number, userIds: number[]) =>
  apiFetch<{ deleted: number }>("/payroll/toplu-puantaj/delete", post({ year, month, userIds }));

// ---------------------------------------------------------------------------
// Personel Kartı (DİA PER1001)
// ---------------------------------------------------------------------------

export type ListItem = Record<string, string>;

export type PersonnelCardFields = {
  authCode: string | null;
  departmentCode: string | null;
  taxOffice: string | null;
  taxNumber: string | null;
  profession: string | null;
  sgkNumber: string | null;
  insuranceGroup: string;
  entryBarcode: string | null;
  exitBarcode: string | null;
  exitReasonSgk: string | null;
  exitReasonIskur: string | null;
  school: string | null;
  schoolDepartment: string | null;
  graduationDate: string | null;
  groupCode: string | null;
  specialCode: string | null;
  accountCode: string | null;
  agencyAccount: string | null;
  kvkkConsent: boolean;
  militaryStatus: string | null;
  educationLevel: string | null;
  applyDisabilityDeduction: boolean;
  /** Sağlık kurulu raporundaki çalışma gücü kaybı oranı (%) */
  disabilityRate: number | null;
  disabilityReportDate: string | null;
  /** Süreli raporun bitişi (boş: süresiz) */
  disabilityReportUntil: string | null;
  /** Bakmakla yükümlü olunan engelli yakının derecesi (0 = yok) */
  dependentDisabilityDegree: number;
  disabledChildCare: boolean;
  exConvict: boolean;
  terrorVictim: boolean;
  contractType: string;
  contractEndDate: string | null;
  transferredFrom: string | null;
  candidate: string | null;
  seniorityDate: string | null;
  leaveSeniorityDate: string | null;
  roles: string | null;
  position: string | null;
  location: string | null;
  fatherName: string | null;
  motherName: string | null;
  birthPlace: string | null;
  nationality: string | null;
  idSerialNo: string | null;
  spouseWorking: boolean;
  childrenCount: number;
  kbs: ListItem | null;
  education: ListItem[];
  experience: ListItem[];
};

export type RecurringItem = {
  id: number;
  kind: AdjustmentKind;
  title: string;
  amount: string;
  fromMonth: string;
  toMonth: string | null;
  note: string | null;
};

export type PersonnelCardData = {
  person: {
    id: number;
    sicilNo: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
    isActive: boolean;
    department: string | null;
    company: string | null;
    jobTitle: string | null;
  };
  profile: {
    birthDate: string | null;
    gender: "FEMALE" | "MALE" | null;
    maritalStatus: "SINGLE" | "MARRIED" | null;
    bloodType: string | null;
    employmentStatus: "WORKING" | "LEFT";
    actualStartDate: string | null;
    officialStartDate: string | null;
    leaveDate: string | null;
    leaveReason: string | null;
    workType: string | null;
    workLocation: string | null;
    personalPhone: string | null;
    address: string | null;
    hasTcNo: boolean;
    hasIban: boolean;
    spouse: string | null;
    children: { name: string | null; birthDate: string | null }[];
  };
  card: PersonnelCardFields & { updatedAt: string | null };
  hasCard: boolean;
  wageCard: WageCard | null;
  lastPayroll: string | null;
  recurring: RecurringItem[];
  previousId: number | null;
  nextId: number | null;
};

export const fetchPersonnelCard = (userId: number) => apiFetch<PersonnelCardData>(`/payroll/personnel/${userId}`);

export const savePersonnelCard = (userId: number, body: PersonnelCardFields) =>
  apiFetch<PersonnelCardData>(`/payroll/personnel/${userId}`, put(body));

export const createRecurring = (
  userId: number,
  body: { kind: AdjustmentKind; title: string; amount: string; fromMonth: string; toMonth: string | null; note: string | null },
) => apiFetch<PersonnelCardData>(`/payroll/personnel/${userId}/recurring`, post(body));

export const deleteRecurring = (userId: number, id: number) =>
  apiFetch<PersonnelCardData>(`/payroll/personnel/${userId}/recurring/${id}`, { method: "DELETE" });

// ---------------------------------------------------------------------------
// Banka Maaş Ödeme Listesi
// ---------------------------------------------------------------------------

/** Banka listesinde ödeyen firma hesabı (İşyeri bilgileri'nden) */
export type BankPayer = {
  companyName: string | null;
  bankName: string | null;
  bankIban: string | null;
  bankCorporateCode?: string | null;
  bankBranchCode?: string | null;
  bankAccountNo?: string | null;
};

export type BankScreen = {
  period: { year: number; month: number; status: PeriodStatus };
  /** Dönemin maaş ödeme tarihi (YYYY-AA-GG) */
  paymentDate: string | null;
  /** Ör. ARALIK 2026 MAAS */
  defaultDescription: string;
  /** "all" tüm personel, "none" firmasız, sayı: firma */
  companies: {
    key: string;
    label: string;
    slipCount: number;
    exportedCount: number;
    returnedCount: number;
    returnedTotal: string;
    total: string;
    payer: BankPayer;
  }[];
  exports: {
    id: number;
    createdAt: string;
    createdBy: string | null;
    paymentDate: string;
    scope: string;
    description: string | null;
    recordCount: number;
    totalAmount: string;
  }[];
};

export type BankExportResult = {
  exportId: number;
  fileName: string;
  scope: string;
  payer: BankPayer;
  description: string;
  paymentDate: string;
  rows: { sicilNo: string; name: string; iban: string; amount: string }[];
  excluded: { name: string; reason: string }[];
  count: number;
  total: string;
};

export const fetchBankScreen = (year: number, month: number) => apiFetch<BankScreen>(`/payroll/bank?${q(year, month)}`);

/** Aylık puantaj cetveli: ÇSYS'den gün gün; çalışılan günde net saat (8.5), diğer günlerde kod (İ, Ü, R, T, RT, D) */
export type TimesheetChart = {
  year: number;
  month: number;
  daysInMonth: number;
  generatedAt: string;
  rows: { userId: number; sicilNo: string; name: string; department: string | null; codes: (string | number)[] }[];
  /** ÇSYS'de izlenmeyen / verisi boş olduğu için cetvele girmeyen kişi sayısı */
  skipped: number;
};

export const fetchTimesheetChart = (year: number, month: number) =>
  apiFetch<TimesheetChart>(`/payroll/timesheet-chart?${q(year, month)}`);

/** Demo maaş farkı (bilgi): demo maaşla hesaplanacak net − bordrodaki net (esas ücret) */
export type DemoSalaryDifferences = {
  year: number;
  month: number;
  /** Ayın bordrosu olan herkes; demo maaşı boş olanlarda demo neti ve fark yok */
  rows: {
    userId: number;
    sicilNo: string;
    name: string;
    company: string | null;
    method: PaymentMethod;
    premiumDays: number;
    wage: string;
    demoSalary: string | null;
    bordroNet: string;
    demoNet: string | null;
    difference: string | null;
  }[];
  totals: { count: number; bordroNet: string; demoNet: string; difference: string };
};

export const fetchDemoSalaryDifferences = (year: number, month: number) =>
  apiFetch<DemoSalaryDifferences>(`/payroll/demo-diff?${q(year, month)}`);
/** Demo maaşları kaydet (boş = silinir); Ücret Kartı'ndaki alana yazılır */
export const saveDemoSalaries = (items: { userId: number; demoSalary: string | null }[]) =>
  apiFetch<{ saved: number }>("/payroll/demo-salaries", put({ items }));

export const createBankExport = (body: {
  year: number;
  month: number;
  company: "all" | "none" | number;
  paymentDate: string;
  description: string;
  /** Yalnız bankadan dönenler */
  onlyReturned?: boolean;
}) => apiFetch<BankExportResult>("/payroll/bank/export", post(body));

export type BankPaymentStatus = "NOT_LISTED" | "SENT" | "PAID" | "RETURNED";

export type BankPaymentRow = {
  slipId: number;
  sicilNo: string;
  name: string;
  company: string | null;
  amount: string;
  listedAt: string | null;
  paymentDate: string | null;
  status: BankPaymentStatus;
  note: string | null;
  statusAt: string | null;
  statusBy: string | null;
};

export const fetchBankPayments = (year: number, month: number) =>
  apiFetch<{ rows: BankPaymentRow[] }>(`/payroll/bank/payments?${q(year, month)}`).then((r) => r.rows);
export const setBankPaymentStatus = (body: { year: number; month: number; slipIds: number[]; status: "SENT" | "PAID" | "RETURNED"; note: string | null }) =>
  apiFetch<{ rows: BankPaymentRow[] }>("/payroll/bank/payments/status", post(body)).then((r) => r.rows);

/* ------------------------------------------------------------------------ */
/* Muhasebe fişi                                                              */
/* ------------------------------------------------------------------------ */

export type AccountingAccount = {
  key: string;
  label: string;
  code: string;
  name: string;
  defaultCode: string;
  defaultName: string;
  isDefault: boolean;
};

export type AccountingVoucher = {
  year: number;
  month: number;
  status: PeriodStatus;
  /** Daha önce muhasebe fişine alınmış bordro sayısı */
  exportedBefore: number;
  slipCount: number;
  /** Bu ay muhasebeleşen Kıdem-İhbar Fişi sayısı */
  severanceCount?: number;
  vouchers: {
    /** PAYROLL: maaş tahakkuku, SEVERANCE: kıdem-ihbar tazminatı */
    kind?: "PAYROLL" | "SEVERANCE";
    company: string | null;
    date: string;
    description: string;
    personCount: number;
    lines: {
      key: string;
      code: string;
      name: string;
      /** Gider satırlarında masraf merkezi (puantajdan) */
      costCenter?: string | null;
      description: string;
      debit: string;
      credit: string;
    }[];
    /** Masraf merkezi özeti (maaş fişinde) */
    costCenters?: {
      costCenter: string;
      personCount: number;
      gross: string;
      employerSgk: string;
      employerUnemployment: string;
      treasury: string;
      employerCost: string;
    }[];
    totalDebit: string;
    totalCredit: string;
    people: {
      sicilNo: string;
      name: string;
      costCenter?: string | null;
      gross: string;
      employeeSgk: string;
      employeeUnemployment: string;
      incomeTax: string;
      stampTax: string;
      bes: string;
      garnishment: string;
      otherDeductions: string;
      payable: string;
      employerSgk: string;
      employerUnemployment: string;
      treasury: string;
      incentive?: string;
    }[];
  }[];
};

export const fetchAccountingAccounts = () =>
  apiFetch<{ accounts: AccountingAccount[] }>("/payroll/accounting/accounts").then((r) => r.accounts);
export const saveAccountingAccounts = (accounts: { key: string; code: string; name: string }[]) =>
  apiFetch<{ accounts: AccountingAccount[] }>("/payroll/accounting/accounts", put({ accounts })).then((r) => r.accounts);
export const buildAccountingVoucher = (year: number, month: number, markExported: boolean) =>
  apiFetch<AccountingVoucher>("/payroll/accounting/voucher", post({ year, month, markExported }));

/* ------------------------------------------------------------------------ */
/* Ek Ödeme ve Kesinti Fişleri (DİA PER1300)                                  */
/* ------------------------------------------------------------------------ */

export type FisCategory = "EARNING" | "DEDUCTION" | "AID";
export type FisPaymentUnit = "AY" | "GUN" | "SAAT";

export const FIS_CATEGORY_LABELS: Record<FisCategory, string> = {
  EARNING: "Ek Kazanç",
  DEDUCTION: "Kesinti",
  AID: "Yardım",
};

export const FIS_UNIT_LABELS: Record<FisPaymentUnit, string> = { AY: "Ay", GUN: "Gün", SAAT: "Saat" };

export type Fis = {
  id: number;
  category: FisCategory;
  date: string | null;
  person: PayrollPerson;
  code: string | null;
  codeName: string;
  title: string;
  note: string | null;
  quantity: number;
  paymentUnit: FisPaymentUnit;
  amount: string;
  isNet: boolean;
  includeInPayroll: boolean;
  recurringId: number | null;
  periodStatus: PeriodStatus;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string | null;
};

export type FisInput = {
  category: FisCategory;
  date: string;
  userId: number;
  code: string;
  note: string | null;
  quantity: number;
  paymentUnit: FisPaymentUnit;
  amount: string;
  isNet: boolean;
  includeInPayroll: boolean;
};

export type AdjustmentType = {
  id: number;
  category: FisCategory;
  code: string;
  name: string;
  isNet: boolean;
  isActive: boolean;
  usage: number;
};

export type AdjustmentTypeInput = Omit<AdjustmentType, "id" | "usage">;

export const fetchFisler = (year: number) => apiFetch<{ fisler: Fis[] }>(`/payroll/fisler?year=${year}`).then((r) => r.fisler);
export const fetchFis = (id: number) => apiFetch<Fis>(`/payroll/fisler/${id}`);
export const createFis = (body: FisInput) => apiFetch<Fis>("/payroll/fisler", post(body));
export const updateFis = (id: number, body: FisInput) => apiFetch<Fis>(`/payroll/fisler/${id}`, put(body));
export const deleteFisler = (ids: number[]) => apiFetch<{ deleted: number }>("/payroll/fisler/delete", post({ ids }));

export const fetchAdjustmentTypes = () =>
  apiFetch<{ types: AdjustmentType[] }>("/payroll/fis-turleri").then((r) => r.types);
export const createAdjustmentType = (body: AdjustmentTypeInput) =>
  apiFetch<{ types: AdjustmentType[] }>("/payroll/fis-turleri", post(body)).then((r) => r.types);
export const updateAdjustmentType = (id: number, body: AdjustmentTypeInput) =>
  apiFetch<{ types: AdjustmentType[] }>(`/payroll/fis-turleri/${id}`, put(body)).then((r) => r.types);
export const deleteAdjustmentType = (id: number) =>
  apiFetch<{ types: AdjustmentType[] }>(`/payroll/fis-turleri/${id}`, { method: "DELETE" }).then((r) => r.types);

/* ------------------------------------------------------------------------ */
/* Personel İcra/Nafaka Takibi (DİA PER1090)                                  */
/* ------------------------------------------------------------------------ */

export type GarnishmentType = "ICRA" | "NAFAKA";
export const GARNISHMENT_TYPE_LABELS: Record<GarnishmentType, string> = { ICRA: "İcra Dosyası", NAFAKA: "Nafaka Dosyası" };

export type Garnishment = {
  id: number;
  type: GarnishmentType;
  isClosed: boolean;
  fileNo: string;
  sequence: number;
  person: PayrollPerson;
  department: string | null;
  date: string;
  endDate: string | null;
  office: string | null;
  bankName: string | null;
  accountNo: string | null;
  creditor: string | null;
  iban: string | null;
  note: string | null;
  totalAmount: string;
  previouslyPaid: string;
  monthlyAmount: string;
  ratio: string;
  collected: string;
  paid: string;
  remaining: string;
  deductions: { year: number; month: number; closed: boolean; amount: string }[];
  createdBy: string | null;
  updatedBy: string | null;
};

export type GarnishmentInput = {
  type: GarnishmentType;
  isClosed: boolean;
  fileNo: string;
  sequence: number;
  userId: number;
  date: string;
  office: string | null;
  bankName: string | null;
  accountNo: string | null;
  creditor: string | null;
  iban: string | null;
  note: string | null;
  totalAmount: string;
  previouslyPaid: string;
  monthlyAmount: string;
  ratio: string;
};

/** Ayın icra/nafaka kesintisi: dosyanın hesabına gönderilecek ödeme */
export type GarnishmentPayment = {
  id: number;
  garnishmentId: number;
  type: GarnishmentType;
  fileNo: string;
  /** İcra müdürlüğü ya da nafaka alacaklısı */
  receiver: string;
  office: string | null;
  creditor: string | null;
  /** Borçlu personel */
  debtor: string;
  sicilNo: string;
  iban: string | null;
  bankName: string | null;
  accountNo: string | null;
  ibanProblem: string | null;
  amount: string;
  description: string;
  /** Daha önce ödeme listesine alındıysa */
  listedAt: string | null;
  listedBy: string | null;
};

export type GarnishmentPaymentScreen = {
  period: { year: number; month: number; status: PeriodStatus };
  paymentDate: string | null;
  payer: BankPayer | null;
  rows: GarnishmentPayment[];
};

export type GarnishmentPaymentResult = {
  fileName: string;
  paymentDate: string;
  payer: BankPayer;
  rows: GarnishmentPayment[];
  excluded: GarnishmentPayment[];
  count: number;
  total: string;
};

export const fetchGarnishmentPayments = (year: number, month: number) =>
  apiFetch<GarnishmentPaymentScreen>(`/payroll/icra/payments?${q(year, month)}`);
export const createGarnishmentPaymentList = (body: { year: number; month: number; ids: number[]; paymentDate: string }) =>
  apiFetch<GarnishmentPaymentResult>("/payroll/icra/payments", post(body));

/** İcra müdürlüğüne aylık kesinti bildirim yazısı (bir kesinti = bir yazı) */
export type GarnishmentNotice = GarnishmentPayment & {
  tcNo: string | null;
  jobTitle: string | null;
  fileDate: string | null;
  /** Netin oranı, ör. "1/4" */
  ratio: string;
  /** Aylık sabit tutar (varsa oran yerine) */
  monthlyAmount: string | null;
  netPay: string | null;
  totalDebt: string;
  paidToDate: string;
  /** Toplam borç girilmemişse null */
  remaining: string | null;
  paymentDate: string | null;
  employer: {
    tradeName: string | null;
    address: string | null;
    taxOffice: string | null;
    taxNumber: string | null;
    sgkWorkplaceNo: string | null;
  };
};

/** TC kimlik no içerir; backend EXPORT olarak loglar */
export const fetchGarnishmentNotices = (body: { year: number; month: number; ids: number[] }) =>
  apiFetch<{ year: number; month: number; notices: GarnishmentNotice[] }>("/payroll/icra/notices", post(body));

// ---------------------------------------------------------------------------
// Personel Parametreleri (DİA PER3000 / PER3001; backend: payroll-parameters.service.ts)
// Sayılar metin: tutarlar "33030.00", yüzdeler "3" (yüzde 3), oranlar "0.00759"
// ---------------------------------------------------------------------------

export type ParameterValues = {
  dailyWorkHours: string;
  monthDays: string;
  overtimeLimitHours: string;
  hazardClass: string;
  minimumWageH1: string;
  minimumWageH2: string;
  minimumWageUnder16: string;
  stampTaxRate: string;
  employerPaidSickDays: string;
  sgkCeilingH1: string;
  severanceCeilingH1: string;
  holidayOvertimeFactor: string;
  weekendOvertimeFactor: string;
  nightOvertimeFactor: string;
  overtime1Factor: string;
  argeMinimumWageMultiple: string;
  holidayOvertimeAddsToOvertime: boolean;
  shortTermRateFromBranch: boolean;
  sgkCeilingH2: string;
  severanceCeilingH2: string;
  besRate: string;
  yearlyOvertimeLimitHours: string;
  overtimeBy4691: boolean;
  overtime2Factor: string;
  weekendAddsToOvertime: boolean;
  nightAddsToOvertime: boolean;
  minimumWageExemptionByArgeDays: boolean;
  treasuryDiscountRate: string;
  treasuryDiscountRateManufacturing: string;
};
export type IncomeTaxRow = { label: string; from: string; to: string | null; rate: string };
export const INSURANCE_GROUP_LABELS = {
  SIGORTA_YOK: "Sigorta Yok",
  SIGORTALI: "Sigortalı",
  EMEKLI: "Emekli",
  STAJYER_CIRAK: "Stajyer Veya Çırak",
  YABANCI: "Yabancı",
  DIGER: "Diğer",
} as const;
export type InsuranceGroup = keyof typeof INSURANCE_GROUP_LABELS;
export type InsuranceRow = {
  group: InsuranceGroup;
  employeeUnemployment: string | null;
  employerUnemployment: string | null;
  shortTerm: string | null;
  longTermEmployer: string | null;
  longTermEmployee: string | null;
  longTermState: string | null;
  gssEmployer: string | null;
  gssEmployee: string | null;
  gssState: string | null;
  stateIncentive: string | null;
};
export type NoticePeriod = { fromMonth: number; toMonth: number; days: number };
export type AllowanceValues = {
  agiSelf: string;
  agiSpouse: string;
  agiFirstTwoChildren: string;
  agiThirdChild: string;
  agiFourthChild: string;
  disability1: string;
  disability2: string;
  disability3: string;
  educationAllowanceCeiling: string;
  disabledQuotaPercent: string;
  disabledQuotaThreshold: string;
  disabledPenalty: string;
};
export type SocialValues = {
  mealSgkDaily: string;
  mealGvDaily: string;
  mealDvDaily: string;
  childSgkMonthly: string;
  childGvUnderSix: string;
  childGvMonthly: string;
  familySgkMonthly: string;
  familyGvMonthly: string;
  besGvPercent: string;
  lifeInsuranceGvPercent: string;
  healthInsuranceGvPercent: string;
  employerHealthInsuranceGvPercent: string;
  /** Kreş / gündüz bakımevi yardımı GV istisnası (çocuk başı aylık) */
  kresGvMonthly?: string;
};
export type ParameterSetInput = {
  year: number;
  companyId: number | null;
  workplaceId: number | null;
  department: string | null;
  description: string;
  isActive: boolean;
  values: ParameterValues;
  incomeTax: IncomeTaxRow[];
  insurance: InsuranceRow[];
  notice: NoticePeriod[];
  allowances: AllowanceValues;
  social: SocialValues;
};
export type ParameterSet = ParameterSetInput & {
  id: number;
  company: string | null;
  workplace: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
};
export type ParameterListData = {
  rows: ParameterSet[];
  companies: { id: number; name: string }[];
  workplaces: { id: number; companyId: number | null; label: string }[];
  departments: string[];
};

export const fetchParameterSets = (query: { companyId: string; status: "active" | "passive" | "all"; year?: number }) => {
  const params = new URLSearchParams({ status: query.status });
  if (query.companyId !== "all") params.set("companyId", query.companyId);
  if (query.year) params.set("year", String(query.year));
  return apiFetch<ParameterListData>(`/payroll/parametreler?${params}`);
};
export const fetchParameterSet = (id: number) => apiFetch<ParameterSet>(`/payroll/parametreler/${id}`);
export const createParameterSet = (body: ParameterSetInput) => apiFetch<ParameterSet>("/payroll/parametreler", post(body));
export const updateParameterSet = (id: number, body: ParameterSetInput) => apiFetch<ParameterSet>(`/payroll/parametreler/${id}`, put(body));
export const deleteParameterSets = (ids: number[]) => apiFetch<{ deleted: number }>("/payroll/parametreler/delete", post({ ids }));

// ---------------------------------------------------------------------------
// Kıdem, İhbar Tazminatı Fişleri (DİA PER1030 / PER1031; backend: payroll-severance.service.ts)
// ---------------------------------------------------------------------------

export const MUHSGK_PERIODS = { EXIT: "Çıkış Tarihi", LEDGER: "Cari Fiş Tarihi", ACCOUNTING: "Muhasebeleştirme Tarihi" } as const;
export type MuhsgkPeriod = keyof typeof MUHSGK_PERIODS;

export const SEVERANCE_CURRENCIES = ["TL", "USD", "EUR", "GBP"] as const;
export type SeveranceCurrency = (typeof SEVERANCE_CURRENCIES)[number];

/** Hesap girdileri (tutarlar "36000.00" biçiminde) */
export type SeveranceCalcInput = {
  startDate: string;
  endDate: string;
  /** Döviz cinsinden aylık brüt (TL'de yerel) */
  monthlyGross: string;
  currency: SeveranceCurrency;
  exchangeRate: string;
  otherPayments: string;
  cumulativeTaxBase: string;
  /** Çıkış ayı bordrosunda kullanılmayıp kalan asgari ücret GV / DV istisnası */
  minWageIncomeTaxLeft: string;
  minWageStampLeft: string;
  unpaidLeaveDays: number;
  extraDays: number;
  includeNotice: boolean;
  includeSeverance: boolean;
  /** Hesaba esas ücret: ücret kartı ya da demo maaş (gerçek ücret); ikisinde de tamamı resmi fişte */
  wageSource: SeveranceWageSource;
};
export type SeveranceWageSource = "CARD" | "DEMO";
export type SeveranceInput = SeveranceCalcInput & {
  userId: number;
  ledgerDate: string | null;
  accountingDate: string | null;
  muhsgkPeriod: MuhsgkPeriod;
  includeInMuhsgk: boolean;
};
export type SeverancePreview = {
  summary: string;
  localGross: string;
  entitledSeverance: boolean;
  entitledNoticeDays: number;
  years: number;
  months: number;
  days: number;
  totalDays: number;
  severanceEligible: boolean;
  ceiling: string;
  dressedWage: string;
  severanceBase: string;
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
  /** Uygulanan asgari ücret istisnaları (vergiler istisna düşülmüş, ödenecek tutar) */
  noticeIncomeTaxExemption: string;
  noticeStampExemption: string;
  severanceStampExemption: string;
  /** Ödenmeyen tazminatın bilgi amaçlı hesabı (ekranda kilitli gösterilir) */
  noticeInfo: { gross: string; incomeTax: string; stampTax: string; net: string };
  severanceInfo: { base: string; gross: string; stampTax: string; net: string };
};
export type SeveranceDefaults = {
  person: PayrollPerson;
  department: string | null;
  exitCode: string | null;
  rights: { severance: boolean; notice: boolean } | null;
  /** Çıkış kodu yoksa hizmet süresine göre öneri */
  entitled: { severance: boolean; notice: boolean };
  startDate: string | null;
  endDate: string;
  monthlyGross: string | null;
  /** Net'ten brüte ücret kartında anlaşılan net; brüt bundan hesaplandı */
  netWage: string | null;
  /** Ücret Kartı'ndaki demo maaş (kartın biriminde) ve brüt karşılığı; yoksa null */
  demo: { salary: string; method: "GROSS" | "NET"; gross: string | null } | null;
  otherPayments: string;
  otherPaymentTitles: string[];
  cumulativeTaxBase: string;
  /** Matrahın geldiği bordro ayı (çıkış yılında); null: bordro yok, ücret kartı devri */
  taxBaseMonth: number | null;
  exitMonth: number;
  minWageIncomeTaxLeft: string;
  minWageStampLeft: string;
  unpaidLeaveDays: number;
  /** Kişinin daha önce açılmış kıdem-ihbar fişleri */
  existing: { id: number; endDate: string; totalNet: string }[];
};
export type Severance = Omit<SeveranceInput, "userId"> & {
  id: number;
  person: PayrollPerson;
  department: string | null;
  localGross: string;
  workplace?: string | null;
  years: number;
  months: number;
  days: number;
  totalDays: number;
  noticeDays: number;
  severanceBase: string;
  severanceGross: string;
  severanceStampTax: string;
  severanceNet: string;
  noticeGross: string;
  noticeIncomeTax: string;
  noticeStampTax: string;
  noticeNet: string;
  totalNet: string;
  noticeIncomeTaxExemption: string;
  noticeStampExemption: string;
  severanceStampExemption: string;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
};
export type SeveranceSlip = Severance & {
  employer: { title: string | null; sicil: string | null; taxNumber: string | null; taxOffice: string | null; address: string | null; branch: string | null };
  tcNo: string | null;
  sgkNumber: string | null;
  department: string | null;
  severanceInWords: string;
  noticeInWords: string;
};

export const fetchSeverances = (year: number, companyId: string) =>
  apiFetch<{ rows: Severance[]; companies: { id: number; name: string }[] }>(
    `/payroll/kidem-ihbar?year=${year}${companyId === "all" ? "" : `&companyId=${companyId}`}`,
  );
export const fetchSeverance = (id: number) => apiFetch<Severance>(`/payroll/kidem-ihbar/${id}`);
export const fetchSeveranceDefaults = (userId: number, endDate?: string) =>
  apiFetch<SeveranceDefaults>(`/payroll/kidem-ihbar/bilgiler/${userId}${endDate ? `?endDate=${endDate}` : ""}`);
export const previewSeverance = (body: SeveranceCalcInput & { userId?: number | null }) => apiFetch<SeverancePreview>("/payroll/kidem-ihbar/hesapla", post(body));
export const createSeverance = (body: SeveranceInput) => apiFetch<Severance>("/payroll/kidem-ihbar", post(body));
export const updateSeverance = (id: number, body: SeveranceInput) => apiFetch<Severance>(`/payroll/kidem-ihbar/${id}`, put(body));
export const deleteSeverances = (ids: number[]) => apiFetch<{ deleted: number }>("/payroll/kidem-ihbar/delete", post({ ids }));
/** Bordro çıktısı: TC kimlik no çözülür, erişim kayda geçer */
export const fetchSeveranceSlip = (id: number) => apiFetch<SeveranceSlip>(`/payroll/kidem-ihbar/${id}/bordro`);

export const fetchGarnishments = (status: "active" | "closed" | "all") =>
  apiFetch<{ garnishments: Garnishment[] }>(`/payroll/icra?status=${status}`).then((r) => r.garnishments);
export const fetchGarnishment = (id: number) => apiFetch<Garnishment>(`/payroll/icra/${id}`);
export const createGarnishment = (body: GarnishmentInput) => apiFetch<Garnishment>("/payroll/icra", post(body));
export const updateGarnishment = (id: number, body: GarnishmentInput) => apiFetch<Garnishment>(`/payroll/icra/${id}`, put(body));
export const deleteGarnishments = (ids: number[]) => apiFetch<{ deleted: number }>("/payroll/icra/delete", post({ ids }));

/* ------------------------------------------------------------------------ */
/* E-Bildirge Hazırlama                                                       */
/* ------------------------------------------------------------------------ */

export type SgkBelgeTipi = "ASIL" | "EK" | "IPTAL";
export const SGK_BELGE_TIPLERI: Record<SgkBelgeTipi, string> = { ASIL: "Asıl", EK: "Ek", IPTAL: "İptal" };

export type SgkInput = {
  year: number;
  month: number;
  /** SGK işyeri; null = tüm işyerleri (yalnız önizleme) */
  workplaceId: number | null;
  belgeTipi: SgkBelgeTipi;
  sigortaGrubu: string;
  belgeTuru: string;
  kanunNo: string;
  useCard: boolean;
  sort: SgkSort;
};

export type SgkSort = "sicil" | "name" | "tc" | "group" | "start" | "branch" | "salary" | "days" | "gross" | "net";
/** DİA'daki sıralama seçenekleri (Sigorta No Kokpit'te TC kimlik no) */
export const SGK_SORTS: Record<SgkSort, string> = {
  sicil: "Sicil No",
  tc: "TC Kimlik No (Sigorta No)",
  name: "Adı Soyadı",
  group: "Sigorta Grubu",
  start: "İşe Başlama Tarihi",
  branch: "Şube",
  salary: "Maaş",
  days: "Sigorta Gün",
  gross: "Aylık Brüt Kazanç",
  net: "Aylık Net Kazanç",
};

/** Seçenek listeleri dizi olarak gelir ("12", "14447" anahtar olunca sıra bozulur) */
export type SgkOption = { code: string; name: string };

export type SgkTotals = {
  people: number;
  days: number;
  pek: string;
  bonus: string;
  employee: string;
  employer: string;
  total: string;
  treasuryDiscount: string;
  payable: string;
};

export type SgkLine = {
  userId: number;
  sicilNo: string;
  firstName: string;
  lastName: string;
  /** İlk soyadı (Kişi Kartı'ndaki kızlık soyadı) */
  firstSurname: string | null;
  tcNo: string | null;
  days: number;
  pek: string;
  bonus: string;
  missingDays: number;
  missingReason: string | null;
  remoteDays: number;
  entryDay: number | null;
  exitDay: number | null;
  exitReason: string | null;
  profession: string | null;
  employeeSgk: string;
  employerSgk: string;
  treasuryDiscount: string;
  /** MUHSGK (GİB) vergi sütunları: bordrodan; yalnız asıl belgede, Ek/İptal'de null */
  tax: {
    base: string;
    calculated: string;
    minWageExemption: string;
    payable: string;
    minWageStampExemption: string;
    stampPayable: string;
    disabilityDegree: number;
  } | null;
};

export type SgkGroup = { belgeTuru: string; kanunNo: string; totals: SgkTotals; lines: SgkLine[] };

/** SGK işyeri (DİA'da şube kartındaki SGK bilgileri): sicil 21 + kontrol 2 + aracı 3 hane */
export type SgkWorkplace = {
  id: number;
  companyId: number | null;
  company: string | null;
  name: string;
  sicilNo: string;
  kontrolNo: string;
  araciNo: string;
  fullSicil: string;
  unvan: string;
  adres: string;
  vergiNo: string | null;
  isActive: boolean;
  cardCount: number;
  documentCount: number;
};

export type SgkWorkplaceInput = Pick<SgkWorkplace, "companyId" | "name" | "sicilNo" | "kontrolNo" | "araciNo" | "unvan" | "adres" | "vergiNo" | "isActive">;

/** Belgenin başındaki işyeri bilgileri */
export type SgkWorkplaceHeader = {
  id: number;
  label: string;
  company: string | null;
  name: string;
  sicilNo: string;
  kontrolNo: string;
  araciNo: string;
  fullSicil: string;
  unvan: string;
  adres: string;
  vergiNo: string | null;
  isActive: boolean;
};

export const workplaceLabel = (w: { company: string | null; name: string }) => (w.company ? `${w.company} · ${w.name}` : w.name);

export type SgkScreen = {
  periodStatus: PeriodStatus | null;
  slipCount: number;
  workplaces: SgkWorkplace[];
  companies: { id: number; name: string }[];
  belgeTurleri: SgkOption[];
  /** name kodla birlikte gösterilir */
  kanunlar: SgkOption[];
  sigortaGruplari: Record<string, string>;
  documents: {
    id: number;
    workplaceId: number | null;
    workplace: string | null;
    documentType: SgkBelgeTipi;
    belgeTuru: string;
    kanunNo: string;
    totals: SgkTotals;
    status: SgkDocumentStatus;
    submittedAt: string | null;
    accrualDate: string | null;
    statusNote: string | null;
    statusBy: string | null;
    statusAt: string | null;
    createdAt: string;
    createdBy: string | null;
  }[];
};

export type SgkDocumentStatus = "SAVED" | "SUBMITTED" | "ACCRUED";
export const SGK_DOCUMENT_STATUSES: Record<SgkDocumentStatus, string> = {
  SAVED: "Dosyaya kaydedildi",
  SUBMITTED: "SGK'ya verildi",
  ACCRUED: "Tahakkuk etti",
};
export type SgkDocumentStatusInput = { status: SgkDocumentStatus; submittedAt: string | null; accrualDate: string | null; note: string | null };
export const setSgkDocumentStatus = (id: number, body: SgkDocumentStatusInput) =>
  apiFetch<{ updated: number }>(`/payroll/e-bildirge/belgeler/${id}/durum`, put(body));
export const deleteSgkDocument = (id: number) => apiFetch<{ deleted: number }>(`/payroll/e-bildirge/belgeler/${id}`, { method: "DELETE" });

export const fetchSgkScreen = (year: number, month: number) => apiFetch<SgkScreen>(`/payroll/e-bildirge?${q(year, month)}`);
export type SgkPreview = {
  workplace: SgkWorkplaceHeader | null;
  /** SGK işyeri bulunamayan kişiler (hiçbir belgeye girmez) */
  unassigned: string[];
  issues: {
    /** Eksik günü var, nedeni seçilmemiş: belge kaydedilmez */
    missingReason: string[];
    /** Meslek kodu girilmemiş */
    profession: string[];
    /** Ay içinde çıkışı var, çıkış nedeni girilmemiş */
    exitReason: string[];
  };
  groups: SgkGroup[];
};
export const previewSgk = (body: SgkInput) => apiFetch<SgkPreview>("/payroll/e-bildirge/preview", post(body));
export const exportSgk = (body: SgkInput) =>
  apiFetch<{ fileName: string; workplace: SgkWorkplaceHeader; missingTc: string[]; groups: SgkGroup[] }>("/payroll/e-bildirge/export", post(body));

export const fetchSgkWorkplaces = () =>
  apiFetch<{ workplaces: SgkWorkplace[]; companies: { id: number; name: string }[] }>("/payroll/sgk-isyerleri");
export const createSgkWorkplace = (body: SgkWorkplaceInput) => apiFetch<SgkWorkplace>("/payroll/sgk-isyerleri", post(body));
export const updateSgkWorkplace = (id: number, body: SgkWorkplaceInput) => apiFetch<SgkWorkplace>(`/payroll/sgk-isyerleri/${id}`, put(body));
/** Personel SGK Bilgileri (E-Bildirge): boş alan varsayılan kurala bırakılır */
export type SgkPerson = {
  userId: number;
  sicilNo: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  company: string | null;
  /** Kişi Kartı'ndaki kızlık soyadı: belgede "İlk Soyadı" */
  maidenName: string | null;
  workplaceId: number | null;
  belgeTuru: string | null;
  kanunNo: string | null;
  professionCode: string | null;
  /** Boş alanlarda kullanılan değerler */
  defaults: { workplaceId: number | null; belgeTuru: string; kanunNo: string };
};
export type SgkPersonInput = Pick<SgkPerson, "workplaceId" | "belgeTuru" | "kanunNo" | "professionCode">;
export const fetchSgkPeople = () =>
  apiFetch<{ people: SgkPerson[]; belgeTurleri: SgkOption[]; kanunlar: SgkOption[] }>("/payroll/sgk-personel");
export const saveSgkPerson = (userId: number, body: SgkPersonInput) => apiFetch<{ saved: number }>(`/payroll/sgk-personel/${userId}`, put(body));

export const deleteSgkWorkplace = (id: number) => apiFetch<{ deleted: number }>(`/payroll/sgk-isyerleri/${id}`, { method: "DELETE" });

/* ------------------------------------------------------------------------ */
/* Personel Rapor Sorgulama (DİA PER6000)                                     */
/* ------------------------------------------------------------------------ */

export type ReportCaseType = "HASTALIK" | "IS_KAZASI" | "MESLEK_HASTALIGI" | "ANALIK";
export const REPORT_CASE_LABELS: Record<ReportCaseType, string> = {
  HASTALIK: "Hastalık",
  IS_KAZASI: "İş Kazası",
  MESLEK_HASTALIGI: "Meslek Hastalığı",
  ANALIK: "Analık",
};
export type ReportStatus = "PENDING" | "APPROVED" | "CLOSED";
export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  PENDING: "Onaylanmayan",
  APPROVED: "Onaylanan",
  CLOSED: "Okundu/Kapatılan",
};

export type SickReport = {
  id: number;
  person: PayrollPerson;
  /** Kişinin SGK işyeri (şube); yalnız listede dolu, bulunamazsa boş */
  workplace?: { id: number; companyId: number | null; label: string } | null;
  caseType: ReportCaseType;
  trackingNo: string | null;
  reportNo: string | null;
  /** SGK Vizite'den geldiyse rapor kimliği */
  medulaRaporId: string | null;
  /** SGK'ya gönderilen son işlemin sonucu */
  sgkResult: string | null;
  sgkResultAt: string | null;
  facility: string | null;
  treatment: "AYAKTA" | "YATARAK";
  startDate: string;
  endDate: string;
  returnDate: string | null;
  days: number;
  /** İşverenin SGK'ya bildirim vermesi gerekir mi (hastalıkta ≤ 2 gün: hayır) */
  approvalRequired: boolean;
  /** Bildirim için son gün: bitiş ayını izleyen ayın 26'sı (iş gününe kayar) */
  deadline: string | null;
  daysLeft: number | null;
  /** Rapor bitti mi: onay ancak bitişten sonra verilir */
  canApprove: boolean;
  deadlineState: "NOT_REQUIRED" | "WAITING" | "OK" | "SOON" | "OVERDUE" | null;
  note: string | null;
  status: ReportStatus;
  didNotWork: boolean | null;
  approvedBy: string | null;
  approvedAt: string | null;
  closedBy: string | null;
  closedAt: string | null;
  leaveId: number | null;
  /** Rapor belgeleri (PDF / fotoğraf) */
  files: SickReportFile[];
  createdBy: string | null;
  createdAt: string;
};

export type SickReportFile = { id: number; fileName: string; mimeType: string; size: number; createdAt: string };

export type SickReportInput = {
  userId: number;
  caseType: ReportCaseType;
  trackingNo: string | null;
  reportNo: string | null;
  facility: string | null;
  treatment: "AYAKTA" | "YATARAK";
  startDate: string;
  endDate: string;
  returnDate: string | null;
  note: string | null;
};

export type ReportSearch = {
  status: ReportStatus | "ALL";
  mode: "DATE" | "TRACKING" | "ALL";
  date?: string;
  trackingNo?: string;
  caseType: ReportCaseType | "ALL";
  /** Grup şirketi id'si; "0" = firmasız */
  companyId?: string;
  /** SGK işyeri id'si; "0" = işyeri bulunamayanlar */
  workplaceId?: string;
};

/** Rapor Sorgulama'da Firma / Şube seçimi: SGK işyerleri */
export type ReportWorkplace = { id: number; companyId: number | null; company: string | null; name: string; label: string };

export type EmployerContact = {
  contactName: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
  updatedAt?: string | null;
};

export const fetchReports = (search: ReportSearch) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) if (value) params.set(key, String(value));
  return apiFetch<{ reports: SickReport[]; reminders: ReportReminders; workplaces: ReportWorkplace[] }>(`/payroll/raporlar?${params}`);
};
/** Süzgeçten bağımsız: son günü yaklaşan ve geçen onaylanmamış raporlar */
export type ReportReminders = { soon: string[]; overdue: string[] };
/** İzin Oluştur sonrası: puantajı yeniden hazırlanması gereken aylar (Rapor Sorgulama puantaja dokunmaz) */
export type TimesheetRefresh = { year: number; month: number; result: "stale" | "manual" | "approved" | "closed" | "none" };
export const createReport = (body: SickReportInput) => apiFetch<SickReport>("/payroll/raporlar", post(body));
export const updateReport = (id: number, body: SickReportInput) => apiFetch<SickReport>(`/payroll/raporlar/${id}`, put(body));
export const deleteReports = (ids: number[]) => apiFetch<{ deleted: number }>("/payroll/raporlar/delete", post({ ids }));
export const approveReports = (ids: number[], didNotWork: boolean) =>
  apiFetch<{ updated: number; sentToSgk: number; manualOnly: number; rejected: string[] }>("/payroll/raporlar/approve", post({ ids, didNotWork }));
export const closeReports = (ids: number[]) => apiFetch<{ updated: number; rejected: string[] }>("/payroll/raporlar/close", post({ ids }));

/** SGK Vizite bağlantısı: şifre saklanmaz, SGK oturumu 30 dakika */
export type ViziteWorkplace = {
  id: number;
  label: string;
  viziteIsyeriKodu: string | null;
  connected: boolean;
  minutesLeft: number | null;
  kullaniciAdi: string | null;
  /** Otomatik çekim (şifre hiçbir zaman gelmez) */
  auto: { enabled: boolean; since: string | null; kullaniciAdi: string | null; lastAt: string | null; lastResult: string | null; lastError: string | null };
};
export type ViziteFetchResult = { found: number; created: number; updated: number; missing: string[]; skipped: string[]; limitReached: boolean };
export const fetchViziteStatus = () => apiFetch<{ workplaces: ViziteWorkplace[] }>("/payroll/vizite");
export const connectVizite = (body: { workplaceId: number; kullaniciAdi: string; isyeriKodu: string; sifre: string }) =>
  apiFetch<{ workplaces: ViziteWorkplace[] }>("/payroll/vizite/baglan", post(body));
export const disconnectVizite = (workplaceId: number) =>
  apiFetch<{ workplaces: ViziteWorkplace[] }>("/payroll/vizite/baglantiyi-kes", post({ workplaceId }));
export const enableViziteAuto = (body: { workplaceId: number; kullaniciAdi: string; isyeriKodu: string; sifre: string }) =>
  apiFetch<{ workplaces: ViziteWorkplace[] }>("/payroll/vizite/otomatik", post(body));
export const disableViziteAuto = (workplaceId: number) =>
  apiFetch<{ workplaces: ViziteWorkplace[] }>("/payroll/vizite/otomatik-kapat", post({ workplaceId }));
export const runViziteAutoNow = (workplaceId: number) =>
  apiFetch<{ workplaces: ViziteWorkplace[] }>("/payroll/vizite/otomatik-simdi", post({ workplaceId }));
export const fetchFromVizite = (body: { workplaceId: number; mode: "DATE" | "TC"; date?: string; tcNo?: string }) =>
  apiFetch<ViziteFetchResult>("/payroll/vizite/raporlar", post(body));
export const fetchViziteContact = (workplaceId: number) =>
  apiFetch<{ email: string | null; phone: string | null }>(`/payroll/vizite/iletisim?workplaceId=${workplaceId}`);
export const saveViziteContact = (body: { workplaceId: number; email: string; phone: string }) =>
  apiFetch<{ email: string | null; phone: string | null }>("/payroll/vizite/iletisim", put(body));
export const createLeaveFromReport = (id: number) =>
  apiFetch<{ leaveId: number; timesheets: TimesheetRefresh[] }>(`/payroll/raporlar/${id}/leave`, post({}));
export const fetchEmployerContact = () => apiFetch<EmployerContact>("/payroll/isveren-iletisim");
export const saveEmployerContact = (body: EmployerContact) => apiFetch<EmployerContact>("/payroll/isveren-iletisim", put(body));

/** Rapor belgesi ekler (PDF, Word ya da görsel; en fazla 10 MB) */
export const uploadReportFile = (reportId: number, file: File) => {
  const form = new FormData();
  form.append("file", file);
  return apiFetch<SickReportFile>(`/payroll/raporlar/${reportId}/belgeler`, { method: "POST", body: form });
};
export const deleteReportFile = (reportId: number, fileId: number) =>
  apiFetch<{ deleted: number }>(`/payroll/raporlar/${reportId}/belgeler/${fileId}`, { method: "DELETE" });

/** Rapor belgesini giriş bilgisiyle indirir (her açılış kişinin hassas bilgi kaydına yazılır) */
export async function fetchReportFileBlob(reportId: number, fileId: number): Promise<Blob> {
  const token = getAccessToken();
  let response: Response;
  try {
    response = await fetch(`${API_URL}/payroll/raporlar/${reportId}/belgeler/${fileId}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new ApiError("Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.", 0, "NETWORK_ERROR");
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(data?.message ?? "Belge açılamadı.", response.status, data?.code);
  }
  return response.blob();
}

/** Engelli çalıştırma durumu: il ve firma bazında kontenjan */
export type DisabilityStatus = {
  asOf: string;
  rate: number;
  threshold: number;
  penaltyPerPerson: string | null;
  quota: {
    company: string | null;
    provinceCode: string | null;
    province: string | null;
    workers: number;
    threshold: number;
    percent: number;
    disabled: number;
    required: number;
    missing: number;
    monthlyPenalty: string | null;
  }[];
  people: {
    userId: number;
    sicilNo: string;
    name: string;
    company: string | null;
    province: string | null;
    degree: number;
    rate: number | null;
    reportDate: string | null;
    reportUntil: string | null;
    applyDeduction: boolean;
    kanunNo: string | null;
    warnings: string[];
  }[];
  dependents: { userId: number; sicilNo: string; name: string; degree: number }[];
  childCare: { userId: number; sicilNo: string; name: string; eligible: boolean; used: number; remaining: number; warnings: string[] }[];
  childCareLimit: number;
};

export const fetchDisabilityStatus = () => apiFetch<DisabilityStatus>("/payroll/disability");
