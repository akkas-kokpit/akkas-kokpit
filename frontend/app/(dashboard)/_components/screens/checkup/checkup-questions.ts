import type { CheckupData, YesNo } from "@/lib/checkups";

type KeysOfType<T> = {
  [K in keyof CheckupData]: CheckupData[K] extends T ? K : never;
}[keyof CheckupData];

type YesNoKey = KeysOfType<YesNo>;
/** Tarih alanları (YYYY-AA-GG) */
type DateKey =
  | "capacityReportExpiresAt"
  | "investmentIncentiveStartDate"
  | "investmentIncentiveEndDate";
type TextKey = Exclude<KeysOfType<string | null>, DateKey>;
type CountKey = KeysOfType<number | null>;

type Question = {
  key: YesNoKey;
  label: string;
  /** Formdaki "Var / Yok" soruları */
  hasLabels?: boolean;
  note?: { key: TextKey; placeholder: string; multiline?: boolean };
  /** "Evet" seçilince görünen adet alanı */
  count?: { key: CountKey; label: string };
  /** "Var" seçilince görünen tarih alanları (kapasite raporu bitişi, yatırım süresi) */
  dates?: { key: DateKey; label: string; required?: boolean }[];
};

// ---------------------------------------------------------------
// Sorular (Firma Bilgi Formu ile aynı sırada)
// ---------------------------------------------------------------

const KOSGEB_QUESTIONS: Question[] = [
  {
    key: "kosgebMember",
    label: "KOSGEB üyeliği var mı?",
    hasLabels: true,
    note: { key: "kosgebMemberNote", placeholder: "Açıklama" },
  },
  {
    key: "kosgebSupport",
    label: "KOSGEB desteklerinden yararlanıyor mu?",
    note: { key: "kosgebSupportNote", placeholder: "Hangi destekler?" },
  },
  {
    key: "kosgebProject",
    label: "Daha önce KOSGEB projesi yaptı mı?",
    note: { key: "kosgebProjectNote", placeholder: "Proje adı / yılı" },
  },
  {
    key: "tubitakProject",
    label: "Daha önce TÜBİTAK projesi yaptı mı?",
    note: { key: "tubitakProjectNote", placeholder: "Proje adı / yılı" },
  },
  {
    key: "developmentAgencyProject",
    label: "Daha önce Kalkınma Ajansı projesi yaptı mı?",
    note: {
      key: "developmentAgencyProjectNote",
      placeholder: "Proje adı / yılı",
    },
  },
];

const IP_QUESTIONS: Question[] = [
  {
    key: "hasDesignRegistration",
    label: "Tasarım tescili var mı? Varsa kaç adet vardır?",
    count: { key: "designRegistrationCount", label: "Adet" },
  },
  {
    key: "hasPatent",
    label: "Patenti var mı? Varsa kaç adet vardır?",
    count: { key: "patentCount", label: "Adet" },
  },
  {
    key: "hasUtilityModel",
    label: "Faydalı modeli var mı? Varsa kaç adet vardır?",
    count: { key: "utilityModelCount", label: "Adet" },
  },
  {
    key: "legalConsulting",
    label: "Aylık hukuk danışmanlığı alıyor mu?",
    note: { key: "legalConsultingNote", placeholder: "Açıklama" },
  },
  {
    key: "hasDomesticTrademark",
    label: "Yurt içi tescilli markası var mı?",
    hasLabels: true,
    note: {
      key: "domesticTrademarkNote",
      placeholder: "Marka adı - sınıfları",
      multiline: true,
    },
  },
  {
    key: "hasForeignTrademark",
    label: "Yurt dışı tescilli markası var mı?",
    hasLabels: true,
    note: { key: "foreignTrademarkNote", placeholder: "Marka adı / ülkeler" },
  },
];

const TRADE_QUESTIONS: Question[] = [
  {
    key: "exports",
    label: "İhracat yapıyor mu?",
    note: { key: "exportsNote", placeholder: "Açıklama" },
  },
  {
    key: "carbonFootprintCalculated",
    label:
      "Firmanızın kurumsal veya ürün bazlı karbon ayak izi hesaplamaları yapılmış mıdır?",
    note: {
      key: "carbonFootprintCalculatedNote",
      placeholder: "Açıklama",
    },
  },
  {
    key: "fairParticipation",
    label: "Fuarlara katılım sağlanıyor mu?",
    note: { key: "fairParticipationNote", placeholder: "Hangi fuarlar?" },
  },
  {
    key: "foreignCustomerVisits",
    label: "Yurt dışı müşteri ziyaretleri gerçekleştiriliyor mu?",
    note: { key: "foreignCustomerVisitsNote", placeholder: "Ülkeler / sıklık" },
  },
  {
    key: "foreignTradeSupport",
    label: "Dış ticaret desteklerinden yararlanıyor mu?",
    note: { key: "foreignTradeSupportNote", placeholder: "Hangi destekler?" },
  },

  {
    key: "foreignAdvertising",
    label: "Yurt dışında reklam / tanıtım yapılıyor mu?",
    note: { key: "foreignAdvertisingNote", placeholder: "Açıklama" },
  },

  {
    key: "exportProductTesting",
    label: "İhracat için ürünlerinize test yaptırıyor musunuz?",
    note: { key: "exportProductTestingNote", placeholder: "Açıklama" },
  },
  {
    key: "foreignFacilityPlan",
    label:
      "Yurt dışında ofis, showroom, mağaza veya depo açmayı planlıyor musunuz?",
    note: { key: "foreignFacilityPlanNote", placeholder: "Açıklama" },
  },
];

const DOCUMENT_QUESTIONS: Question[] = [
  {
    key: "hasCapacityReport",
    label: "Kapasite raporu var mı?",
    hasLabels: true,
    note: { key: "capacityReportNote", placeholder: "Açıklama" },
    dates: [{ key: "capacityReportExpiresAt", label: "Bitiş tarihi" }],
  },
  {
    key: "hasIndustryRegistry",
    label: "Sanayi sicil belgesi var mı?",
    hasLabels: true,
    note: { key: "industryRegistryNote", placeholder: "Açıklama" },
  },
  {
    key: "hasInvestmentIncentive",
    label: "Yatırım teşvik belgesi var mı?",
    hasLabels: true,
    note: { key: "investmentIncentiveNote", placeholder: "Açıklama" },
    dates: [
      { key: "investmentIncentiveStartDate", label: "Başlangıç tarihi", required: true },
      { key: "investmentIncentiveEndDate", label: "Bitiş tarihi", required: true },
    ],
  },
];

const EMPLOYMENT_QUESTIONS: Question[] = [
  {
    key: "foreignEmployees",
    label: "Yabancı çalışan var mı? Çalışma izni alındı mı?",
    note: {
      key: "foreignEmployeesNote",
      placeholder: "Kişi sayısı / izin durumu",
    },
  },
  {
    key: "kvkCompliance",
    label: "KVK çalışması yapıldı mı?",
    note: { key: "kvkComplianceNote", placeholder: "Açıklama" },
  },
  {
    key: "insuranceIncentive",
    label: "Sigorta teşviklerinden yararlanıyor mu?",
    note: { key: "insuranceIncentiveNote", placeholder: "Hangi teşvikler?" },
  },
  {
    key: "employmentSupport",
    label: "İlave istihdam, MESEM veya İŞKUR desteklerinden yararlanıyor mu?",
    note: { key: "employmentSupportNote", placeholder: "Hangi destekler?" },
  },
];

const PROFILE_TEXT_FIELDS: {
  key: TextKey;
  label: string;
  placeholder?: string;
}[] = [
  {
    key: "departments",
    label: "İşletmenin sahip olduğu departmanlar nelerdir?",
  },
  {
    key: "otherGovernmentSupports",
    label:
      "Diğer kamu kurum/kuruluşlarından alınan devlet yardımları ve teşvikler nelerdir?",
  },
  {
    key: "competitiveAdvantages",
    label: "Firmanın rakiplerine göre avantaj / dezavantajları",
  },
  {
    key: "targetMarkets",
    label: "Firmanın hedeflediği pazarlar",
    placeholder: "Varsa müşteri isimleri ile birlikte",
  },
  {
    key: "qualityControlTests",
    label:
      "Ürün grupları için yapılan kalite kontroller ve test analizler nelerdir?",
  },
  {
    key: "productionTechnologies",
    label: "Firmada kullanılan üretim teknolojileri nelerdir?",
  },
  { key: "softwareUsed", label: "Firmada kullanılan yazılımlar nelerdir?" },
];

const GLOBAL_QUESTION: Question = {
  key: "globalCompanyRelations",
  label: "Küresel bir firma ile çalışılıyor mu?",
  note: {
    key: "globalCompanyRelationsNote",
    placeholder: "Hangi firma(lar)?",
  },
};

/** Firma profili bölümünün en sonundaki soru */
const TRAINING_QUESTION: Question = {
  key: "externalTraining",
  label: "Firmanın dışarıdan aldığı eğitim hizmetleri var mı? Varsa neler?",
  note: {
    key: "externalTrainingNote",
    placeholder: "Alınan eğitim hizmetleri",
    multiline: true,
  },
};

export {
  KOSGEB_QUESTIONS,
  IP_QUESTIONS,
  TRADE_QUESTIONS,
  DOCUMENT_QUESTIONS,
  EMPLOYMENT_QUESTIONS,
  PROFILE_TEXT_FIELDS,
  GLOBAL_QUESTION,
  TRAINING_QUESTION,
};

export type { Question };
