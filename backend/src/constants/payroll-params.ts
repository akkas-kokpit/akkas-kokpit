/**
 * Bordro parametreleri. Her yıl Ocak'ta (ve Temmuz'da değişen kalemler için)
 * yeni satır eklenir; hesap motoru oranları yalnızca buradan okur.
 *
 * Tutarlar TL, ondalık ayırıcı nokta ("33030.00"). Oranlar ondalık kesir ("0.14").
 *
 * 2026 kaynakları:
 * - Asgari ücret, SGK taban/tavan: Asgari Ücret Tespit Komisyonu 2025/1 kararı
 * - SGK prim oranları: 5510 s. K. md. 81 (7566 s. K. ile MYÖ işveren payı %12)
 * - Gelir vergisi tarifesi: 2026 ücret gelirleri tarifesi (GVK md. 103)
 * - Kıdem tazminatı tavanı: 01.01 ve 01.07 itibarıyla ilan edilen tutarlar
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
};

export const PAYROLL_PARAMS: Record<number, PayrollYearParams> = {
  2026: {
    year: 2026,
    minimumWageGross: "33030.00",
    sgkDailyFloor: "1101.00",
    sgkDailyCeiling: "9909.00",
    employeeSgkRate: "0.14",
    employeeUnemploymentRate: "0.01",
    employerSgkRate: "0.2175",
    employerUnemploymentRate: "0.02",
    // SGDP: işçi %7,5; işveren %22,5 + kısa vadeli sigorta kolları %2,25
    sgdpEmployeeRate: "0.075",
    sgdpEmployerRate: "0.2475",
    treasuryDiscountRate: "0.02",
    treasuryDiscountRateManufacturing: "0.05",
    stampTaxRate: "0.00759",
    minimumWageStampExemption: "250.70",
    besRate: "0.03",
    disabilityDeduction: { 1: "12000.00", 2: "7000.00", 3: "3000.00" },
    incomeTaxBrackets: [
      { upTo: "190000", rate: "0.15" },
      { upTo: "400000", rate: "0.20" },
      { upTo: "1500000", rate: "0.27" },
      { upTo: "5300000", rate: "0.35" },
      { upTo: null, rate: "0.40" },
    ],
    severanceCeilings: [
      { from: "2026-01-01", to: "2026-06-30", amount: "64948.77" },
      { from: "2026-07-01", to: "2026-12-31", amount: "73729.87" },
    ],
  },
};

export function getPayrollParams(year: number): PayrollYearParams {
  const params = PAYROLL_PARAMS[year];
  if (!params) {
    throw new Error(`${year} yılı bordro parametreleri tanımlı değil (src/constants/payroll-params.ts).`);
  }
  return params;
}
