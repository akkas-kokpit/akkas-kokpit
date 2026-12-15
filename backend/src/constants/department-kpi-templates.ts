/**
 * Departman KPI şablonları (Akkaş Group KPI önerisi, 2. bölüm).
 * Bir şablon bir ekibe uygulanınca KPI'lar o ekibe kopyalanır; sonra ekip
 * bazında hedef ve ağırlıklar değiştirilebilir. Ağırlıklar toplamı 100.
 *
 * source: sistem kaydından otomatik ölçülenler (OFFER_COUNT, OFFER_CONVERSION,
 * VISIT_COUNT, REPORT_RATE); MANUAL olanların gerçekleşenini ekip yöneticisi girer.
 * direction: LOWER_IS_BETTER olanlarda (hata, süre, maliyet) düşük değer iyidir.
 * Hedefler başlangıç önerisidir; ilk aylarda gerçek değerlere göre güncellenmelidir.
 */

export type KpiTemplateItem = {
  name: string;
  description: string;
  unit: string;
  direction: "HIGHER_IS_BETTER" | "LOWER_IS_BETTER";
  source:
    | "MANUAL"
    | "OFFER_COUNT"
    | "OFFER_CONVERSION"
    | "VISIT_COUNT"
    | "REPORT_RATE"
    | "TASK_DONE_COUNT"
    | "TASK_ON_TIME_RATE";
  target: number;
  weight: number;
  /** Verilmezse birime göre: bkz. defaultScaleTarget */
  scaleTarget?: boolean;
};

/** Oranlanmayan birimler: oran, puan, ortalama süre ve maliyet */
const UNSCALED_UNITS = new Set(["%", "puan", "saat", "gün", "dk", "dakika", "tl", "₺"]);

/**
 * Hedef dönemin uzunluğuyla çarpılsın mı? Adet gibi birikenler evet
 * (3 aylık dönemde 3 katı); oran, puan, ortalama süre, maliyet hayır.
 */
export const defaultScaleTarget = (unit: string) =>
  !UNSCALED_UNITS.has(unit.trim().toLocaleLowerCase("tr-TR"));

export type KpiTemplate = {
  key: string;
  name: string;
  focus: string;
  items: KpiTemplateItem[];
};

const H = "HIGHER_IS_BETTER" as const;
const L = "LOWER_IS_BETTER" as const;

export const DEPARTMENT_KPI_TEMPLATES: KpiTemplate[] = [
  {
    key: "sales",
    name: "Satış ve iş geliştirme",
    focus: "Yeni müşteri kazanımı ve satışa dönüşüm oranı",
    items: [
      { name: "Yeni müşteri kazanımı", description: "Aylık yeni müşteri sayısı", unit: "müşteri", direction: H, source: "MANUAL", target: 5, weight: 20 },
      { name: "Teklif sayısı", description: "Hazırlanan teklif sayısı (Teklifler modülünden)", unit: "teklif", direction: H, source: "OFFER_COUNT", target: 20, weight: 15 },
      { name: "Teklif dönüşüm oranı", description: "Sözleşmeye dönen teklif / toplam teklif (Teklifler modülünden)", unit: "%", direction: H, source: "OFFER_CONVERSION", target: 25, weight: 20 },
      { name: "Ciro hedefi", description: "Gerçekleşen ciro / hedef ciro", unit: "%", direction: H, source: "MANUAL", target: 100, weight: 15 },
      { name: "Yeni iş fırsatları", description: "Oluşturulan potansiyel müşteri sayısı", unit: "fırsat", direction: H, source: "MANUAL", target: 10, weight: 10 },
      { name: "Müşteri takibi", description: "Yapılan müşteri görüşmeleri (Müşteri ziyaretlerinden)", unit: "görüşme", direction: H, source: "VISIT_COUNT", target: 40, weight: 10 },
      { name: "Tahsilat başarısı", description: "Vadesinde tahsil edilen tutar oranı", unit: "%", direction: H, source: "MANUAL", target: 90, weight: 10 },
    ],
  },
  {
    key: "software",
    name: "Yazılım ve teknoloji",
    focus: "Zamanında, kaliteli ve sürdürülebilir yazılım teslimi",
    items: [
      { name: "İş tamamlama", description: "Planlanan geliştirmelerin tamamlanma oranı", unit: "%", direction: H, source: "MANUAL", target: 90, weight: 20 },
      { name: "Zamanında teslim", description: "Termininde bitirilen görev oranı", unit: "%", direction: H, source: "MANUAL", target: 90, weight: 20 },
      { name: "Hata oranı", description: "Canlıya alınan yazılımlardaki hata sayısı", unit: "hata", direction: L, source: "MANUAL", target: 5, weight: 15 },
      { name: "Hata çözüm süresi", description: "Bildirilen hatanın ortalama çözülme süresi", unit: "saat", direction: L, source: "MANUAL", target: 24, weight: 15 },
      { name: "Kod kalitesi", description: "Kod inceleme ve teknik standartlara uyum", unit: "%", direction: H, source: "MANUAL", target: 90, weight: 10 },
      { name: "Dokümantasyon", description: "Tamamlanan teknik dokümantasyon oranı", unit: "%", direction: H, source: "MANUAL", target: 80, weight: 10 },
      { name: "Üretkenlik", description: "Tamamlanan işlerin efor ve karmaşıklık bazında değerlendirmesi (satır / görev adedi değil)", unit: "puan", direction: H, source: "MANUAL", target: 80, weight: 10 },
    ],
  },
  {
    key: "consulting",
    name: "Danışmanlık ve proje yönetimi",
    focus: "Proje başarısı, müşteri memnuniyeti ve kârlılık",
    items: [
      { name: "Proje ilerleme oranı", description: "Gerçekleşen / planlanan ilerleme", unit: "%", direction: H, source: "MANUAL", target: 100, weight: 20 },
      { name: "Proje zamanında teslim", description: "Zamanında tamamlanan proje oranı", unit: "%", direction: H, source: "MANUAL", target: 90, weight: 15 },
      { name: "Müşteri memnuniyeti", description: "Müşteri değerlendirme puanı (100 üzerinden)", unit: "puan", direction: H, source: "MANUAL", target: 85, weight: 20 },
      { name: "Rapor teslimi", description: "Zamanında teslim edilen rapor oranı", unit: "%", direction: H, source: "MANUAL", target: 95, weight: 10 },
      { name: "İş geliştirme katkısı", description: "Oluşturulan yeni proje ve fırsatlar", unit: "fırsat", direction: H, source: "MANUAL", target: 2, weight: 10 },
      { name: "Revizyon oranı", description: "Yeniden düzenlenmesi gereken iş oranı", unit: "%", direction: L, source: "MANUAL", target: 10, weight: 10 },
      { name: "Proje kârlılığı", description: "Proje geliri / proje maliyeti", unit: "%", direction: H, source: "MANUAL", target: 130, weight: 15 },
    ],
  },
  {
    key: "finance",
    name: "Finans ve muhasebe",
    focus: "Tahsilat, doğruluk ve bütçe kontrolü",
    items: [
      { name: "Tahsilat takibi", description: "Vadesinde tahsilat oranı", unit: "%", direction: H, source: "MANUAL", target: 90, weight: 20 },
      { name: "Ödeme planı", description: "Zamanında yapılan ödemeler", unit: "%", direction: H, source: "MANUAL", target: 95, weight: 20 },
      { name: "Raporlama", description: "Aylık finansal raporların zamanında hazırlanması", unit: "%", direction: H, source: "MANUAL", target: 100, weight: 15 },
      { name: "Muhasebe doğruluğu", description: "Hatalı işlem sayısı", unit: "işlem", direction: L, source: "MANUAL", target: 3, weight: 15 },
      { name: "Bütçe kontrolü", description: "Bütçe-gerçekleşme sapması", unit: "%", direction: L, source: "MANUAL", target: 5, weight: 15 },
      { name: "Alacak takibi", description: "Gecikmiş alacakların takip oranı", unit: "%", direction: H, source: "MANUAL", target: 90, weight: 15 },
    ],
  },
  {
    key: "hr",
    name: "İnsan kaynakları ve idari işler",
    focus: "Personel devamlılığı, memnuniyet ve idari işlerin zamanında yapılması",
    items: [
      { name: "Personel devamlılığı", description: "Devamsızlık oranı", unit: "%", direction: L, source: "MANUAL", target: 3, weight: 20 },
      { name: "İşe alım süresi", description: "Pozisyonun doldurulma süresi", unit: "gün", direction: L, source: "MANUAL", target: 30, weight: 15 },
      { name: "Eğitim", description: "Kişi başı eğitim saati (aylık)", unit: "saat", direction: H, source: "MANUAL", target: 4, weight: 15, scaleTarget: true },
      { name: "Personel memnuniyeti", description: "Çalışan memnuniyet puanı (100 üzerinden)", unit: "puan", direction: H, source: "MANUAL", target: 80, weight: 20 },
      { name: "İdari işlerin tamamlanması", description: "Zamanında tamamlanan talepler", unit: "%", direction: H, source: "MANUAL", target: 90, weight: 20 },
      { name: "Personel devir oranı", description: "Çalışan ayrılma oranı", unit: "%", direction: L, source: "MANUAL", target: 2, weight: 10 },
    ],
  },
  {
    key: "marketing",
    name: "Pazarlama ve dijital iletişim",
    focus: "Pazarlamanın gerçek müşteri ve satış katkısı (yalnızca paylaşım sayısı değil)",
    items: [
      { name: "İçerik üretimi", description: "Aylık içerik ve paylaşım sayısı", unit: "içerik", direction: H, source: "MANUAL", target: 20, weight: 10 },
      { name: "Erişim", description: "Sosyal medya erişim miktarı", unit: "kişi", direction: H, source: "MANUAL", target: 10000, weight: 10 },
      { name: "Etkileşim", description: "Etkileşim oranı", unit: "%", direction: H, source: "MANUAL", target: 3, weight: 15 },
      { name: "Potansiyel müşteri", description: "Pazarlamadan gelen müşteri adayları", unit: "aday", direction: H, source: "MANUAL", target: 20, weight: 25 },
      { name: "Web sitesi performansı", description: "Ziyaretçi dönüşüm oranı", unit: "%", direction: H, source: "MANUAL", target: 2, weight: 15 },
      { name: "Kampanya başarısı", description: "Kampanya başına müşteri kazanım maliyeti", unit: "TL", direction: L, source: "MANUAL", target: 500, weight: 25 },
    ],
  },
];
