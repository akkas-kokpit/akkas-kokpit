import { prisma } from "../../config/env.js";
import { resolveSgkWorkplaces } from "./payroll-sgk-workplace.service.js";
import { disabilityDegreeOf, sicilNo } from "./payroll.service.js";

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

/** Özel sektör kontenjan oranı ve 2026 aylık idari para cezası (kişi başı) */
export const QUOTA_RATE = 0.03;
export const QUOTA_THRESHOLD = 50;
const PENALTY_BY_YEAR: Record<number, string> = { 2026: "37748.00" };

/** Yarımdan az kesir atılır, yarım ve fazlası tama yuvarlanır */
export function requiredDisabled(workers: number) {
  if (workers < QUOTA_THRESHOLD) return 0;
  return Math.floor(workers * QUOTA_RATE + 0.5);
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
    { company: string | null; provinceCode: string | null; workers: number; disabled: number }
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

  for (const user of users) {
    const company = user.profile?.company ?? null;
    const workplaceId = workplaceOf.get(user.id) ?? null;
    const provinceCode = provinceCodeOf(workplaceId ? sicilOf.get(workplaceId) : null);
    const key = `${company?.id ?? "none"}|${provinceCode ?? "?"}`;
    const group = groups.get(key) ?? { company: company?.name ?? null, provinceCode, workers: 0, disabled: 0 };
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
      if (kanunNo !== "14857") {
        warnings.push("Kanun no 14857 değil: engelli prim teşviki kullanılmıyor (Ücret Kartı → kanun no).");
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

  const penalty = PENALTY_BY_YEAR[today.getUTCFullYear()] ?? null;
  const quota = [...groups.values()]
    .map((g) => {
      const required = requiredDisabled(g.workers);
      const missing = Math.max(0, required - g.disabled);
      return {
        company: g.company,
        provinceCode: g.provinceCode,
        province: provinceName(g.provinceCode),
        workers: g.workers,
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
    rate: QUOTA_RATE,
    threshold: QUOTA_THRESHOLD,
    penaltyPerPerson: penalty,
    quota,
    people: people.sort((a, b) => a.name.localeCompare(b.name, "tr")),
    dependents: dependents.sort((a, b) => a.name.localeCompare(b.name, "tr")),
  };
}
