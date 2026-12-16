import type { CheckupData } from "../../types/checkup.js";
import { INVESTMENT_INCENTIVE_TEXTS, OCCUPATIONAL_SAFETY_TEXTS } from "./texts.js";

/**
 * Raporun "SONUÇLAR" bölümü: formdaki cevaplara göre her konu için
 * tespit ve öneri cümleleri.
 *
 * Yapı ve üslup, Devlet Destekleri Uzmanının elle hazırladığı örnek
 * raporlara göre kurulmuştur. Tutar, oran ve tarihler sabit metinden
 * (backend/assets/checkup-report/sabit-rapor.docx) alınır; sabit metin
 * güncellenince aşağıdaki PROGRAM sabitlerinin de güncellenmesi gerekir.
 *
 * Her konu bir satır olur; maddesi olmayan konu rapora hiç yazılmaz.
 */

export type ResultRow = {
  /** Tablonun sol sütunu: "KOSGEB", "KALİTE BELGELERİ" vb. */
  topic: string;
  /** Sağ sütundaki maddeler */
  items: string[];
};

type Values = Pick<CheckupData, keyof CheckupData>;

// ---------------------------------------------------------------
// Sabit metinden gelen tutar, oran ve tarihler
// ---------------------------------------------------------------

const PROGRAM = {
  kapasiteGelistirme: "1.000.000–20.000.000 TL",
  dijitalDonusum: "1.000.000–20.000.000 TL",
  yondeUstLimit: "40.000 TL",
  istihdamiKoruma: {
    /** Son başvuru tarihi (YYYY-AA-GG). Bu tarihten sonra madde rapora yazılmaz. */
    sonBasvuru: "2026-11-30",
    kobiKrediUstLimit: "50.000.000 TL",
    buyukKrediUstLimit: "150.000.000 TL",
    destekPuani: 12,
  },
  tubitak1507: { butce: "3.500.000 TL", oran: "%75" },
  tubitak1501: { oran: "%75", hibe: "20.000.000 TL" },
  ofbAsgariYatirim: "100.000.000 TL",
  ytakUstLimit: "1.000.000.000 TL",
  responsible: { asgariIhracat: "300.000 ABD Doları", ustLimit: "17.640.256 TL" },
  turqualityIhracatEsigi: "9.000.000 ABD Doları",
} as const;

// ---------------------------------------------------------------
// Yardımcılar
// ---------------------------------------------------------------

/** "62.01.01" → 62 (NACE bölüm numarası) */
function naceDivision(nace: string | null): number | null {
  const match = nace?.trim().match(/^(\d{1,2})/);
  return match ? Number(match[1]) : null;
}

/** İmalat sanayi: NACE 10–33 */
function isManufacturing(v: Values): boolean {
  const division = naceDivision(v.naceCode);
  return division !== null && division >= 10 && division <= 33;
}

/** KOSGEB Kapasite Geliştirme sektörleri: imalat, 61, 62, 63, 72 */
function isKosgebPrioritySector(v: Values): boolean {
  const division = naceDivision(v.naceCode);
  return isManufacturing(v) || [61, 62, 63, 72].includes(division ?? -1);
}

function isFoodSector(v: Values): boolean {
  return [10, 11, 56].includes(naceDivision(v.naceCode) ?? -1);
}

function isItSector(v: Values): boolean {
  return [58, 61, 62, 63].includes(naceDivision(v.naceCode) ?? -1);
}

/** 250 ve üzeri çalışan: KOBİ değil */
function isLarge(v: Values): boolean {
  return (v.employeeCount ?? 0) >= 250;
}

/** 10'dan az çalışan: mikro işletme */
function isMicro(v: Values): boolean {
  return v.employeeCount !== null && v.employeeCount < 10;
}

/** Karşılaştırma için: küçük harf, Türkçe karakterler sadeleşmiş */
function normalize(text: string | null): string {
  return (text ?? "")
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/** Metnin sonundaki nokta ve boşlukları atar */
function trimEnd(text: string): string {
  return text.trim().replace(/[.\s]+$/, "");
}

/** Not girildiyse " (not)" ekler */
function withNote(note: string | null): string {
  const text = note?.trim();
  return text ? ` (${trimEnd(text)})` : "";
}

/** Tamamı büyük harfle yazılmış metni küçük harfe çevirir */
function softCase(text: string): string {
  const letters = text.replace(/[^\p{L}]/gu, "");
  const isAllCaps = letters.length > 3 && letters === letters.toLocaleUpperCase("tr");
  return isAllCaps ? text.toLocaleLowerCase("tr") : text;
}

/** ["a", "b", "c"] → "a, b ve c" */
function joinList(list: string[]): string {
  if (list.length <= 1) return list.join("");
  return `${list.slice(0, -1).join(", ")} ve ${list[list.length - 1]}`;
}

/** Virgülle yazılmış listeyi ayırır: "ABD,Kanada, İngiltere" → ["ABD", "Kanada", "İngiltere"] */
function splitList(text: string | null): string[] {
  return (text ?? "")
    .split(/[,;\n]+/)
    .map((item) => trimEnd(item))
    .filter(Boolean);
}

function todayIso(today: Date): string {
  return today.toISOString().slice(0, 10);
}

/** Gün farkı: bugünden tarihe kaç gün var (geçmişse negatif) */
function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

const MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

/** "2026-11-30" → "30 Kasım 2026" */
function longDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
}

/** "2026-11-30" → "30.11.2026" */
function shortDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}.${month}.${year}`;
}

/** Ürünler alanından cümle içinde kullanılacak ifade */
function productPhrase(v: Values): string | null {
  const text = v.products?.trim();
  if (!text || text.length > 120) return null;
  return softCase(trimEnd(text));
}

/** Notta Akkaş adı geçiyor mu (hizmet Akkaş Group'tan alınıyor) */
function mentionsAkkas(note: string | null): boolean {
  return normalize(note).includes("akkas");
}

/**
 * Ar-Ge / Tasarım Merkezi: formda Evet/Hayır, Bakanlık onayı açıklamaya
 * yazılır. Açıklamadan onay durumu çıkarılır.
 */
type RdCenter = "approved" | "unapproved" | "unknown" | "none" | null;

function rdCenterStatus(v: Values): RdCenter {
  if (v.hasRAndDCenter === false) return "none";
  if (v.hasRAndDCenter !== true) return null;

  const note = normalize(v.hasRAndDCenterNote);
  if (!note) return "unknown";

  const unapproved =
    /onayli\s+(bir\s+)?(merkez\s+)?degil|onaysiz|onay(i|imiz)?\s+(yok|bulunma|alinma)|tescilli\s+degil|belgeli\s+degil|kendi\s+(ar-?ge|tasarim|bunyesi|merkez)|firma\s+ici|bunyesinde(ki)?\s+(ar-?ge|birim)|resmi\s+degil|basvuru\s+asamasinda|basvuru\s+yapilacak/.test(
      note,
    );
  if (unapproved) return "unapproved";

  const approved = /onayli|tescilli|belgeli|bakanlik|sanayi ve teknoloji|5746/.test(note);
  return approved ? "approved" : "unknown";
}

// ---------------------------------------------------------------
// Konular
// ---------------------------------------------------------------

function brand(v: Values): string[] {
  const items: string[] = [];
  const domestic = v.hasDomesticTrademark;
  const foreign = v.hasForeignTrademark;

  if (domestic === false && foreign === false) {
    items.push("Firmanızın yurt içi ve yurt dışında marka tescili bulunmamaktadır.");
  } else if (domestic === false) {
    items.push("Firmanızın yurt içinde marka tescili bulunmamaktadır.");
  } else if (domestic === true && foreign === true) {
    items.push(
      `Firmanızın yurt içi ve yurt dışında tescilli markası bulunmaktadır${withNote(v.domesticTrademarkNote ?? v.foreignTrademarkNote)}.`,
    );
  } else if (domestic === true) {
    items.push(
      `Firmanızın yurt içinde tescilli markası bulunmaktadır${withNote(v.domesticTrademarkNote)}${foreign === false ? "; yurt dışında marka tescili bulunmamaktadır" : ""}.`,
    );
  } else if (foreign === false) {
    items.push("Firmanızın yurt dışında marka tescili bulunmamaktadır.");
  }

  if (domestic === false) {
    const product = productPhrase(v);
    items.push(
      product
        ? `${product.charAt(0).toLocaleUpperCase("tr")}${product.slice(1)} ürünlerinin firmanızın kendi markasıyla pazarlanması planlandığında ilgili sınıflarda marka tescili yapılması önerilmektedir.`
        : "Ürün ve hizmetlerinizin firmanızın kendi markasıyla pazarlanması planlandığında ilgili sınıflarda marka tescili yapılması önerilmektedir.",
    );
  } else if (domestic === true) {
    items.push(
      "Markalarınızın faaliyet gösterdiğiniz ve ileride faaliyet göstermeyi planladığınız tüm sınıflarda koruma altında olduğunun kontrol edilmesi önerilmektedir.",
    );
  }

  if (foreign === false) {
    items.push(
      "Yurt dışında marka tescili yapılması halinde, ilgili başvuru koşulları sağlanarak Yurt Dışı Marka Tescil Desteğinden faydalanılması önerilmektedir.",
    );
  } else if (foreign === true) {
    items.push(
      "Yurt dışı marka tescil, yenileme ve koruma giderleri için ilgili başvuru koşulları sağlanarak Yurt Dışı Marka Tescil Desteğinden faydalanılması önerilmektedir.",
    );
  }

  const registrations = [
    v.hasPatent && `${v.patentCount ?? ""} patent`.trim(),
    v.hasUtilityModel && `${v.utilityModelCount ?? ""} faydalı model`.trim(),
    v.hasDesignRegistration && `${v.designRegistrationCount ?? ""} tasarım tescili`.trim(),
  ].filter((item): item is string => Boolean(item));
  if (registrations.length > 0) {
    items.push(`Firmanızın ${joinList(registrations)} kaydı bulunmaktadır.`);
  }

  return items;
}

function kosgeb(v: Values, today: Date): string[] {
  const items: string[] = [];

  if (v.kosgebMember === true) {
    const used =
      v.kosgebSupport === false
        ? " Daha önce KOSGEB desteklerinden yararlanılmamıştır."
        : v.kosgebSupport === true
          ? ` Daha önce KOSGEB desteklerinden yararlanılmıştır${withNote(v.kosgebSupportNote)}.`
          : "";
    items.push(`Firmanız KOSGEB'e kayıtlıdır.${used}`);
  } else if (v.kosgebMember === false) {
    items.push(
      "Firmanızın KOSGEB kaydı bulunmamaktadır. KOSGEB desteklerinden yararlanabilmek için öncelikle KOSGEB veri tabanına kayıt yapılması ve işletme beyanının onaylatılması gerekmektedir.",
    );
  } else if (v.kosgebSupport === false) {
    items.push("Daha önce KOSGEB desteklerinden yararlanılmamıştır.");
  }

  const manufacturing = isManufacturing(v);
  const kobi = !isLarge(v);

  if (kobi && isKosgebPrioritySector(v)) {
    items.push(
      `${manufacturing ? "Üretim kapasitesinin artırılması ve makine-teçhizat yatırımı" : "Kapasite artırımı ve büyüme yatırımı"} planlanması halinde, küçük veya orta ölçekli işletme ve hızlı büyüme ya da istisna şartlarının sağlanması koşuluyla Kapasite Geliştirme Destek Programından faydalanılması önerilmektedir. Program kapsamında ${PROGRAM.kapasiteGelistirme} krediye ilişkin faiz/kâr payı desteği alınabilir.`,
    );
  }

  if (kobi && manufacturing && !isMicro(v)) {
    items.push(
      `Üretim ve iş süreçlerinin dijitalleştirilmesi amacıyla yeni makine-teçhizat, yazılım ve donanım yatırımlarında; onaylı DDX/SIRI raporu, işletme ölçeği ve mali yeterlilik şartları sağlanırsa KOBİ Dijital Dönüşüm Destek Programından faydalanılması önerilmektedir. Program kapsamında ${PROGRAM.dijitalDonusum} krediye yönelik finansman desteğinden faydalanılabilir.`,
    );
  }

  if (kobi && v.kosgebMember !== false) {
    items.push(
      manufacturing
        ? `Firmanızın dijital dönüşüm ve üretim verimliliği ihtiyaçlarının belirlenmesi için YÖNDE Destek Programı kapsamında dijital dönüşüm analizi ve yalın olgunluk değerlendirmesi hizmetlerinin her biri için toplam ${PROGRAM.yondeUstLimit}'ye kadar %100 geri ödemesiz destekten faydalanılması önerilmektedir.`
        : `Firmanızın dijital dönüşüm ihtiyaçlarının belirlenmesi için YÖNDE Destek Programı kapsamında dijital dönüşüm analizi ve yol haritası hizmeti için toplam ${PROGRAM.yondeUstLimit}'ye kadar %100 geri ödemesiz destekten faydalanılması önerilmektedir.`,
    );
  }

  if (kobi && v.exports === true) {
    items.push(
      "Küresel Rekabetçilik Destek Programından yararlanılabilmesi için ihracat artışı, Ar-Ge harcaması ve programın diğer özel şartlarının ayrıca sağlanması gerekmektedir.",
    );
  }

  const deadline = PROGRAM.istihdamiKoruma.sonBasvuru;
  if (manufacturing && todayIso(today) <= deadline) {
    const intro = v.employeeCount
      ? `Firmanız imalat sektöründe faaliyet göstermekte olup ${v.employeeCount} personel istihdam edilmektedir.`
      : "Firmanız imalat sektöründe faaliyet göstermektedir.";
    const limit = isLarge(v)
      ? PROGRAM.istihdamiKoruma.buyukKrediUstLimit
      : PROGRAM.istihdamiKoruma.kobiKrediUstLimit;
    items.push(
      `${intro} 2026 yılı Ocak–Haziran dönemine ait ortalama aylık SGK prim gün sayısının Temmuz–Aralık döneminde korunması ve program koşullarının sağlanması halinde, KOSGEB İstihdamı Koruma Destek Programı kapsamında ${limit}'ye kadar krediye yönelik ${PROGRAM.istihdamiKoruma.destekPuani} puanlık geri ödemesiz finansman desteğinden faydalanılması önerilmektedir. Programın son başvuru tarihi ${longDate(deadline)}'dır.`,
    );
    items.push(
      "Kullanılabilecek kredi tutarı, 2026 yılı Ocak–Haziran dönemine ait muhtasar ve prim hizmet beyannamelerinde destek kapsamındaki iş yerleri için bildirilen prime esas kazanç toplamının aylık ortalaması kadardır. Finansal yetkinlik veya Ar-Ge yetkinliği koşulları sağlanırsa hesaplanan kredi tutarı bir kat artırımlı uygulanabilir. Krediler azami 6 ay anapara ödemesiz, 36 ay vadeli olabilir; destek ödemeleri yalnızca vergi ve SGK prim borçlarında kullanılabilir.",
    );
  }

  if (manufacturing) {
    items.push(
      "Teknoloji Odaklı Sanayi Hamlesi Programı'nın çağrı planında yer alan bir ürünün üretimine yönelik yatırım yapılması ve Bakanlıkça KOSGEB'e yönlendirilmesi halinde Stratejik Ürün Destek Programından faydalanılması önerilmektedir. Mevcut üretim faaliyetleri bu koşulu tek başına sağlamamaktadır.",
    );
  }

  if (v.hasTechnogirisimBadge === true) {
    items.push(
      "Firmanızın Teknogirişim Rozeti bulunmaktadır. Bu rozete sahip işletmeler için Kapasite Geliştirme Destek Programında hızlı büyüme, İş Geliştirme Desteğinde kuruluş yaşı şartı aranmamakta; Yapay Zekâ Kredi Programına da başvuru yapılabilmektedir.",
    );
  }

  return items;
}

function tubitak(v: Values): string[] {
  const items: string[] = [];
  const center = rdCenterStatus(v);
  const engineers = v.engineerCount;

  const status: string[] = [];
  if (center === "approved") {
    status.push("Firmanızın Bakanlık onaylı Ar-Ge / Tasarım Merkezi bulunmaktadır.");
  } else if (center === "unapproved") {
    status.push("Firmanızda Ar-Ge çalışmaları yapılmakta olup Bakanlık onaylı Ar-Ge Merkezi bulunmamaktadır.");
  } else if (center === "unknown") {
    status.push(`Firmanızda Ar-Ge / Tasarım Merkezi bulunmaktadır${withNote(v.hasRAndDCenterNote)}.`);
  } else if (center === "none") {
    status.push("Firmanızın Ar-Ge / Tasarım Merkezi bulunmamaktadır.");
  }
  if (engineers === 0) {
    status.push("Firmanızda mühendis istihdamı bulunmamaktadır.");
  } else if (engineers !== null) {
    status.push(`Firmanızda ${engineers} mühendis istihdam edilmektedir.`);
  }
  if (v.tubitakProject === false) {
    status.push("Daha önce TÜBİTAK desteklerinden yararlanılmamıştır.");
  } else if (v.tubitakProject === true) {
    status.push(`Daha önce TÜBİTAK destekli proje yürütülmüştür${withNote(v.tubitakProjectNote)}.`);
  }
  if (status.length > 0) items.push(status.join(" "));

  if (center === "approved") {
    items.push(
      "Ar-Ge / Tasarım Merkezi kapsamında sağlanan gelir vergisi stopajı, sigorta primi işveren hissesi ve damga vergisi avantajlarının eksiksiz kullanıldığının kontrol edilmesi önerilmektedir.",
    );
  } else if (center === "unknown") {
    items.push(
      "Ar-Ge / Tasarım Merkezine sağlanan vergi ve sigorta primi avantajlarından yalnızca Sanayi ve Teknoloji Bakanlığınca onaylanmış merkezler yararlanabilmektedir; merkezinizin onay durumunun kontrol edilmesi önerilmektedir.",
    );
  } else if (center === "none" && (engineers ?? 0) >= 10) {
    items.push(
      `Mühendis sayısı dikkate alınarak Ar-Ge veya Tasarım Merkezi kurulması koşullarının değerlendirilmesi önerilmektedir.`,
    );
  }

  const needsStaff = engineers === 0 ? " ve gerekli mühendis/teknik Ar-Ge personelinin istihdam edilmesi" : "";
  if (v.tubitakProject !== true && !isLarge(v)) {
    items.push(
      `Yeni ürünler, teknik özellikleri geliştirilmiş mevcut ürünler veya yenilikçi üretim süreçlerine yönelik teknolojik belirsizlik içeren çalışmaların projelendirilmesi${needsStaff} halinde TÜBİTAK 1507 – KOBİ Ar-Ge Başlangıç Destek Programından faydalanılması önerilmektedir. Bu programda ${PROGRAM.tubitak1507.butce}'ye kadar proje bütçesi üzerinden ${PROGRAM.tubitak1507.oran} oranında hibe desteği sağlanmaktadır.`,
    );
  }

  if (!isLarge(v)) {
    items.push(
      `Daha kapsamlı, özgün ve teknik Ar-Ge niteliği taşıyan ürün veya süreç geliştirme çalışmalarında uygun proje ekibinin oluşturulması halinde TÜBİTAK 1501 – Sanayi Ar-Ge Projeleri Destekleme Programından faydalanılması önerilmektedir. İlk beş proje için ${PROGRAM.tubitak1501.oran} oranında, proje başına azami ${PROGRAM.tubitak1501.hibe} TÜBİTAK hibe katkısı alınabilir.`,
    );
  } else {
    items.push(
      "Öncelikli alan çağrılarıyla uyumlu Ar-Ge projeleri için TÜBİTAK 1511 – Öncelikli Alanlar Araştırma Teknoloji Geliştirme ve Yenilik Projeleri Destekleme Programı çağrılarının takip edilmesi önerilmektedir.",
    );
  }

  if (v.tubitakProject !== true && center !== "approved" && isManufacturing(v)) {
    items.push(
      "Mevcut ürünlerin siparişe göre rutin üretimi Ar-Ge desteği için yeterli değildir. Desteklerden yararlanılabilmesi için özgün teknik yenilik ve sistematik Ar-Ge faaliyetlerinin ortaya konulması gerekmektedir.",
    );
  }

  if (isManufacturing(v)) {
    items.push(
      "Yenilikçi, geri dönüştürülebilir ürün veya malzeme geliştirilmesi ya da üretimde enerji, su ve atık azaltımına yönelik Ar-Ge ve ölçek büyütme projesi geliştirilmesi; ilgili alanda en az lisans düzeyinde eğitimli personel ve çağrı koşullarının sağlanması halinde TÜBİTAK 1832 – Sanayide Yeşil Dönüşüm Destek Programından faydalanılması önerilmektedir. Bu program faizsiz ve kısmen geri ödemeli finansman niteliğindedir.",
    );
  }

  return items;
}

/** Yatırım süresinin bitmesine bu kadar gün kala hatırlatma yapılır */
const INVESTMENT_END_WARNING_DAYS = 180;

/**
 * Yatırım teşvik belgesinin yatırım süresi (formdaki başlangıç / bitiş
 * tarihleri). Süre dolmuşsa kapatma, yaklaşıyorsa ek süre hatırlatması.
 */
function investmentPeriodItems(v: Values, today: Date): string[] {
  const start = v.investmentIncentiveStartDate;
  const end = v.investmentIncentiveEndDate;
  if (!start && !end) return [];

  const items: string[] = [];
  if (start && end) {
    items.push(
      `Firmanızın Yatırım Teşvik Belgesi kapsamındaki yatırım süresi ${shortDate(start)} – ${shortDate(end)} tarihleri arasındadır.`,
    );
  } else if (start) {
    items.push(
      `Firmanızın Yatırım Teşvik Belgesi kapsamındaki yatırımı ${shortDate(start)} tarihinde başlamıştır.`,
    );
  } else if (end) {
    items.push(
      `Firmanızın Yatırım Teşvik Belgesi kapsamındaki yatırım süresi ${shortDate(end)} tarihinde sona ermektedir.`,
    );
  }

  if (end) {
    const daysLeft = daysBetween(todayIso(today), end);
    if (daysLeft < 0) {
      items.push(
        `Belgenin yatırım süresi ${shortDate(end)} tarihinde sona ermiştir. Yatırımın tamamlanmış olması halinde belgenin kapatılması için tamamlama vizesi başvurusunun yapılması gerekmektedir.`,
      );
    } else if (daysLeft <= INVESTMENT_END_WARNING_DAYS) {
      items.push(
        `Belgenin yatırım süresi ${shortDate(end)} tarihinde sona erecektir. Yatırımın bu tarihe kadar tamamlanamayacak olması halinde, süre bitmeden ek süre talebinde bulunulması önerilmektedir.`,
      );
    }
  }
  return items;
}

function investmentIncentive(v: Values, today: Date): string[] {
  const items: string[] = [];
  const has = v.hasInvestmentIncentive;

  if (has === true) {
    // Formda girildiyse belgenin yatırım süresi ve süreye göre hatırlatma
    items.push(...investmentPeriodItems(v, today));
    // Danışmanlık ekibinin metni: 2012/3305 kapsamında belgesi olan firmalar (texts.ts)
    items.push(...INVESTMENT_INCENTIVE_TEXTS.existing);
  } else if (has === false) {
    // Danışmanlık ekibinin metni: belgesi olmayan firmalar (texts.ts)
    items.push(...INVESTMENT_INCENTIVE_TEXTS.none);
  } else {
    // Soru cevaplanmamışsa genel değerlendirme
    if (isManufacturing(v)) {
      items.push(
        `İmalat sanayisine yönelik Yatırım Teşvik Belgesi alınması halinde, Ar-Ge harcamaları dahil öngörülen toplam yatırım tutarının en az ${PROGRAM.ofbAsgariYatirim} olması halinde Öncelikli Finansman Belgesi (ÖFB) başvurusu yapılması önerilmektedir. Yatırımın ilgili mevzuat kapsamındaki öncelikli teşvik türlerinden birinde olması halinde doğrudan, diğer uygun yatırımlarda ise değerlendirmeden en az 50 puan alınması halinde ÖFB düzenlenebilir.`,
      );
      items.push(
        `ÖFB alınması ve aracı bankanın kredi değerlendirmesinin olumlu sonuçlanması halinde, yatırım tutarının %50'sine ve azami ${PROGRAM.ytakUstLimit}'ye kadar Yatırım Taahhütlü Avans Kredisi (YTAK) finansmanından faydalanılması önerilmektedir.`,
      );
    }
    items.push(
      "Mevcut veya planlanan yatırımın niteliği, yatırım yeri ve sabit yatırım tutarı uygun olduğunda Hedef Yatırımlar, Öncelikli Yatırımlar veya bölgesel teşvik unsurlarından faydalanılması önerilmektedir; hangi unsurların uygulanacağı Yatırım Teşvik Belgesine göre belirlenir.",
    );
    if (isManufacturing(v)) {
      items.push(
        "Yatırımın Bakanlığın ilan ettiği öncelikli ürün, teknoloji, stratejik yatırım veya il bazlı yatırım konularından birine uygun olması halinde Türkiye Yüzyılı Kalkınma Hamlesi kapsamındaki Teknoloji Hamlesi, Stratejik Hamle veya Yerel Kalkınma Hamlesi programları için uygunluk değerlendirmesi yapılması önerilmektedir. Mevcut üretim faaliyetinin sürdürülmesi tek başına uygunluk sağlamaz.",
      );
    }
  }

  // Firmaya özel notlar
  if (v.isInOSB === true) {
    items.push(
      "Firmanız organize sanayi bölgesinde yer almaktadır. OSB'de gerçekleştirilecek yatırımlarda, ilgili koşulların sağlanması halinde sigorta primi işveren hissesi desteği açısından bir alt bölgenin destek şartlarından yararlanılabilir.",
    );
  }

  if (v.hasCapacityReport === false) {
    items.push(
      "Firmanızın kapasite raporu bulunmamaktadır. Yatırım Teşvik Belgesi ve birçok destek başvurusunda istendiğinden, bağlı bulunduğunuz sanayi odasından kapasite raporu alınması önerilmektedir.",
    );
  } else if (
    v.hasCapacityReport === true &&
    v.capacityReportExpiresAt &&
    daysBetween(todayIso(today), v.capacityReportExpiresAt) < 0
  ) {
    items.push(
      `Firmanızın kapasite raporunun süresi ${shortDate(v.capacityReportExpiresAt)} tarihinde dolmuştur. Raporun yenilenmesi gerekmektedir.`,
    );
  }

  if (v.hasIndustryRegistry === false && isManufacturing(v)) {
    items.push(
      "Firmanızın sanayi sicil belgesi bulunmamaktadır. 6948 sayılı Sanayi Sicili Kanunu gereği sanayi işletmelerinin sanayi sicil belgesi alması zorunludur.",
    );
  }

  return items;
}

/** Pazara Giriş Belgesi Desteği kapsamında yenilenebilecek yönetim sistemi belgeleri */
const MARKET_ENTRY_CERTIFICATES = ["ISO_14001", "ISO_22000", "ISO_27001", "ISO_50001"] as const;

function foreignTrade(v: Values): string[] {
  const items: string[] = [];

  if (v.exports === false) {
    items.push("Firmanız ihracat yapmamaktadır.");
    items.push(
      "İhracata başlanması planlandığında hedef pazarların belirlenmesi ve potansiyel müşterilerle görüşülmesi için Yurt Dışı Pazar Araştırması Desteğinden faydalanılması önerilmektedir.",
    );
    items.push(
      "Yurt dışı ve yurt içi uluslararası fuarlara katılım planlanması halinde fuar desteklerinden faydalanılması önerilmektedir.",
    );
    items.push(
      "Hedef pazarların talep ettiği ürün belgeleri, test ve analizler için Pazara Giriş Belgesi Desteğinden faydalanılması önerilmektedir.",
    );
    items.push(
      "Firmanızın üyesi olduğu ihracatçı birliği, oda veya diğer işbirliği kuruluşu tarafından yürütülen uygun bir UR-GE projesine katılım sağlanırsa eğitim, danışmanlık ve yurt dışı pazarlama faaliyetlerinden faydalanılması önerilmektedir.",
    );
    return items;
  }

  if (v.exports !== true) return items;

  const countries = splitList(v.exportCountries);
  const status: string[] = [];
  status.push(
    v.exportSharePercent !== null
      ? `Firmanızın satışlarının %${v.exportSharePercent}'i ihracattan oluşmaktadır.`
      : "Firmanız ihracat yapmaktadır.",
  );
  if (countries.length > 0) {
    status.push(`${joinList(countries)} ülkelerine ihracat yapılmaktadır.`);
  }
  if (v.foreignTradeSupport === false) {
    status.push("Daha önce dış ticaret desteklerinden yararlanılmamıştır.");
  } else if (v.foreignTradeSupport === true) {
    status.push(`Dış ticaret desteklerinden yararlanılmaktadır${withNote(v.foreignTradeSupportNote)}.`);
  }
  items.push(status.join(" "));

  if (v.foreignCustomerVisits === true) {
    items.push(
      `Yurt dışı müşteri ziyaretleri gerçekleştirilmektedir${withNote(v.foreignCustomerVisitsNote)}. Bu ziyaretler için faaliyet ve başvuru koşulları sağlandığında Yurt Dışı Pazar Araştırması Desteğinden faydalanılması önerilmektedir.`,
    );
  } else if (v.foreignCustomerVisits === false) {
    items.push(
      "Hedef pazarlardaki müşteri ziyaretleri ve pazar araştırması faaliyetleri planlanması halinde Yurt Dışı Pazar Araştırması Desteğinden faydalanılması önerilmektedir.",
    );
  }

  if (v.exportProductTesting === true) {
    items.push(
      "İhracat yapılan ülkelerin talep ettiği ve destek kapsamında bulunan ürün testleri ile belgelerin alınması veya yenilenmesi için Pazara Giriş Belgesi Desteğinden faydalanılması önerilmektedir.",
    );
  } else {
    items.push(
      "İhracat yapılan ülkelerin talep ettiği test, analiz ve ürün belgelerinin alınması için Pazara Giriş Belgesi Desteğinden faydalanılması önerilmektedir.",
    );
  }

  const renewable = MARKET_ENTRY_CERTIFICATES.filter((code) => v.qualityCertificates.includes(code));
  if (renewable.length > 0) {
    const names = joinList(renewable.map((code) => code.replace("_", " ")));
    items.push(
      `Firmanızın mevcut ${names} ${renewable.length > 1 ? "belgelerinin" : "belgesinin"} yenilenmesi durumunda, ilgili belgelerin güncel destek listesinde yer alması ve diğer başvuru koşullarının sağlanması kaydıyla Ticaret Bakanlığı Pazara Giriş Belgesi Desteğinden faydalanılması önerilmektedir.`,
    );
  }

  items.push(
    "Yeni ihracat pazarlarına açılmaya yönelik uygun proje ve hizmet alımları için Pazara Giriş Projesi Hazırlama Desteğinden faydalanılması önerilmektedir.",
  );

  if (v.globalCompanyRelations === true) {
    items.push(
      "Uluslararası firmaların tedarik zincirlerine yönelik uygun faaliyetlerin gerçekleştirilmesi halinde Küresel Tedarik Zinciri Desteklerinden faydalanılması önerilmektedir.",
    );
  }

  if (v.fairParticipation === true) {
    items.push(
      `Fuarlara katılım sağlanmaktadır${withNote(v.fairParticipationNote)}. Yurt dışı ve yurt içi uluslararası fuar katılımları için fuar desteklerinden faydalanılması önerilmektedir.`,
    );
  }
  if (v.foreignAdvertising === true) {
    items.push(
      `Yurt dışında reklam ve tanıtım faaliyetleri yürütülmektedir${withNote(v.foreignAdvertisingNote)}. Bu faaliyetler için Tanıtım Desteğinden faydalanılması önerilmektedir.`,
    );
  }
  if (v.fairParticipation === false && v.foreignAdvertising === false) {
    items.push(
      "İlerleyen dönemlerde yurt içi veya yurt dışı fuarlara katılım ya da yurt dışına yönelik tanıtım faaliyetleri planlanması halinde ilgili fuar ve tanıtım desteklerinden faydalanılması önerilmektedir.",
    );
  } else if (v.fairParticipation === false) {
    items.push(
      "İlerleyen dönemlerde fuarlara katılım planlanması halinde fuar desteklerinden faydalanılması önerilmektedir.",
    );
  } else if (v.foreignAdvertising === false) {
    items.push(
      "Yurt dışına yönelik tanıtım faaliyetleri planlanması halinde Tanıtım Desteğinden faydalanılması önerilmektedir.",
    );
  }

  if (isManufacturing(v)) {
    items.push(
      `Firmanızın son üç takvim yılındaki toplam ihracatının en az ${PROGRAM.responsible.asgariIhracat} olması ve diğer koşulları sağlaması halinde sürdürülebilir üretim, kaynak verimliliği ve çevresel performansın geliştirilmesine yönelik Responsible® – Yeşil Mutabakata Uyum Projesi Desteğinden faydalanılması önerilmektedir. Uygun danışmanlık giderleri %50 oranında ve beş yıl içinde toplam ${PROGRAM.responsible.ustLimit}'ye kadar desteklenebilir.`,
    );
  }

  if (v.foreignFacilityPlan === true) {
    items.push(
      `Yurt dışında birim (ofis, depo, mağaza) açılması planlanmaktadır${withNote(v.foreignFacilityPlanNote)}. Bu birimlerin kira giderleri için Birim Kira Desteğinden faydalanılması önerilmektedir.`,
    );
  } else {
    items.push(
      "Yurt dışında depo, ofis veya benzeri destek kapsamındaki birim açılması halinde Birim Kira Desteğinden faydalanılması önerilmektedir.",
    );
  }

  items.push(
    "Firmanızın üyesi olduğu ihracatçı birliği, oda veya diğer işbirliği kuruluşu tarafından yürütülen uygun bir UR-GE projesine katılım sağlanırsa eğitim, danışmanlık ve yurt dışı pazarlama faaliyetlerinden faydalanılması önerilmektedir.",
  );

  items.push(
    `Kendi markanızla ihracat yapılması, gerekli yurt içi/yurt dışı marka tescilleri ile ihracat eşiği ve diğer koşulların sağlanması halinde Marka veya TURQUALITY® destek programlarına başvurulabilir. Başvuru için son üç yıllık ortalama ihracat eşiği ${PROGRAM.turqualityIhracatEsigi}'dır; firmanızın bu eşiği sağlayıp sağlamadığının kontrol edilmesi önerilmektedir.`,
  );

  items.push(
    "Yurt dışındaki müşterilerle uzun vadeli tedarik ilişkilerinde ihracat alacaklarının finansmanı veya sigortalanması ihtiyacı doğarsa Eximbank ihracat kredi sigortası ve ilgili finansman desteği koşulları incelenebilir.",
  );

  return items;
}

/** Raporda belgeler bu sırayla yazılır */
const CERTIFICATE_ORDER = [
  "ISO_9001",
  "ISO_14001",
  "ISO_22000",
  "ISO_27001",
  "ISO_45001",
  "ISO_50001",
  "ISO_10002",
] as const;

/** Eksik belge önerisi ve gerekçesi */
const CERTIFICATE_ADVICE = {
  ISO_9001:
    "ISO 9001 Kalite Yönetim Sistemi belgesi bulunmamaktadır. Bu belge firmanızın kurumsallaşması, müşteri güveninin artırılması ve birçok devlet desteğinde ek puan alınması açısından önerilmektedir.",
  ISO_14001:
    "ISO 14001 Çevre Yönetim Sistemi belgesi bulunmamaktadır. Üretim faaliyetlerinin çevresel etkilerinin yönetilmesi ve ihracat pazarlarının çevre beklentilerinin karşılanması için önerilmektedir.",
  ISO_45001:
    "ISO 45001 İş Sağlığı ve Güvenliği Yönetim Sistemi belgesi bulunmamaktadır. Tehlike sınıfı dikkate alındığında iş kazası risklerinin sistemli olarak yönetilmesi için önerilmektedir.",
  ISO_10002:
    "ISO 10002 Müşteri Memnuniyeti Yönetim Sistemi belgesi bulunmamaktadır. Müşteri şikâyetlerinin sistemli olarak yönetilmesi ve uzun dönemli müşteri ilişkileri kurulması için önerilmektedir.",
  ISO_22000:
    "ISO 22000 Gıda Güvenliği Yönetim Sistemi belgesi bulunmamaktadır. Gıda sektöründe güvenli ürün üretimi ve tedarik zincirindeki müşteri beklentileri açısından önerilmektedir.",
  ISO_27001:
    "ISO 27001 Bilgi Güvenliği Yönetim Sistemi belgesi bulunmamaktadır. Bilişim sektöründe müşteri verilerinin korunması ve kurumsal müşterilerin beklentileri açısından önerilmektedir.",
  ISO_50001:
    "ISO 50001 Enerji Yönetim Sistemi belgesi bulunmamaktadır. Üretim süreçlerinde enerji tüketiminin sistemli olarak izlenmesi, enerji maliyetlerinin düşürülmesi ve müşterilerin enerji ile karbon ayak izi beklentilerinin karşılanması açısından önerilmektedir.",
} as const;

/**
 * "Diğer belgeler" serbest metnini cümleye uygun hale getirir:
 * baştaki ":", "-", "," gibi işaretleri ve sondaki "vardır / mevcuttur /
 * bulunmaktadır" ifadelerini atar (rapor cümlesi bunları kendisi ekler).
 */
function cleanOtherCertificates(text: string | null | undefined): string {
  let result = (text ?? "").trim();
  result = result.replace(/^[\s:;,.\-–—]+/, "");
  for (let i = 0; i < 3; i += 1) {
    const before = result;
    result = result
      .replace(/[\s.,;:!]+$/, "")
      .replace(/\s+(vardır|var|mevcuttur|mevcut|bulunmaktadır|bulunuyor)$/iu, "");
    if (result === before) break;
  }
  return result.trim();
}

function qualityCertificates(v: Values): string[] {
  const owned = CERTIFICATE_ORDER.filter((code) => v.qualityCertificates.includes(code));
  const other = cleanOtherCertificates(v.otherQualityCertificates);
  const items: string[] = [];

  if (owned.length > 0 || other) {
    const parts: string[] = [];
    if (owned.length > 0) {
      const names = joinList(owned.map((code) => code.replace("_", " ")));
      parts.push(`Firmanızın ${names} ${owned.length > 1 ? "belgeleri" : "belgesi"} bulunmaktadır.`);
    }
    if (other) {
      parts.push(
        owned.length > 0
          ? `Ayrıca ${trimEnd(other)} mevcuttur.`
          : `Firmanızın ${trimEnd(other)} belgeleri bulunmaktadır.`,
      );
    }
    items.push(parts.join(" "));
    items.push(
      `Mevcut kalite belgelerinin geçerlilik sürelerinin takip edilmesi, belgelendirme süreçlerinin sürekliliğinin sağlanması${v.exports === true ? " ve ihracat yapılan ülkelerde müşteriler tarafından talep edilen ilave kalite belgelerinin belirlenmesi" : ""} önerilmektedir.`,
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
  // Enerji yönetimi: küçük atölyelerde değil, üretim yapan ve 50+ çalışanı
  // olan ya da ihracat yapan (Avrupa müşterileri enerji/karbon verisi ister) firmalarda
  if (isManufacturing(v) && ((v.employeeCount ?? 0) >= 50 || v.exports === true)) {
    recommended.push("ISO_50001");
  }
  recommended.push("ISO_10002");

  for (const code of recommended) {
    if (!v.qualityCertificates.includes(code)) items.push(CERTIFICATE_ADVICE[code]);
  }

  return items;
}

const HAZARD_TEXT = {
  LESS_HAZARDOUS: "az tehlikeli",
  HAZARDOUS: "tehlikeli",
  VERY_HAZARDOUS: "çok tehlikeli",
} as const;

/** Tehlike sınıfına göre bir ilkyardımcının düştüğü en fazla çalışan sayısı */
const FIRST_AIDER_RATIO = {
  LESS_HAZARDOUS: 20,
  HAZARDOUS: 15,
  VERY_HAZARDOUS: 10,
} as const;

const NUMBER_WORDS = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz", "on"];

function numberText(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

function occupationalSafety(v: Values): string[] {
  const hasIso45001 = v.qualityCertificates.includes("ISO_45001");
  const trainingNote = normalize(v.externalTrainingNote);
  const safetyTraining =
    v.externalTraining === true && /isg|is sagligi|is guvenligi|ilk ?yardim|yangin/.test(trainingNote);

  if (!v.hazardClass) {
    // Tehlike sınıfı seçilmemişse yalnızca ISO 45001 varsa kısa not
    if (!hasIso45001) return [];
    return [
      "Firmanızın ISO 45001 belgesi bulunmaktadır.",
      "Çalışan sayısı ve tehlike sınıfına göre iş güvenliği uzmanı ile işyeri hekimi hizmetlerinin sürdürülmesi, risk değerlendirmesi ve çalışan eğitimlerinin güncel tutulması önerilmektedir.",
    ];
  }

  // Firmanın durumu
  const status = [
    `Firmanız ${HAZARD_TEXT[v.hazardClass]} sınıfta faaliyet göstermekte${hasIso45001 ? " olup ISO 45001 İş Sağlığı ve Güvenliği Yönetim Sistemi belgesi bulunmaktadır" : "dir"}.`,
  ];
  if (safetyTraining) {
    status.push("İş sağlığı ve güvenliği eğitimleri dışarıdan alınmaktadır.");
  }

  // Danışmanlık ekibinin tehlike sınıfına göre metni (texts.ts)
  const ratio = FIRST_AIDER_RATIO[v.hazardClass];
  const employees = v.employeeCount;
  const texts: readonly string[] = OCCUPATIONAL_SAFETY_TEXTS[v.hazardClass];
  const items = texts.map((text) => {
    // İlkyardımcı maddesine firmanın çalışan sayısına göre gereken sayı eklenir
    const at = text.indexOf("zorunludur. ");
    if (!employees || employees <= 0 || !text.includes("ilkyardımcı") || at < 0) return text;
    const needed = Math.ceil(employees / ratio);
    const sentence = `Firmanızın ${employees} çalışanı dikkate alındığında en az ${numberText(needed)} sertifikalı ilkyardımcı bulundurulması gerekmektedir.`;
    const cut = at + "zorunludur. ".length;
    return `${text.slice(0, cut)}${sentence} ${text.slice(cut)}`;
  });

  return [status.join(" "), ...items];
}

function dataProtection(v: Values): string[] {
  if (v.kvkCompliance === false) {
    return [
      "Firmanızda Kişisel Verilerin Korunması Kanunu (KVKK) kapsamında uyum çalışması yapılmamıştır.",
      "Çalışan, müşteri ve tedarikçi verilerine ilişkin kişisel veri işleme envanterinin çıkarılması, aydınlatma metinleri ve açık rıza süreçlerinin hazırlanması, saklama ve imha politikasının oluşturulması ve kayıt yükümlülüğü bulunuyorsa VERBİS kaydının yapılması önerilmektedir.",
    ];
  }
  if (v.kvkCompliance !== true) return [];

  const note = v.kvkComplianceNote;
  const consulting = mentionsAkkas(note) || /danisman/.test(normalize(note));
  const items = [
    mentionsAkkas(note)
      ? "Firmanız, Kişisel Verilerin Korunması Kanunu (KVKK) kapsamında Akkaş Group'tan danışmanlık hizmeti almaktadır."
      : `Firmanızda Kişisel Verilerin Korunması Kanunu (KVKK) kapsamında uyum çalışması yapılmıştır${withNote(note)}.`,
  ];
  items.push(
    consulting
      ? "Mevcut danışmanlık hizmeti kapsamında yürütülen KVKK uyum süreçlerinin daha aktif ve düzenli şekilde takip edilmesi, kişisel veri işleme faaliyetlerinin belirli aralıklarla gözden geçirilmesi ve gerekli güncellemelerin zamanında gerçekleştirilmesi önerilmektedir."
      : "KVKK uyum süreçlerinin düzenli şekilde takip edilmesi, kişisel veri işleme faaliyetlerinin belirli aralıklarla gözden geçirilmesi ve gerekli güncellemelerin zamanında gerçekleştirilmesi önerilmektedir.",
  );
  items.push(
    "Firmanızın çalışan, müşteri ve tedarikçi verilerine ilişkin aydınlatma metinleri, kişisel veri işleme envanteri, saklama ve imha süreçleri ile VERBİS yükümlülüklerinin güncel mevzuat ve işletme faaliyetleri doğrultusunda düzenli olarak kontrol edilmesi sağlanabilir.",
  );
  return items;
}

function socialSecurity(v: Values): string[] {
  const items: string[] = [];

  const first: string[] = [];
  if (v.employeeCount) first.push(`Firmanızda ${v.employeeCount} personel istihdam edilmektedir.`);
  if (v.insuranceIncentive === false) first.push("Sigorta prim teşviklerinden yararlanılmamaktadır.");
  first.push(
    "Yeni işe alınacak personelin yaş, cinsiyet, mesleki yeterlilik ve işe giriş koşullarına göre 6111 sayılı Kanun kapsamındaki ilave istihdam teşvikinden yararlanılabilir.",
  );
  items.push(first.join(" "));

  items.push(
    "Uygun koşullarda sosyal yardım alan hanelerden personel istihdam edilmesi halinde 3294 sayılı Kanun ek 5. madde teşviki; engelli personel istihdamı halinde 14857 kanun numaralı engelli istihdamı teşviki değerlendirilebilir.",
  );

  if (v.hasInvestmentIncentive === true) {
    items.push(
      "Firmanızın Yatırım Teşvik Belgesinde sigorta primi işveren veya sigortalı hissesi desteği bulunması ve uygulama koşullarının sağlanması halinde 16322 veya 26322 kanun numaralı teşviklerden yararlanılabilir.",
    );
  }

  if (v.employmentSupport === false) {
    items.push(
      "İŞKUR ve istihdam desteklerinden yararlanılmamaktadır. İşbaşı eğitim programları ve mesleki eğitim merkezi (MESEM) öğrencileri ile istihdam maliyetlerinin azaltılması değerlendirilebilir.",
    );
  }

  if (v.foreignEmployees === true) {
    items.push(
      `Firmanızda yabancı uyruklu çalışan bulunmaktadır${withNote(v.foreignEmployeesNote)}. Çalışma izinlerinin geçerlilik sürelerinin takip edilmesi gerekmektedir.`,
    );
  }

  return items;
}

function sustainability(v: Values): string[] {
  const items: string[] = [];
  const note = v.carbonFootprintCalculatedNote;

  if (v.carbonFootprintCalculated === true) {
    items.push(
      mentionsAkkas(note)
        ? "Firmanız, Kurumsal Karbon Ayak İzi kapsamındaki çalışmalarını Akkaş Karbon yazılımı üzerinden yürütmektedir. Mevcut çalışmaların daha aktif ve düzenli şekilde takip edilmesi önerilmektedir."
        : `Firmanızın karbon ayak izi hesaplamaları yapılmıştır${withNote(note)}. Mevcut çalışmaların daha aktif ve düzenli şekilde takip edilmesi önerilmektedir.`,
    );
  } else if (v.carbonFootprintCalculated === false) {
    items.push(
      `Firmanızın kurumsal veya ürün bazlı karbon ayak izi hesaplaması yapılmamıştır. ${v.exports === true ? "Avrupa Birliği Yeşil Mutabakatı ve Sınırda Karbon Düzenleme Mekanizması (SKDM) kapsamında ihracat pazarlarındaki beklentiler dikkate alınarak" : "Müşteri ve tedarik zinciri beklentileri dikkate alınarak"} kurumsal karbon ayak izinin hesaplanması önerilmektedir.`,
    );
  }

  if (isManufacturing(v)) {
    items.push(
      "Üretim süreçlerindeki su tüketiminin ve çevresel etkilerin belirlenmesi amacıyla su ayak izi çalışmaları da yürütülebilir.",
    );
  }

  return items;
}

// ---------------------------------------------------------------
// Rapor
// ---------------------------------------------------------------

/** Sonuçlar tablosunun satırları (boş konular atlanır) */
export function buildResultRows(values: Values, today: Date = new Date()): ResultRow[] {
  const rows: ResultRow[] = [
    { topic: "MARKA", items: brand(values) },
    { topic: "KOSGEB", items: kosgeb(values, today) },
    { topic: "TÜBİTAK", items: tubitak(values) },
    { topic: "YATIRIM TEŞVİK BELGESİ", items: investmentIncentive(values, today) },
    { topic: "DIŞ TİCARET DESTEKLERİ", items: foreignTrade(values) },
    { topic: "KALİTE BELGELERİ", items: qualityCertificates(values) },
    { topic: "İŞ SAĞLIĞI VE GÜVENLİĞİ HİZMETLERİ", items: occupationalSafety(values) },
    { topic: "KVK UYUM SÜREÇLERİ", items: dataProtection(values) },
    { topic: "SGK TEŞVİKLERİ", items: socialSecurity(values) },
    { topic: "SÜRDÜRÜLEBİLİRLİK VE ÇEVRESEL UYUM", items: sustainability(values) },
  ];

  return rows.filter((row) => row.items.length > 0);
}

/** "SONUÇLAR" başlığının altındaki giriş paragrafları */
export function buildIntroParagraphs(companyName: string): string[] {
  return [
    `Firmanız ${companyName.trim()} için analiz yapılmış olup, sonuçlar, tespitler ve öneriler raporda bilgilerinize sunulmuştur.`,
    "Değişen dünya koşullarında yatırımcıların kârlarını artırmaları için ülkemiz ve dünya açısından daha verimli sahalarda yenilikçi yatırımlara yönelmeleri kaçınılmazdır. Ancak yatırımların dış kaynaklarla beslenmesi, daha büyük projelere imza atılması ve daha verimli olması açısından özellikle önem taşımaktadır. Bu nedenle yatırımcıların devlet desteğini arkalarına almaları, zaman ve kaynak sorununu çözmenin yanında başarı şansını da artırmaktadır.",
    "Devlet tarafından sağlanan mali destekler özellikle KOBİ'lerin büyümesi ve ülke ekonomisine katkı sağlaması açısından oldukça önemlidir. Verilen destekler kapsamında KOBİ'ler yeni ürünler üreterek pazara sunmakta, hem ülke genelinde hem de yurt dışındaki rekabet güçlerinde artış sağlamaktadır.",
    "Devlet desteklerinden yararlanılması, yeni yatırımların yapılması, kalite belgelerinin alınması, iş sağlığı ve güvenliği hizmetlerinin sağlanması konularında Akkaş Group olarak sizlerle iş birliği yapmak bizi onurlandıracaktır.",
    "Firma yolculuğunuzun, arzu edeceğiniz şekilde hedefine vararak gelişmesini ve diğer kuruluşların da örnek alacağı başarılara ulaşmasını dileriz.",
  ];
}
