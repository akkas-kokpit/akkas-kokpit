export type KpiCategory =
  | "ATTENDANCE"
  | "DAILY_REPORT"
  | "CHECKUP"
  | "SALES_VISIT"
  | "OFFER";

export type KpiDirection =
  | "HIGHER_IS_BETTER"
  | "LOWER_IS_BETTER";

export interface KpiDefinitionConfig {
  code: string;
  name: string;
  description: string;
  category: KpiCategory;
  requiredPermission: string;
  unit: string;
  direction: KpiDirection;
}

export const KPI_DEFINITIONS: KpiDefinitionConfig[] = [
  {
    code: "ATTENDANCE_COMPLETION_RATE",
    name: "Mesai Tamamlama Oranı",
    description: "Beklenen net çalışma süresinin tamamlanma oranı.",
    category: "ATTENDANCE",
    requiredPermission: "pdks:manage",
    unit: "PERCENT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "ATTENDANCE_MISSING_MINUTES",
    name: "Eksik Çalışma Süresi",
    description: "Geçerli izinler düşüldükten sonra eksik kalan çalışma süresi.",
    category: "ATTENDANCE",
    requiredPermission: "pdks:manage",
    unit: "MINUTE",
    direction: "LOWER_IS_BETTER",
  },
  {
    code: "ATTENDANCE_PARTICIPATION_RATE",
    name: "Mesaiye Katılım Oranı",
    description: "Çalışılması gereken günlerde mesaiye katılım oranı.",
    category: "ATTENDANCE",
    requiredPermission: "pdks:manage",
    unit: "PERCENT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "DAILY_REPORT_SUBMISSION_RATE",
    name: "Günlük Rapor Gönderme Oranı",
    description: "Rapor yükümlülüğü bulunan günlerde gönderilen günlük rapor oranı.",
    category: "DAILY_REPORT",
    requiredPermission: "my-report:write",
    unit: "PERCENT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "DAILY_REPORT_MISSING_DAYS",
    name: "Gönderilmeyen Günlük Rapor",
    description: "Rapor gönderilmesi gerektiği halde gönderilmeyen gün sayısı.",
    category: "DAILY_REPORT",
    requiredPermission: "my-report:write",
    unit: "DAY",
    direction: "LOWER_IS_BETTER",
  },
  {
    code: "CHECKUP_CREATED_COUNT",
    name: "Oluşturulan Check-Up Formu",
    description: "Personel tarafından oluşturulan teşvik Check-Up formu sayısı.",
    category: "CHECKUP",
    requiredPermission: "checkup:manage",
    unit: "COUNT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "CHECKUP_REPORT_COUNT",
    name: "Hazırlanan Check-Up Raporu",
    description: "Personel tarafından hazırlanan Check-Up raporu sayısı.",
    category: "CHECKUP",
    requiredPermission: "checkup:report",
    unit: "COUNT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "SALES_VISIT_TOTAL_COUNT",
    name: "Toplam Müşteri Görüşmesi",
    description: "Personelin gerçekleştirdiği müşteri görüşmelerinin toplamı.",
    category: "SALES_VISIT",
    requiredPermission: "sales-visits:write",
    unit: "COUNT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "SALES_VISIT_IN_PERSON_COUNT",
    name: "Yüz Yüze Müşteri Görüşmesi",
    description: "Gerçekleştirilen yüz yüze müşteri görüşmesi sayısı.",
    category: "SALES_VISIT",
    requiredPermission: "sales-visits:write",
    unit: "COUNT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "SALES_VISIT_ONLINE_COUNT",
    name: "Online Müşteri Görüşmesi",
    description: "Gerçekleştirilen online müşteri görüşmesi sayısı.",
    category: "SALES_VISIT",
    requiredPermission: "sales-visits:write",
    unit: "COUNT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "SALES_VISIT_PHONE_COUNT",
    name: "Telefon Görüşmesi",
    description: "Gerçekleştirilen telefon görüşmesi sayısı.",
    category: "SALES_VISIT",
    requiredPermission: "sales-visits:write",
    unit: "COUNT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "SALES_VISIT_REPORT_COUNT",
    name: "Gönderilen Müşteri Ziyaret Raporu",
    description: "Gönderimi tamamlanmış müşteri ziyaret raporu sayısı.",
    category: "SALES_VISIT",
    requiredPermission: "sales-visits:write",
    unit: "COUNT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "OFFER_CREATED_COUNT",
    name: "Hazırlanan Teklif",
    description: "Personel tarafından oluşturulan teklif sayısı.",
    category: "OFFER",
    requiredPermission: "offers:create",
    unit: "COUNT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "OFFER_SENT_COUNT",
    name: "Gönderilen Teklif",
    description: "Müşteriye gönderilen teklif sayısı.",
    category: "OFFER",
    requiredPermission: "offers:create",
    unit: "COUNT",
    direction: "HIGHER_IS_BETTER",
  },
  {
    code: "OFFER_CONTRACTED_COUNT",
    name: "Sözleşmeye Dönüşen Teklif",
    description: "Sözleşmeye dönüşmüş teklif sayısı.",
    category: "OFFER",
    requiredPermission: "offers:create",
    unit: "COUNT",
    direction: "HIGHER_IS_BETTER",
  },
];
