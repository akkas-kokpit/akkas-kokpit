/**
 * Bordro parametreleri: hesap motorunun kullandığı yasal rakamlar ve oranlar.
 *
 * Rakamlar kodda tutulmaz. Bordro → Personel Parametreleri ekranında (DİA PER3000/PER3001)
 * firma, şube ve departmana göre yıl yıl girilir (PayrollParameterSet tablosu);
 * sunucu açılırken ve her kayıtta buraya yüklenir (setParameterSets).
 * Hesap, kişiye uyan en özel tanımla yapılır: firma + şube + departman > firma + şube >
 * firma > GENEL (firmasız). O yıl için hiç tanım yoksa hesap yapılmaz, hata verilir.
 *
 * Motorun gördüğü biçim (PayrollYearParams): tutarlar TL, ondalık ayırıcı nokta
 * ("33030.00"); oranlar ondalık kesir ("0.14"). Ekrandaki yüzdeler buraya çevrilir.
 */

export type TaxBracket = {
  /** Kümülatif matrahın bu dilimdeki üst sınırı; son dilimde null */
  upTo: string | null;
  rate: string;
};

export type SeveranceCeiling = {
  /** "YYYY-MM-DD" (dahil) */
  from: string;
  /** "YYYY-MM-DD" (dahil) */
  to: string;
  amount: string;
};

export type PayrollYearParams = {
  year: number;
  /** Aylık brüt asgari ücret (16 yaş üstü) */
  minimumWageGross: string;
  /** SGK günlük prime esas kazanç alt / üst sınırı */
  sgkDailyFloor: string;
  sgkDailyCeiling: string;
  /** İşçi payları */
  employeeSgkRate: string;
  employeeUnemploymentRate: string;
  /** İşveren payları (teşviksiz) */
  employerSgkRate: string;
  employerUnemploymentRate: string;
  /**
   * Emekli çalışan (SGDP, belge türü 02): işçi payı ve işveren payı
   * (SGDP + kısa vadeli sigorta kolları). İşsizlik primi ve Hazine indirimi yok.
   */
  sgdpEmployeeRate: string;
  sgdpEmployerRate: string;
  /** 5510 s. K. md. 81/ı Hazine indirimi: imalat dışı / imalat (NACE C) puanı */
  treasuryDiscountRate: string;
  treasuryDiscountRateManufacturing: string;
  /** Damga vergisi oranı */
  stampTaxRate: string;
  /** Asgari ücrete isabet eden damga vergisi istisnası (tam ay) */
  minimumWageStampExemption: string;
  /** Otomatik katılım BES katkı payı (SGK matrahı üzerinden, tam TL'ye aşağı yuvarlanır) */
  besRate: string;
  /** Engellilik indirimi (aylık, GV matrahından) — derece 1/2/3 */
  disabilityDeduction: { 1: string; 2: string; 3: string };
  incomeTaxBrackets: TaxBracket[];
  severanceCeilings: SeveranceCeiling[];
  /** İhbar süreleri (İş K. md. 17): hizmet ayı [fromMonth, toMonth) → ihbar günü */
  noticePeriods: NoticePeriod[];
  /**
   * Puantaj (Personel Parametreleri → Tanımlama): saat ücreti = aylık brüt / (ay gün sayısı × günlük saat).
   * Katsayılar DİA'daki gibi: fazla mesai ve gece mesaisi saat ücretinin katı olarak ödenir;
   * hafta tatili ve resmi tatil katsayısı aylık ücretin içindeki 1 günü de kapsar (ek ödeme = katsayı − 1).
   */
  timesheet: {
    monthDays: string;
    dailyWorkHours: string;
    overtime1Factor: string;
    overtime2Factor: string;
    nightFactor: string;
    weekendFactor: string;
    holidayFactor: string;
  };
  /**
   * Personel Parametreleri → Sosyal Yardım: yardımların muafiyet tutarları ve
   * işverenin ödeyeceği istirahat günü. Eski testlerde yoksa yardım muafiyeti uygulanmaz.
   */
  exemptions?: {
    mealSgkDaily: string;
    mealGvDaily: string;
    mealDvDaily: string;
    childSgkMonthly: string;
    childGvUnderSix: string;
    childGvMonthly: string;
    familySgkMonthly: string;
    kresGvMonthly: string;
    employerHealthInsuranceGvPercent: string;
    employerPaidSickDays: number;
  };
};

/** Eski tanımlarda boş kalan puantaj değerleri için (DİA varsayılanları) */
const TIMESHEET_DEFAULTS = {
  monthDays: "30",
  dailyWorkHours: "7.5",
  overtime1Factor: "1.5",
  overtime2Factor: "1.25",
  nightFactor: "1.5",
  weekendFactor: "2.5",
  holidayFactor: "2",
} as const;

export type NoticePeriod = { fromMonth: number; toMonth: number; days: number };

// ---------------------------------------------------------------------------
// Personel Parametresi (ekrandaki biçim; DİA PER3001)
// ---------------------------------------------------------------------------

/** Ekrandaki tek değerler; tutarlar "33030.00", yüzdeler "3" (yüzde 3), oranlar "0.00759" */
export type ParameterValues = {
  // Tanımlama: 1. sütun
  dailyWorkHours: string;
  monthDays: string;
  overtimeLimitHours: string;
  hazardClass: string;
  minimumWageH1: string;
  minimumWageH2: string;
  minimumWageUnder16: string;
  stampTaxRate: string;
  employerPaidSickDays: string;
  // 2. sütun
  sgkCeilingH1: string;
  severanceCeilingH1: string;
  holidayOvertimeFactor: string;
  weekendOvertimeFactor: string;
  nightOvertimeFactor: string;
  overtime1Factor: string;
  argeMinimumWageMultiple: string;
  holidayOvertimeAddsToOvertime: boolean;
  shortTermRateFromBranch: boolean;
  // 3. sütun
  sgkCeilingH2: string;
  severanceCeilingH2: string;
  besRate: string;
  yearlyOvertimeLimitHours: string;
  overtimeBy4691: boolean;
  overtime2Factor: string;
  weekendAddsToOvertime: boolean;
  nightAddsToOvertime: boolean;
  minimumWageExemptionByArgeDays: boolean;
  /** 5510 md. 81/ı Hazine indirimi puanı (yüzde): imalat dışı / imalat (NACE C) */
  treasuryDiscountRate: string;
  treasuryDiscountRateManufacturing: string;
};

/** 1 Gelir Vergisi Dilimleri */
export type IncomeTaxRow = { label: string; from: string; to: string | null; rate: string };

export const INSURANCE_GROUPS = {
  SIGORTA_YOK: "Sigorta Yok",
  SIGORTALI: "Sigortalı",
  EMEKLI: "Emekli",
  STAJYER_CIRAK: "Stajyer Veya Çırak",
  YABANCI: "Yabancı",
  DIGER: "Diğer",
} as const;
export type InsuranceGroup = keyof typeof INSURANCE_GROUPS;

/** 2 Sigorta Matrah ve Oranları (yüzde; boş = yok) */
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

/** 4 AGİ, Sakatlık İndirimi, Eğitim Tazminatı */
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
  /** Engelli çalıştırma (İş K. md. 30): kontenjan %, işçi eşiği, eksik kişi başı aylık ceza */
  disabledQuotaPercent: string;
  disabledQuotaThreshold: string;
  disabledPenalty: string;
};

/** Eski tanımlarda olmayan engelli çalıştırma alanları için 2026 değerleri */
export const DISABLED_QUOTA_DEFAULTS = { disabledQuotaPercent: "3", disabledQuotaThreshold: "50", disabledPenalty: "37748" } as const;

/** 5 Sosyal Yardım Parametreleri */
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
  /** Kreş / gündüz bakımevi yardımı GV istisnası, çocuk başı aylık (GVK 23/1-16; 2026: brüt asgari ücretin %50'si) */
  kresGvMonthly: string;
};

/** Eski tanımlarda olmayan sosyal yardım alanları için 2026 değerleri */
export const SOCIAL_DEFAULTS = { kresGvMonthly: "16515" } as const;

export type ParameterSet = {
  id: number;
  year: number;
  /** null = GENEL (tüm firmalar) */
  companyId: number | null;
  /** SGK işyeri (şube); null = tüm şubeler */
  workplaceId: number | null;
  /** Personel Kartı'ndaki departman kodu; null = tüm departmanlar */
  department: string | null;
  isActive: boolean;
  values: ParameterValues;
  incomeTax: IncomeTaxRow[];
  insurance: InsuranceRow[];
  notice: NoticePeriod[];
  allowances: AllowanceValues;
  social: SocialValues;
  updatedAt: Date;
};

/** Kişinin parametre kapsamı */
export type ParameterScope = { companyId: number | null; workplaceId: number | null; department: string | null };

let SETS: ParameterSet[] = [];

/** Sunucu açılırken ve her kayıtta (payroll-parameters.service.ts) çağrılır; testler de kullanır */
export function setParameterSets(sets: ParameterSet[]) {
  SETS = sets;
}

/** Kişiye uyan en özel aktif tanım; yoksa null */
export function findParameterSet(year: number, scope?: Partial<ParameterScope> | null): ParameterSet | null {
  const s = { companyId: scope?.companyId ?? null, workplaceId: scope?.workplaceId ?? null, department: scope?.department ?? null };
  let best: { set: ParameterSet; score: number } | null = null;
  for (const set of SETS) {
    if (!set.isActive || set.year !== year) continue;
    if (set.companyId !== null && set.companyId !== s.companyId) continue;
    if (set.workplaceId !== null && set.workplaceId !== s.workplaceId) continue;
    if (set.department !== null && set.department !== s.department) continue;
    const score = (set.companyId !== null ? 4 : 0) + (set.workplaceId !== null ? 2 : 0) + (set.department !== null ? 1 : 0);
    if (!best || score > best.score || (score === best.score && set.updatedAt > best.set.updatedAt)) best = { set, score };
  }
  return best?.set ?? null;
}

/** Bu yıl için en az bir aktif tanım var mı (doğrulamalarda) */
export function hasPayrollParams(year: number) {
  return SETS.some((set) => set.isActive && set.year === year);
}

// Ondalık metin aritmetiği (kayan nokta yok): 10^-8 hassasiyet
const SCALE = 100_000_000n;
function toUnits(value: string | null | undefined): bigint {
  const text = (value ?? "0").trim() || "0";
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new Error(`Geçersiz sayı: ${value}`);
  const units = BigInt(match[2]) * SCALE + BigInt((match[3] ?? "").slice(0, 8).padEnd(8, "0"));
  return match[1] ? -units : units;
}
function fromUnits(units: bigint, decimals?: number): string {
  if (decimals !== undefined) {
    const step = 10n ** BigInt(8 - decimals);
    units = ((units + step / 2n) / step) * step;
  }
  const sign = units < 0n ? "-" : "";
  const abs = units < 0n ? -units : units;
  const frac = (abs % SCALE).toString().padStart(8, "0");
  const trimmed = decimals !== undefined ? frac.slice(0, decimals) : frac.replace(/0+$/, "");
  return `${sign}${abs / SCALE}${trimmed ? `.${trimmed}` : ""}`;
}
/** Yüzde → kesir ("21.75" → "0.2175") */
const pct = (...values: (string | null | undefined)[]) => fromUnits(values.reduce((sum, v) => sum + toUnits(v), 0n) / 100n);

/** Ekrandaki tanımı motorun biçimine çevirir; ay 1–6 Ocak-Haziran, 7–12 Temmuz-Aralık değerlerini seçer */
export function toYearParams(set: ParameterSet, month: number): PayrollYearParams {
  const v = set.values;
  const h1 = month <= 6;
  const minimumWage = h1 ? v.minimumWageH1 : v.minimumWageH2;
  const ceiling = h1 ? v.sgkCeilingH1 : v.sgkCeilingH2;
  const row = (group: InsuranceGroup) => set.insurance.find((r) => r.group === group);
  const insured = row("SIGORTALI");
  const retired = row("EMEKLI");
  if (!insured) throw new Error(`${set.year} parametrelerinde "Sigortalı" prim oranları yok.`);
  return {
    year: set.year,
    minimumWageGross: fromUnits(toUnits(minimumWage), 2),
    sgkDailyFloor: fromUnits(toUnits(minimumWage) / 30n, 2),
    sgkDailyCeiling: fromUnits(toUnits(ceiling) / 30n, 2),
    employeeSgkRate: pct(insured.longTermEmployee, insured.gssEmployee),
    employeeUnemploymentRate: pct(insured.employeeUnemployment),
    employerSgkRate: pct(insured.shortTerm, insured.longTermEmployer, insured.gssEmployer),
    employerUnemploymentRate: pct(insured.employerUnemployment),
    // Emekli (SGDP): DİA'da G.S.S sütunlarında SGDP payları, işverene kısa vadeli eklenir
    sgdpEmployeeRate: pct(retired?.gssEmployee),
    sgdpEmployerRate: pct(retired?.shortTerm, retired?.gssEmployer),
    treasuryDiscountRate: pct(v.treasuryDiscountRate),
    treasuryDiscountRateManufacturing: pct(v.treasuryDiscountRateManufacturing),
    stampTaxRate: fromUnits(toUnits(v.stampTaxRate)),
    minimumWageStampExemption: fromUnits((toUnits(minimumWage) * toUnits(v.stampTaxRate)) / SCALE, 2),
    besRate: pct(v.besRate),
    disabilityDeduction: {
      1: fromUnits(toUnits(set.allowances.disability1), 2),
      2: fromUnits(toUnits(set.allowances.disability2), 2),
      3: fromUnits(toUnits(set.allowances.disability3), 2),
    },
    incomeTaxBrackets: [...set.incomeTax]
      .sort((a, b) => (toUnits(a.from) < toUnits(b.from) ? -1 : 1))
      .map((r, i, all) => ({ upTo: i === all.length - 1 || r.to === null ? null : fromUnits(toUnits(r.to)), rate: pct(r.rate) })),
    severanceCeilings: [
      { from: `${set.year}-01-01`, to: `${set.year}-06-30`, amount: fromUnits(toUnits(v.severanceCeilingH1), 2) },
      { from: `${set.year}-07-01`, to: `${set.year}-12-31`, amount: fromUnits(toUnits(v.severanceCeilingH2), 2) },
    ],
    noticePeriods: [...set.notice].sort((a, b) => a.fromMonth - b.fromMonth),
    exemptions: {
      mealSgkDaily: fromUnits(toUnits(set.social.mealSgkDaily), 2),
      mealGvDaily: fromUnits(toUnits(set.social.mealGvDaily), 2),
      mealDvDaily: fromUnits(toUnits(set.social.mealDvDaily), 2),
      childSgkMonthly: fromUnits(toUnits(set.social.childSgkMonthly), 2),
      childGvUnderSix: fromUnits(toUnits(set.social.childGvUnderSix), 2),
      childGvMonthly: fromUnits(toUnits(set.social.childGvMonthly), 2),
      familySgkMonthly: fromUnits(toUnits(set.social.familySgkMonthly), 2),
      kresGvMonthly: fromUnits(toUnits(set.social.kresGvMonthly ?? SOCIAL_DEFAULTS.kresGvMonthly), 2),
      employerHealthInsuranceGvPercent: fromUnits(toUnits(set.social.employerHealthInsuranceGvPercent)),
      employerPaidSickDays: Math.max(0, Math.floor(Number(v.employerPaidSickDays) || 0)),
    },
    timesheet: {
      monthDays: positive(v.monthDays, TIMESHEET_DEFAULTS.monthDays),
      dailyWorkHours: positive(v.dailyWorkHours, TIMESHEET_DEFAULTS.dailyWorkHours),
      overtime1Factor: positive(v.overtime1Factor, TIMESHEET_DEFAULTS.overtime1Factor),
      overtime2Factor: positive(v.overtime2Factor, TIMESHEET_DEFAULTS.overtime2Factor),
      nightFactor: positive(v.nightOvertimeFactor, TIMESHEET_DEFAULTS.nightFactor),
      weekendFactor: positive(v.weekendOvertimeFactor, TIMESHEET_DEFAULTS.weekendFactor),
      holidayFactor: positive(v.holidayOvertimeFactor, TIMESHEET_DEFAULTS.holidayFactor),
    },
  };
}

/** Boş ya da sıfır girilmiş değer yerine varsayılan */
function positive(value: string | null | undefined, fallback: string): string {
  const text = (value ?? "").toString().trim();
  if (!text) return fallback;
  const units = toUnits(text);
  return units > 0n ? fromUnits(units) : fallback;
}

/**
 * Motorun parametreleri: yıl, ay (Ocak-Haziran / Temmuz-Aralık değerleri için) ve
 * kişinin kapsamı (firma, şube, departman; verilmezse GENEL).
 */
export function getPayrollParams(year: number, month = 1, scope?: Partial<ParameterScope> | null): PayrollYearParams {
  const set = findParameterSet(year, scope);
  if (!set) {
    throw new Error(`${year} yılı bordro parametreleri tanımlı değil. Bordro → Personel Parametreleri'nden ${year} yılını girin.`);
  }
  return toYearParams(set, month);
}
