import { prisma } from "../../config/env.js";
import { DISABLED_QUOTA_DEFAULTS, findParameterSet } from "../../constants/payroll-params.js";
import { resolveSgkWorkplaces } from "./payroll-sgk-workplace.service.js";
import { CHILD_CARE_YEARLY_DAYS, disabilityDegreeOf, sicilNo } from "./payroll.service.js";

/**
 * Engelli çalıştırma durumu (4857 sayılı İş Kanunu md. 30 ve GVK md. 31).
 *
 * Kontenjan: aynı ilde 50 ya da daha fazla işçi çalıştıran özel sektör işvereni
 * işçilerinin %3'ü kadar engelli çalıştırır. Sayı aynı ildeki bütün işyerlerinin
 * toplam işçisine göre bulunur; yarımdan az kesir atılır, yarım ve fazlası tama
 * yuvarlanır (50 işçi → 1,5 → 2). Eksik her engelli ve her ay için idari para
 * cezası uygulanır.
 *
 * - İşveren = Kokpit'teki firma (GroupCompany); il = kişinin SGK işyeri sicil
 *   numarasındaki il kodu. Sicil: mahiyet 1, işkolu 4, değişiklik 2, ünite 2,
 *   sıra 7, il 3, ilçe 2 (21 hane) + kontrol 2 + aracı 3; il = 17–19. haneler
 * - Engelli = Personel Kartı'nda oran %40 ve üzeri ya da Ücret Kartı'nda derece
 *   girilmiş kişi; süreli raporu bitmiş olanlar ayrıca işaretlenir
 * - Yalnız bilgi amaçlıdır: kısmi süreli çalışanların tam süreye çevrilmesi
 *   gibi ayrıntılar hesaba katılmaz
 */

/** Kontenjan oranı, işçi eşiği ve ceza Personel Parametreleri'nden (AGİ, Sakatlık sekmesi) gelir */
export type QuotaRule = { percent: number; threshold: number; penalty: string | null };

export function quotaRule(year: number, companyId: number | null): QuotaRule {
  const a = { ...DISABLED_QUOTA_DEFAULTS, ...(findParameterSet(year, { companyId })?.allowances ?? {}) };
  return { percent: Number(a.disabledQuotaPercent), threshold: Number(a.disabledQuotaThreshold), penalty: Number(a.disabledPenalty) > 0 ? Number(a.disabledPenalty).toFixed(2) : null };
}

/** Yarımdan az kesir atılır, yarım ve fazlası tama yuvarlanır */
export function requiredDisabled(workers: number, rule: Pick<QuotaRule, "percent" | "threshold"> = { percent: 3, threshold: 50 }) {
  if (workers < rule.threshold || rule.percent <= 0) return 0;
  return Math.floor((workers * rule.percent) / 100 + 0.5);
}

/** Sicil numarasından il kodu (3 hane, ör. "034") */
export function provinceCodeOf(sicil: string | null | undefined) {
  const digits = (sicil ?? "").replace(/\D/g, "");
  return digits.length >= 19 ? digits.slice(16, 19) : null;
}

const PROVINCES = [
  "Adana", "Adıyaman", "Afyonkarahisar", "Ağrı", "Amasya", "Ankara", "Antalya", "Artvin", "Aydın", "Balıkesir",
  "Bilecik", "Bingöl", "Bitlis", "Bolu", "Burdur", "Bursa", "Çanakkale", "Çankırı", "Çorum", "Denizli",
  "Diyarbakır", "Edirne", "Elazığ", "Erzincan", "Erzurum", "Eskişehir", "Gaziantep", "Giresun", "Gümüşhane", "Hakkâri",
  "Hatay", "Isparta", "Mersin", "İstanbul", "İzmir", "Kars", "Kastamonu", "Kayseri", "Kırklareli", "Kırşehir",
  "Kocaeli", "Konya", "Kütahya", "Malatya", "Manisa", "Kahramanmaraş", "Mardin", "Muğla", "Muş", "Nevşehir",
  "Niğde", "Ordu", "Rize", "Sakarya", "Samsun", "Siirt", "Sinop", "Sivas", "Tekirdağ", "Tokat",
  "Trabzon", "Tunceli", "Şanlıurfa", "Uşak", "Van", "Yozgat", "Zonguldak", "Aksaray", "Bayburt", "Karaman",
  "Kırıkkale", "Batman", "Şırnak", "Bartın", "Ardahan", "Iğdır", "Yalova", "Karabük", "Kilis", "Osmaniye",
  "Düzce",
];

export function provinceName(code: string | null) {
  if (!code) return null;
  return PROVINCES[Number(code) - 1] ?? null;
}

const day = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);

export async function getDisabilityStatus(today = new Date()) {
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      profile: { select: { company: { select: { id: true, name: true } } } },
      payrollWageCard: { select: { disabilityDegree: true, isActive: true } },
      payrollPersonnelCard: {
        select: {
          disabilityRate: true,
          disabilityReportDate: true,
          disabilityReportUntil: true,
          applyDisabilityDeduction: true,
          dependentDisabilityDegree: true,
          disabledChildCare: true,
          insuranceGroup: true,
        },
      },
      payrollSgkPerson: { select: { kanunNo: true } },
    },
  });
  const workplaceOf = await resolveSgkWorkplaces(users.map((user) => user.id));
  const workplaceIds = [...new Set([...workplaceOf.values()].filter((id): id is number => id != null))];
  const workplaces = await prisma.payrollSgkWorkplace.findMany({
    where: { id: { in: workplaceIds } },
    select: { id: true, name: true, sicilNo: true },
  });
  const sicilOf = new Map(workplaces.map((w) => [w.id, w.sicilNo]));

  const soon = new Date(today.getTime() + 60 * 86_400_000);
  const groups = new Map<
    string,
    { companyId: number | null; company: string | null; provinceCode: string | null; workers: number; disabled: number }
  >();
  const people: Array<{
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
  }> = [];
  const dependents: Array<{ userId: number; sicilNo: string; name: string; degree: number }> = [];
  // Engelli / süreğen hastalıklı çocuk izni: bu yıl puantajlara giren günler
  // Bu yılın puantajlarında fazla mesai, gece, hafta sonu ve resmi tatil çalışması
  const extraSheets = await prisma.payrollTimesheet.groupBy({
    by: ["userId"],
    where: { period: { year: today.getUTCFullYear() } },
    _sum: { overtimeMinutes: true, overtime2Minutes: true, nightWorkMinutes: true, weekendWorkMinutes: true, holidayWorkDays: true },
  });
  const extraWorkOf = new Map<number, string>();
  for (const row of extraSheets) {
    const s = row._sum;
    const hours = ((s.overtimeMinutes ?? 0) + (s.overtime2Minutes ?? 0) + (s.weekendWorkMinutes ?? 0)) / 60;
    const night = (s.nightWorkMinutes ?? 0) / 60;
    const parts = [
      hours > 0 ? `${hours.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} saat fazla / hafta sonu mesaisi` : null,
      night > 0 ? `${night.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} saat gece çalışması` : null,
      (s.holidayWorkDays ?? 0) > 0 ? `${s.holidayWorkDays} gün resmi tatil çalışması` : null,
    ].filter(Boolean);
    if (parts.length) extraWorkOf.set(row.userId, parts.join(", "));
  }
  const childCareSheets = await prisma.payrollTimesheet.groupBy({
    by: ["userId"],
    where: { period: { year: today.getUTCFullYear() }, childCareLeaveDays: { gt: 0 } },
    _sum: { childCareLeaveDays: true },
  });
  const childCareUsed = new Map(childCareSheets.map((row) => [row.userId, Number(row._sum.childCareLeaveDays ?? 0)]));
  const childCare: Array<{ userId: number; sicilNo: string; name: string; eligible: boolean; used: number; remaining: number; warnings: string[] }> = [];

  for (const user of users) {
    const company = user.profile?.company ?? null;
    const workplaceId = workplaceOf.get(user.id) ?? null;
    const provinceCode = provinceCodeOf(workplaceId ? sicilOf.get(workplaceId) : null);
    const key = `${company?.id ?? "none"}|${provinceCode ?? "?"}`;
    const group = groups.get(key) ?? { companyId: company?.id ?? null, company: company?.name ?? null, provinceCode, workers: 0, disabled: 0 };
    group.workers += 1;

    const card = user.payrollPersonnelCard;
    const rate = card?.disabilityRate ?? null;
    const degree = rate != null ? disabilityDegreeOf(rate) : (user.payrollWageCard?.disabilityDegree ?? 0);
    if (degree > 0) {
      const until = card?.disabilityReportUntil ?? null;
      const expired = Boolean(until && until < today);
      if (!expired) group.disabled += 1;
      const kanunNo = user.payrollSgkPerson?.kanunNo ?? null;
      const warnings: string[] = [];
      if (expired) warnings.push("Süreli raporun süresi doldu: yeni rapor alınana kadar engellilik indirimi uygulanmaz.");
      else if (until && until < soon) warnings.push(`Raporun süresi ${day(until)} tarihinde doluyor.`);
      if (rate == null) warnings.push("Rapordaki oran girilmemiş (Personel Kartı → Engellilik).");
      if (card && !card.applyDisabilityDeduction) warnings.push("Engellilik indirimi kapalı (Personel Kartı).");
      if (expired && kanunNo === "14857") {
        warnings.push("Rapor bittiği için 14857 teşviki bordroda uygulanmıyor: yeni rapor tarihini girin ya da kanun no'yu değiştirin.");
      } else if (!expired && kanunNo !== "14857") {
        warnings.push("Kanun no 14857 değil: engelli prim teşviki kullanılmıyor (Ücret Kartı → kanun no).");
      }
      const extra = extraWorkOf.get(user.id);
      if (extra) {
        warnings.push(`${today.getUTCFullYear()} puantajlarında ${extra}: engelli çalışana sağlığına uygun olmayan fazla çalışma yaptırılmamalı.`);
      }
      people.push({
        userId: user.id,
        sicilNo: sicilNo(user.id),
        name: `${user.firstName} ${user.lastName}`,
        company: company?.name ?? null,
        province: provinceName(provinceCode),
        degree,
        rate,
        reportDate: day(card?.disabilityReportDate),
        reportUntil: day(until),
        applyDeduction: card?.applyDisabilityDeduction ?? true,
        kanunNo,
        warnings,
      });
    }
    const careUsed = childCareUsed.get(user.id) ?? 0;
    if (card?.disabledChildCare || careUsed > 0) {
      const eligible = card?.disabledChildCare === true;
      childCare.push({
        userId: user.id,
        sicilNo: sicilNo(user.id),
        name: `${user.firstName} ${user.lastName}`,
        eligible,
        used: careUsed,
        remaining: Math.max(0, CHILD_CARE_YEARLY_DAYS - careUsed),
        warnings: [
          ...(eligible ? [] : ["Personel Kartı'nda işaretli değil"]),
          ...(careUsed > CHILD_CARE_YEARLY_DAYS ? [`Yıllık ${CHILD_CARE_YEARLY_DAYS} gün aşıldı`] : []),
        ],
      });
    }
    if ((card?.dependentDisabilityDegree ?? 0) > 0) {
      dependents.push({
        userId: user.id,
        sicilNo: sicilNo(user.id),
        name: `${user.firstName} ${user.lastName}`,
        degree: card!.dependentDisabilityDegree,
      });
    }
    groups.set(key, group);
  }

  const year = today.getUTCFullYear();
  const general = quotaRule(year, null);
  const quota = [...groups.values()]
    .map((g) => {
      const rule = quotaRule(year, g.companyId);
      const penalty = rule.penalty;
      const required = requiredDisabled(g.workers, rule);
      const missing = Math.max(0, required - g.disabled);
      return {
        company: g.company,
        provinceCode: g.provinceCode,
        province: provinceName(g.provinceCode),
        workers: g.workers,
        threshold: rule.threshold,
        percent: rule.percent,
        disabled: g.disabled,
        required,
        missing,
        /** Eksik × aylık ceza (bilinen yıllar için) */
        monthlyPenalty: penalty && missing > 0 ? (Number(penalty) * missing).toFixed(2) : null,
      };
    })
    .sort((a, b) => (a.company ?? "~").localeCompare(b.company ?? "~", "tr") || (a.province ?? "~").localeCompare(b.province ?? "~", "tr"));

  return {
    asOf: day(today),
    rate: general.percent / 100,
    threshold: general.threshold,
    penaltyPerPerson: general.penalty,
    quota,
    people: people.sort((a, b) => a.name.localeCompare(b.name, "tr")),
    dependents: dependents.sort((a, b) => a.name.localeCompare(b.name, "tr")),
    childCare: childCare.sort((a, b) => a.name.localeCompare(b.name, "tr")),
    childCareLimit: CHILD_CARE_YEARLY_DAYS,
  };
}
