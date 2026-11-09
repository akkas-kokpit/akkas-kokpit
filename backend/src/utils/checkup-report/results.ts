import type { CheckupData } from "../../types/checkup.js";

/**
 * Raporun "SONUÇLAR" bölümü: formdaki cevaplara göre her konu için
 * tespit ve öneri cümleleri.
 *
 * Cümleleri değiştirmek için sadece bu dosyayı düzenlemeniz yeterli.
 * Her konu bir satır olur; maddesi olmayan konu rapora hiç yazılmaz.
 * Parantez içindeki bölüm numaraları sabit rapordaki başlıklardır.
 */

export type ResultRow = {
  /** Tablonun sol sütunu: "KOSGEB", "KALİTE BELGELERİ" vb. */
  topic: string;
  /** Sağ sütundaki maddeler */
  items: string[];
};

type Values = Pick<CheckupData, keyof CheckupData>;

// ---------------------------------------------------------------
// Yardımcılar
// ---------------------------------------------------------------

/** "62.01.01" → 62 (NACE bölüm numarası) */
function naceDivision(nace: string | null): number | null {
  const match = nace?.trim().match(/^(\d{1,2})/);
  return match ? Number(match[1]) : null;
}

/** İmalat sanayi: NACE 10–33 */
function isManufacturing(values: Values): boolean {
  const division = naceDivision(values.naceCode);
  return division !== null && division >= 10 && division <= 33;
}

/** KOSGEB'in öncelikli sektörleri: imalat, 61, 62, 63, 72 */
function isKosgebPrioritySector(values: Values): boolean {
  const division = naceDivision(values.naceCode);
  return isManufacturing(values) || [61, 62, 63, 72].includes(division ?? -1);
}

function isFoodSector(values: Values): boolean {
  return [10, 11, 56].includes(naceDivision(values.naceCode) ?? -1);
}

function isItSector(values: Values): boolean {
  return [58, 61, 62, 63].includes(naceDivision(values.naceCode) ?? -1);
}

/** Not girildiyse " (not)" ekler */
function withNote(note: string | null): string {
  const text = note?.trim();
  return text ? ` (${text.replace(/[.\s]+$/, "")})` : "";
}

/** Gün farkı: bugünden tarihe kaç gün var (geçmişse negatif) */
function daysUntil(date: string): number {
  const target = Date.parse(`${date}T00:00:00Z`);
  const today = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.round((target - today) / 86_400_000);
}

function formatDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}.${month}.${year}`;
}

// ---------------------------------------------------------------
// Konular
// ---------------------------------------------------------------

function kosgeb(v: Values): string[] {
  const items: string[] = [];

  if (v.kosgebMember === false) {
    items.push(
      "Firmanızın KOSGEB veri tabanına kaydı bulunmamaktadır. KOSGEB desteklerinden yararlanabilmek için öncelikle KOSGEB kaydının yapılması ve KOBİ beyannamesinin onaylatılması gerekmektedir.",
    );
  } else if (v.kosgebMember === true) {
    items.push(
      `Firmanız KOSGEB veri tabanına kayıtlıdır${withNote(v.kosgebMemberNote)}. Destek başvurularında işletme beyanının güncel olması şartı arandığından beyanın her yıl yenilenmesi gerekmektedir.`,
    );
  }

  if (v.kosgebSupport === false) {
    items.push(
      "Daha önce KOSGEB desteklerinden yararlanılmamıştır. Firmanızın ölçeği ve faaliyet alanı dikkate alınarak raporun 1. bölümünde yer alan destek programlarına başvuru yapılması önerilmektedir.",
    );
  } else if (v.kosgebSupport === true) {
    items.push(
      `Daha önce KOSGEB desteklerinden yararlanılmıştır${withNote(v.kosgebSupportNote)}. Yararlanılan programların üst limitleri dikkate alınarak yeni dönem programlarına başvuru imkânı değerlendirilmelidir.`,
    );
  }

  if (v.kosgebProject === true) {
    items.push(
      `Firmanızın KOSGEB destekli proje deneyimi bulunmaktadır${withNote(v.kosgebProjectNote)}.`,
    );
  }

  if (isKosgebPrioritySector(v)) {
    items.push(
      "Firmanızın faaliyet alanı, KOSGEB'in öncelikli sektörleri arasında yer almaktadır. Ölçek büyütme, makine-teçhizat ve dijital dönüşüm yatırımları için Kapasite Geliştirme Destek Programı (1.2) ile KOBİ Dijital Dönüşüm Destek Programı (1.4) değerlendirilebilir.",
    );
  }

  if (v.exports === true || v.exports === false) {
    items.push(
      v.exports
        ? "İhracat yapan işletmeler için Küresel Rekabetçilik Destek Programı (1.3) kapsamında yurt dışı pazarlara yönelik faaliyetler desteklenmektedir."
        : "İhracata başlamayı planlayan işletmeler için Küresel Rekabetçilik Destek Programı (1.3) kapsamındaki destekler değerlendirilebilir.",
    );
  }

  return items;
}

function rdAndProjects(v: Values): string[] {
  const items: string[] = [];

  if (v.tubitakProject === false) {
    items.push(
      "Daha önce TÜBİTAK destekli proje yürütülmemiştir. Firmanızın geliştirmeyi planladığı yeni ürün ve süreçler için 1507 KOBİ Ar-Ge Başlangıç Destek Programı (2.2) ile 1501 Sanayi Ar-Ge Projeleri Destekleme Programı (2.1) değerlendirilebilir.",
    );
  } else if (v.tubitakProject === true) {
    items.push(
      `Firmanız daha önce TÜBİTAK destekli proje yürütmüştür${withNote(v.tubitakProjectNote)}. Yeni Ar-Ge projeleri için 1501 Sanayi Ar-Ge Projeleri Destekleme Programı (2.1) kapsamında başvuru yapılabilir.`,
    );
  }

  if (v.hasRAndDCenter === true) {
    items.push(
      `Firmanızın Ar-Ge / Tasarım Merkezi bulunmaktadır${withNote(v.hasRAndDCenterNote)}. Merkez kapsamında sağlanan vergi ve sigorta primi avantajlarının eksiksiz kullanıldığı kontrol edilmelidir.`,
    );
  } else if (v.hasRAndDCenter === false && (v.engineerCount ?? 0) >= 10) {
    items.push(
      `Firmanızda ${v.engineerCount} mühendis istihdam edilmektedir. Ar-Ge personeli sayısı dikkate alınarak Ar-Ge veya Tasarım Merkezi kurulması koşullarının değerlendirilmesi önerilmektedir.`,
    );
  }

  if (v.hasTechnogirisimBadge === true) {
    items.push(
      "Firmanızın Teknogirişim Rozeti bulunmaktadır. Bu rozete sahip işletmeler için KOSGEB programlarında kuruluş yaşı ve hızlı büyüme şartları aranmamaktadır.",
    );
  }

  if (v.developmentAgencyProject === false) {
    items.push(
      "Daha önce kalkınma ajansı destekli proje yürütülmemiştir. Bölgenizdeki kalkınma ajansının mali destek programları açıldığında, programın önceliklerine uygun proje hazırlanması önerilmektedir.",
    );
  } else if (v.developmentAgencyProject === true) {
    items.push(
      `Firmanız kalkınma ajansı destekli proje yürütmüştür${withNote(v.developmentAgencyProjectNote)}.`,
    );
  }

  if (v.carbonFootprintCalculated === false && isManufacturing(v)) {
    items.push(
      "Firmanızın karbon ayak izi hesaplanmamıştır. Yeşil dönüşüm yatırımları için 1832 Sanayide Yeşil Dönüşüm Destek Programı (2.4) değerlendirilebilir.",
    );
  }

  return items;
}

function investmentIncentive(v: Values): string[] {
  const items: string[] = [];

  if (v.hasInvestmentIncentive === false) {
    items.push(
      "Firmanızın yatırım teşvik belgesi bulunmamaktadır. Planlanan makine-teçhizat ve tesis yatırımlarında KDV istisnası, gümrük vergisi muafiyeti, vergi indirimi ve sigorta primi işveren hissesi desteği gibi avantajlardan yararlanabilmek için yatırıma başlanmadan önce teşvik belgesi başvurusu yapılmalıdır (3. bölüm).",
    );
  } else if (v.hasInvestmentIncentive === true) {
    items.push(
      `Firmanızın yatırım teşvik belgesi bulunmaktadır${withNote(v.investmentIncentiveNote)}. Belgenin süresi, yatırımın gerçekleşme durumu ve tamamlama vizesi takip edilmelidir.`,
    );
  }

  if (v.isInOSB === true) {
    items.push(
      "Firmanız organize sanayi bölgesinde yer almaktadır. OSB'lerde gerçekleştirilen yatırımlara sağlanan ek avantajlar raporun 3.4.3 bölümünde açıklanmıştır.",
    );
  }

  if (v.hasCapacityReport === false) {
    items.push(
      "Firmanızın kapasite raporu bulunmamaktadır. Yatırım teşvik belgesi ve birçok destek başvurusunda istendiğinden, bağlı bulunduğunuz sanayi odasından kapasite raporu alınması önerilmektedir.",
    );
  } else if (v.hasCapacityReport === true && v.capacityReportExpiresAt) {
    const days = daysUntil(v.capacityReportExpiresAt);
    if (days < 0) {
      items.push(
        `Firmanızın kapasite raporunun süresi ${formatDate(v.capacityReportExpiresAt)} tarihinde dolmuştur. Raporun yenilenmesi gerekmektedir.`,
      );
    } else if (days <= 180) {
      items.push(
        `Firmanızın kapasite raporu ${formatDate(v.capacityReportExpiresAt)} tarihinde sona erecektir. Yenileme işlemlerinin süresi dolmadan başlatılması önerilmektedir.`,
      );
    }
  }

  if (v.hasIndustryRegistry === false && isManufacturing(v)) {
    items.push(
      "Firmanızın sanayi sicil belgesi bulunmamaktadır. 6948 sayılı Sanayi Sicili Kanunu gereği sanayi işletmelerinin sanayi sicil belgesi alması zorunludur.",
    );
  }

  return items;
}

function exportSupports(v: Values): string[] {
  const items: string[] = [];

  if (v.exports === false) {
    items.push(
      "Firmanız ihracat yapmamaktadır. Hedef pazarların belirlenmesi için Yurt Dışı Pazar Araştırması Desteği (4.5) ve Yurt Dışı Fuar Desteği (4.6) ile ihracat sürecine başlanabilir.",
    );
    return items;
  }

  if (v.exports !== true) return items;

  const details = [
    v.exportCountries?.trim(),
    v.exportSharePercent !== null
      ? `ihracatın satışlara oranı %${v.exportSharePercent}`
      : null,
  ].filter(Boolean);
  items.push(
    `Firmanız ihracat yapmaktadır${details.length > 0 ? ` (${details.join("; ")})` : ""}.`,
  );

  if (v.foreignTradeSupport === false) {
    items.push(
      "Ticaret Bakanlığı ihracat desteklerinden henüz yararlanılmamıştır. Raporun 4. bölümünde yer alan desteklerden firmanıza uygun olanlar için başvuru yapılması önerilmektedir.",
    );
  } else if (v.foreignTradeSupport === true) {
    items.push(
      `Ticaret Bakanlığı ihracat desteklerinden yararlanılmaktadır${withNote(v.foreignTradeSupportNote)}.`,
    );
  }

  if (v.fairParticipation === false) {
    items.push(
      "Yurt dışı fuarlara katılım sağlanmamaktadır. Yurt dışı ve yurt içi fuar katılımlarında Yurt Dışı ve Yurt İçi Fuar Destekleri (4.6) kullanılabilir.",
    );
  }

  if (v.foreignCustomerVisits === false) {
    items.push(
      "Yurt dışı müşteri ziyaretleri yapılmamaktadır. Hedef pazarlardaki müşteri ziyaretleri ve pazar araştırması faaliyetleri Yurt Dışı Pazar Araştırması Desteği (4.5) kapsamında desteklenebilir.",
    );
  }

  if (v.hasForeignTrademark === false) {
    items.push(
      "Yurt dışında tescilli markanız bulunmamaktadır. İhracat yapılan ülkelerde markanızın koruma altına alınması için Yurt Dışı Marka Tescil Desteği'nden (4.3) yararlanılabilir.",
    );
  }

  if (v.foreignAdvertising === false) {
    items.push(
      "Yurt dışına yönelik tanıtım faaliyeti yürütülmemektedir. Markanızın yurt dışı pazarlarda tanıtımı için Tanıtım Desteği (4.10) değerlendirilebilir.",
    );
  }

  if (v.exportProductTesting === false) {
    items.push(
      "İhracat ürünleri için test, analiz ve belgelendirme yapılmamaktadır. Hedef pazarın istediği belgeler için Pazara Giriş Belgesi Desteği'nden (4.2) yararlanılabilir.",
    );
  }

  if (v.foreignFacilityPlan === true) {
    items.push(
      `Yurt dışında birim (ofis, depo, mağaza) açılması planlanmaktadır${withNote(v.foreignFacilityPlanNote)}. Bu birimlerin kira giderleri için Birim Kira Desteği (4.9) kullanılabilir.`,
    );
  }

  if (v.carbonFootprintCalculated === false) {
    items.push(
      "Firmanızın karbon ayak izi hesaplanmamıştır. Avrupa Birliği Yeşil Mutabakatı ve Sınırda Karbon Düzenleme Mekanizması kapsamında karbon ayak izinin hesaplanması önerilmektedir. Bu çalışmalar Yeşil Mutabakata Uyum Projesi Desteği (4.1) kapsamında desteklenmektedir.",
    );
  } else if (v.carbonFootprintCalculated === true) {
    items.push(
      `Firmanızın karbon ayak izi hesaplanmıştır${withNote(v.carbonFootprintCalculatedNote)}.`,
    );
  }

  return items;
}

/** Kalite belgesi önerisi ve gerekçesi */
const CERTIFICATE_ADVICE = {
  ISO_9001:
    "ISO 9001 Kalite Yönetim Sistemi belgesi bulunmamaktadır. Bu belge firmanızın kurumsallaşması, müşteri güveninin artırılması ve birçok devlet desteğinde ek puan alınması açısından önemlidir (5.1).",
  ISO_14001:
    "ISO 14001 Çevre Yönetim Sistemi belgesi bulunmamaktadır. Üretim faaliyetlerinin çevresel etkilerinin yönetilmesi ve ihracat pazarlarının çevre beklentilerinin karşılanması için önerilmektedir (5.2).",
  ISO_45001:
    "ISO 45001 İş Sağlığı ve Güvenliği Yönetim Sistemi belgesi bulunmamaktadır. Tehlike sınıfı dikkate alındığında iş kazası risklerinin sistemli olarak yönetilmesi için önerilmektedir (5.3).",
  ISO_10002:
    "ISO 10002 Müşteri Memnuniyeti Yönetim Sistemi belgesi bulunmamaktadır. Müşteri şikâyetlerinin sistemli olarak yönetilmesi ve uzun dönemli müşteri ilişkileri kurulması için önerilmektedir (5.4).",
  ISO_22000:
    "ISO 22000 Gıda Güvenliği Yönetim Sistemi belgesi bulunmamaktadır. Gıda sektöründe güvenli ürün üretimi ve tedarik zincirindeki müşteri beklentileri açısından gereklidir (5.5).",
  ISO_27001:
    "ISO/IEC 27001 Bilgi Güvenliği Yönetim Sistemi belgesi bulunmamaktadır. Bilişim sektöründe müşteri verilerinin korunması ve kurumsal müşterilerin beklentileri açısından önerilmektedir (5.6).",
} as const;

function qualityCertificates(v: Values): string[] {
  const owned = new Set(v.qualityCertificates);
  const ownedCodes = v.qualityCertificates.map((code) => code.replace("_", " "));
  const other = v.otherQualityCertificates?.trim();
  const items: string[] = [];

  if (ownedCodes.length > 0 || other) {
    const list = [...ownedCodes, ...(other ? [other] : [])].join(", ");
    items.push(
      `Firmanızın mevcut belgeleri: ${list}. Belgelerin geçerlilik süreleri ve gözetim tetkikleri takip edilmelidir.`,
    );
  } else {
    items.push(
      "Firmanızın ISO belgeleri bulunmamaktadır. Kalite belgeleri devlet desteklerinde firmanıza ek puan kazandırarak rakiplerinizin önüne geçmenizi sağlayacaktır.",
    );
  }

  const recommended: (keyof typeof CERTIFICATE_ADVICE)[] = ["ISO_9001"];
  if (isManufacturing(v)) recommended.push("ISO_14001");
  if (v.hazardClass === "HAZARDOUS" || v.hazardClass === "VERY_HAZARDOUS") {
    recommended.push("ISO_45001");
  }
  if (isFoodSector(v)) recommended.push("ISO_22000");
  if (isItSector(v)) recommended.push("ISO_27001");
  recommended.push("ISO_10002");

  for (const code of recommended) {
    if (!owned.has(code)) items.push(CERTIFICATE_ADVICE[code]);
  }

  return items;
}

function intellectualProperty(v: Values): string[] {
  const items: string[] = [];

  if (v.hasDomesticTrademark === false) {
    items.push(
      "Firmanıza ait tescilli marka bulunmamaktadır. Kullanılan firma ve ürün isimleri ile logoların başkaları tarafından tescil ettirilmemesi için Türk Patent ve Marka Kurumu nezdinde marka başvurusu yapılması önerilmektedir.",
    );
  } else if (v.hasDomesticTrademark === true) {
    items.push(
      `Firmanızın tescilli markası bulunmaktadır${withNote(v.domesticTrademarkNote)}. Markalarınızın faaliyet gösterdiğiniz tüm sınıflarda koruma altında olduğu kontrol edilmelidir.`,
    );
  }

  const registrations = [
    v.hasPatent && `${v.patentCount ?? ""} patent`.trim(),
    v.hasUtilityModel && `${v.utilityModelCount ?? ""} faydalı model`.trim(),
    v.hasDesignRegistration && `${v.designRegistrationCount ?? ""} tasarım tescili`.trim(),
  ].filter(Boolean);

  if (registrations.length > 0) {
    items.push(`Firmanızın ${registrations.join(", ")} kaydı bulunmaktadır.`);
  } else if (
    v.hasPatent === false &&
    v.hasUtilityModel === false &&
    v.hasDesignRegistration === false
  ) {
    items.push(
      "Firmanızın patent, faydalı model veya tasarım tescili bulunmamaktadır. Geliştirilen ürün, yöntem ve tasarımların koruma altına alınması önerilmektedir.",
    );
  }

  if (v.legalConsulting === false) {
    items.push(
      "Hukuki danışmanlık hizmeti alınmamaktadır. Sözleşme, fikri mülkiyet ve ticari uyuşmazlık süreçleri için hukuki danışmanlık alınması önerilmektedir.",
    );
  }

  return items;
}

const HAZARD_TEXT = {
  LESS_HAZARDOUS: "az tehlikeli",
  HAZARDOUS: "tehlikeli",
  VERY_HAZARDOUS: "çok tehlikeli",
} as const;

function occupationalSafety(v: Values): string[] {
  if (!v.hazardClass) return [];

  const items = [
    `Firmanız ${HAZARD_TEXT[v.hazardClass]} sınıfta yer almaktadır. 6331 sayılı İş Sağlığı ve Güvenliği Kanunu kapsamında iş güvenliği uzmanı ve işyeri hekimi görevlendirilmesi, risk değerlendirmesi ve acil durum planının hazırlanması ve çalışanların iş sağlığı ve güvenliği eğitimlerinin tamamlanması zorunludur. Eksiklik olması durumunda denetimlerde idari para cezası uygulanmaktadır.`,
    "Yangın ve ilk yardım eğitimlerinin tamamlanması ve eğitim belgelerinin güncel tutulması gerekmektedir.",
  ];

  if (v.hazardClass !== "LESS_HAZARDOUS") {
    items.push(
      "Tehlikeli ve çok tehlikeli sınıfta yer alan işyerlerinde, çalışanların yaptıkları işle ilgili mesleki eğitim aldıklarını belgelemeleri gerekmektedir.",
    );
  }

  items.push(
    "İş sağlığı ve güvenliği hizmetleri Akkaş OSGB tarafından sağlanabilmektedir (6. bölüm).",
  );

  return items;
}

function dataProtection(v: Values): string[] {
  if (v.kvkCompliance === false) {
    return [
      "Kişisel verilerin korunması konusunda uyum çalışması yapılmamıştır. 6698 sayılı Kanun kapsamında kişisel veri envanterinin çıkarılması, aydınlatma metinleri ve açık rıza süreçlerinin hazırlanması ve gerekli ise VERBİS kaydının yapılması önerilmektedir (7. bölüm).",
    ];
  }
  if (v.kvkCompliance === true) {
    return [
      `KVKK uyum çalışması yapılmıştır${withNote(v.kvkComplianceNote)}. Veri envanteri ve politikaların yıllık olarak gözden geçirilmesi önerilmektedir.`,
    ];
  }
  return [];
}

function employment(v: Values): string[] {
  const items: string[] = [];

  if (v.insuranceIncentive === false) {
    items.push(
      "Sigorta prim teşviklerinden yararlanılmamaktadır. Mevcut ve yeni işe alınacak personel için uygun teşviklerin raporun 8. bölümüne göre incelenmesi önerilmektedir.",
    );
  } else if (v.insuranceIncentive === true) {
    items.push(
      `Sigorta prim teşviklerinden yararlanılmaktadır${withNote(v.insuranceIncentiveNote)}. Yeni işe alımlarda ilave teşvik imkânları kontrol edilmelidir.`,
    );
  }

  if (v.employmentSupport === false) {
    items.push(
      "İŞKUR ve istihdam desteklerinden yararlanılmamaktadır. İşbaşı eğitim programları ve mesleki eğitim merkezi (MESEM) öğrencileri ile istihdam maliyetleri azaltılabilir.",
    );
  }

  if (v.foreignEmployees === true) {
    items.push(
      `Firmanızda yabancı uyruklu çalışan bulunmaktadır${withNote(v.foreignEmployeesNote)}. Çalışma izinlerinin geçerlilik süreleri takip edilmelidir.`,
    );
  }

  if (v.externalTraining === false) {
    items.push(
      "Dışarıdan eğitim hizmeti alınmamaktadır. Çalışanların mesleki ve yönetsel gelişimi için eğitim planı hazırlanması önerilmektedir.",
    );
  }

  return items;
}

function consultantOpinion(v: Values): string[] {
  const text = v.consultantOpinions?.trim();
  return text ? text.split(/\n+/).map((line) => line.trim()).filter(Boolean) : [];
}

// ---------------------------------------------------------------
// Rapor
// ---------------------------------------------------------------

/** Sonuçlar tablosunun satırları (boş konular atlanır) */
export function buildResultRows(values: Values): ResultRow[] {
  const rows: ResultRow[] = [
    { topic: "KOSGEB", items: kosgeb(values) },
    { topic: "AR-GE VE PROJE DESTEKLERİ", items: rdAndProjects(values) },
    { topic: "YATIRIM TEŞVİKİ VE BELGELER", items: investmentIncentive(values) },
    { topic: "İHRACAT DESTEKLERİ", items: exportSupports(values) },
    { topic: "KALİTE BELGELERİ", items: qualityCertificates(values) },
    { topic: "MARKA VE FİKRİ MÜLKİYET", items: intellectualProperty(values) },
    { topic: "İŞ SAĞLIĞI VE GÜVENLİĞİ", items: occupationalSafety(values) },
    { topic: "KİŞİSEL VERİLERİN KORUNMASI", items: dataProtection(values) },
    { topic: "İSTİHDAM VE SGK TEŞVİKLERİ", items: employment(values) },
    { topic: "DANIŞMAN DEĞERLENDİRMESİ", items: consultantOpinion(values) },
  ];

  return rows.filter((row) => row.items.length > 0);
}

/** "SONUÇLAR" başlığının altındaki giriş paragrafları */
export function buildIntroParagraphs(companyName: string): string[] {
  return [
    `Firmanız ${companyName.trim()} için yapılan analiz sonucunda elde edilen tespitler ve öneriler aşağıda bilgilerinize sunulmuştur.`,
    "Değişen dünya koşullarında yatırımcıların kârlarını artırmaları için ülkemiz ve dünya açısından daha verimli alanlarda yenilikçi yatırımlara yönelmeleri kaçınılmazdır. Yatırımların dış kaynaklarla desteklenmesi, daha büyük projelere imza atılması ve kaynakların daha verimli kullanılması açısından önem taşımaktadır. Bu nedenle devlet desteklerinden yararlanmak, zaman ve kaynak sorununu çözmenin yanında başarı şansını da artırmaktadır.",
    "Devlet tarafından sağlanan mali destekler, özellikle KOBİ'lerin büyümesi ve ülke ekonomisine katkı sağlaması açısından oldukça önemlidir. Verilen destekler kapsamında KOBİ'ler yeni ürünler geliştirerek pazara sunmakta, yurt içinde ve yurt dışında rekabet güçlerini artırmaktadır.",
    "Devlet desteklerinden yararlanılması, yeni yatırımların yapılması, kalite belgelerinin alınması ve iş sağlığı ve güvenliği hizmetlerinin sağlanması konularında Akkaş Group olarak sizlerle iş birliği yapmak bizi onurlandıracaktır.",
    "Firma yolculuğunuzun arzu ettiğiniz şekilde hedefine ulaşmasını ve diğer kuruluşların da örnek alacağı başarılara ulaşmasını dileriz.",
  ];
}
