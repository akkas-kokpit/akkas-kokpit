import { ANNUAL_REVENUE_OPTIONS } from "@/lib/checkups";
import {
  districtOptionsOf,
  FILTER_FIELDS,
  type ActiveFilter,
  type FilterField,
  type FilterValue,
} from "@/lib/checkup-filters";
import { CITY_NAMES, normalizePlace, TURKEY_LOCATIONS } from "@/lib/turkey-locations";

/**
 * Yazıyla arama: "İstanbul'da ISO 9001 belgesi olmayan, cirosu 50-100 milyon olan firmalar"
 * gibi bir cümleyi Firma raporu filtrelerine çevirir.
 *
 * Yapay zeka kullanılmaz: formdaki sorular belli olduğu için kelimeler kurallarla tanınır.
 * Hiçbir veri dışarı gönderilmez. Anlaşılmayan kelimeler ayrıca bildirilir.
 */

export type QueryResult = {
  filters: ActiveFilter[];
  /** Cümlede tanınmayan kelimeler (kullanıcıya gösterilir) */
  unknownWords: string[];
};

// ---------------------------------------------------------------------------
// Kelimeler
// ---------------------------------------------------------------------------

/** Türkçe küçük harf, aksansız: "İSTANBUL'da" → "istanbulda" */
function normalizeWord(word: string): string {
  return normalizePlace(word);
}

type Token = { raw: string; norm: string; used: boolean };

function tokenize(sentence: string): Token[] {
  const prepared = sentence
    // "50-100", "50 – 100" → "50 ile 100 arasi"
    .replace(/(\d+)\s*[-–]\s*(\d+)/g, "$1 ile $2 arasi")
    // "%20" → "20 yuzde"
    .replace(/%\s*(\d+)/g, "$1 yuzde")
    // "Ar-Ge", "e-ticaret" → tek kelime
    .replace(/([A-Za-zÇĞİÖŞÜçğıöşü])-([A-Za-zÇĞİÖŞÜçğıöşü])/g, "$1$2");
  return prepared
    .split(/[\s,;.!?()]+/)
    .filter(Boolean)
    .map((raw) => ({ raw: raw.replace(/['’]/g, ""), norm: normalizeWord(raw), used: false }))
    .filter((token) => token.norm !== "");
}

/**
 * Ünsüz yumuşaması: "destek" → "desteği", "renk" → "rengi", "kitap" → "kitabı".
 * Kökün son harfi k/p/t ise ek alınca g/b/d olabilir; ikisi de aynı kök sayılır.
 * Kısa köklerde (kvk, osb…) uygulanmaz.
 */
const SOFTENED: Record<string, string> = { k: "g", p: "b", t: "d" };

function stemVariants(stem: string): string[] {
  const soft = SOFTENED[stem.slice(-1)];
  return soft && stem.length >= 4 ? [stem, stem.slice(0, -1) + soft] : [stem];
}

/** Kelime bu kökle (ya da yumuşamış haliyle) başlıyor mu? */
function startsWithStem(word: string, stem: string): boolean {
  return stemVariants(stem).some((variant) => word.startsWith(variant));
}

/** "raporu" kelimesi "rapor" ile başlar; ek en fazla 8 harf olabilir ("desteklerinden") */
function wordMatches(word: string, stem: string): boolean {
  if (/^\d+$/.test(stem)) return word === stem || word.startsWith(stem);
  return startsWithStem(word, stem) && word.length - stem.length <= 8;
}

/** Yer adlarına gelebilen ekler: İstanbul'da, Tuzla'daki, Denizli'den, Bursalı… */
const PLACE_SUFFIXES = [
  "", "da", "de", "ta", "te", "daki", "deki", "taki", "teki", "dan", "den", "tan", "ten",
  "li", "lu", "in", "un", "nin", "nun", "a", "e", "ya", "ye", "ki",
];

/** Yer adı tam olarak (ekleriyle) geçiyor mu? "Çal" ilçesi "çalışan"a takılmasın */
function findPlace(tokens: Token[], name: string): number | undefined {
  const stems = name.split(/\s+/).map(normalizeWord);
  for (let i = 0; i + stems.length <= tokens.length; i++) {
    const ok = stems.every((stem, j) => {
      const word = tokens[i + j].norm;
      if (tokens[i + j].used || !word.startsWith(stem)) return false;
      return j < stems.length - 1 ? word === stem : PLACE_SUFFIXES.includes(word.slice(stem.length));
    });
    if (ok) {
      stems.forEach((_, j) => (tokens[i + j].used = true));
      return i;
    }
  }
  return undefined;
}

type PhraseMatch = { at: number; indexes: number[] };

/**
 * Cümlede bir ifadenin (bir ya da birkaç kelime) geçtiği ilk yer.
 * Kelimelerin arasına en fazla bir kelime girebilir:
 * "ihracat ürünlerine test" ve "ihracat için ürün testi" aynı ifade sayılır.
 */
function matchPhrase(tokens: Token[], phrase: string[]): PhraseMatch | null {
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].used || !wordMatches(tokens[i].norm, phrase[0])) continue;
    const indexes = [i];
    let position = i;
    let ok = true;
    for (let j = 1; j < phrase.length && ok; j++) {
      ok = false;
      for (let k = position + 1; k <= position + 2 && k < tokens.length; k++) {
        if (!tokens[k].used && wordMatches(tokens[k].norm, phrase[j])) {
          // Aradaki kelime de bu ifadeye aittir ("için")
          for (let g = position + 1; g <= k; g++) indexes.push(g);
          position = k;
          ok = true;
          break;
        }
      }
    }
    if (ok) return { at: i, indexes };
  }
  return null;
}

/** Eşleşen ifadenin kelimelerini kullanıldı olarak işaretler */
function consume(tokens: Token[], match: PhraseMatch) {
  match.indexes.forEach((index) => (tokens[index].used = true));
}

/** Tek kelimelik ya da bitişik ifadeler için (ciro, nace…) */
function findPhrase(tokens: Token[], phrase: string[]): number[] {
  const match = matchPhrase(tokens, phrase);
  return match ? [match.at] : [];
}

/** Olumsuzluk: "olmayan", "yok", "almamış", "yapmayan"… */
const NEGATIVE_STEMS = [
  "olmayan",
  "olmadig",
  "olmamis",
  "olmay",
  "yok",
  "yapmayan",
  "yapmadig",
  "yapmamis",
  "yapilmamis",
  "yapilmayan",
  "almayan",
  "almadig",
  "almamis",
  "bulunmayan",
  "katilmayan",
  "katilmamis",
  "yararlanmayan",
  "yararlanmamis",
  "calismayan",
  "degil",
  "eksik",
  "hayir",
  "harici",
];

/** "yaptırmayan", "katılmamış", "yararlanmadığı", "katılmıyor" gibi olumsuz fiil ekleri */
const NEGATIVE_SUFFIXES = [
  "mayan", "meyen", "mamis", "memis", "madig", "medig", "maz", "mez",
  // Şimdiki zaman: "katılmıyor", "yapmıyor", "almıyor", "üretmiyor"
  "miyor", "muyor",
];

const isNegative = (word: string) =>
  NEGATIVE_STEMS.some((stem) => word.startsWith(stem)) ||
  (word.length > 5 && NEGATIVE_SUFFIXES.some((suffix) => word.includes(suffix)));

/** Anlam taşımayan kelimeler: anlaşılmadı listesine girmez */
const STOP_WORDS = [
  "ve",
  "ile",
  "veya",
  "ya",
  "da",
  "de",
  "ama",
  "fakat",
  "ancak",
  "hem",
  "olan",
  "olanlar",
  "olup",
  "var",
  "varsa",
  "firma",
  "firmalar",
  "firmalari",
  "sirket",
  "sirketler",
  "isletme",
  "listele",
  "goster",
  "getir",
  "bul",
  "hangi",
  "hangileri",
  "tum",
  "butun",
  "bana",
  "icin",
  "icinde",
  "bulunan",
  "yer",
  "alan",
  "alanlar",
  "yapan",
  "yapanlar",
  "sahip",
  "belge",
  "belgesi",
  "belgeli",
  "sayisi",
  "adet",
  "tane",
  "kisi",
  "kisilik",
  "en",
  "az",
  "fazla",
  "cok",
  "ustu",
  "uzeri",
  "ustunde",
  "uzerinde",
  "alti",
  "altinda",
  "arasi",
  "arasinda",
  "milyon",
  "milyar",
  "tl",
  "lira",
  "yuzde",
  "orani",
  "olarak",
  "gibi",
  "mi",
  "mu",
  "ne",
  "kadar",
  "su",
  "bu",
  "o",
  "ki",
  "yani",
  "lutfen",
  "katilan",
  "yararlanan",
  "kullanan",
  "alinmis",
  "yapilmis",
  "olmus",
  "calismasi",
  "yapmis",
  "almis",
  "proje",
  "projesi",
  "belgeli",
  "yaptiran",
  "yaptirmis",
  "urun",
  "urunleri",
  "urunlerine",
  "olanlari",
  // "desteği alan", "desteğinden yararlanan": soru adının yanında geçen genel kelimeler
  "destek",
  "yararlan",
  "faydalan",
  // Şimdiki zaman: "desteği alıyor", "ihracat yapıyor"
  "aliyor",
  "alir",
  "yapiyor",
  "yapar",
  "kullaniyor",
  "katiliyor",
  "bulunuyor",
  "mevcut",
];

// ---------------------------------------------------------------------------
// Soruların cümlede nasıl geçebileceği
// ---------------------------------------------------------------------------

/** Her Var/Yok sorusu için cümlede aranan ifadeler (kelime kökleriyle) */
const YES_NO_TERMS: Record<string, string[]> = {
  isInOSB: ["organize sanayi", "osb"],
  hasRAndDCenter: [
    "arge tasarim merkez",
    "ar ge tasarim merkez",
    "arge merkez",
    "ar ge merkez",
    "tasarim merkez",
    "arge",
    "ar ge",
  ],
  hasTechnogirisimBadge: ["teknogirisim", "tekno girisim"],
  kosgebSupport: ["kosgeb destek", "kosgeb yararlan"],
  kosgebProject: ["kosgeb proje"],
  kosgebMember: ["kosgeb uye", "kosgeb kayit", "kosgeb kayd", "kosgeb"],
  tubitakProject: ["tubitak"],
  developmentAgencyProject: ["kalkinma ajans", "ajans proje", "ajans destek"],
  hasDesignRegistration: ["tasarim tescil", "endustriyel tasarim", "tasarim belge"],
  hasPatent: ["patent"],
  hasUtilityModel: ["faydali model"],
  legalConsulting: ["hukuk danisman", "hukuki danisman", "avukat", "hukuk"],
  hasForeignTrademark: [
    "yurt disi tescilli marka",
    "yurtdisi tescilli marka",
    "yurt disi marka",
    "yurtdisi marka",
    "uluslararasi marka",
    "yurt disinda marka",
    "yurtdisinda marka",
    "marka yurt disi",
    "marka yurtdisi",
  ],
  hasDomesticTrademark: [
    "yurt ici tescilli marka",
    "yurtici tescilli marka",
    "yurt ici marka",
    "yurtici marka",
    "tescilli marka",
    "marka tescil",
    "marka",
  ],
  exportProductTesting: [
    "ihracat icin urun test",
    "ihracat urun test",
    "urun test",
    "urunlerine test",
    "test yaptir",
    "test raporu",
  ],
  foreignTradeSupport: ["dis ticaret destek", "ihracat destek", "ticaret bakanlig destek"],
  foreignCustomerVisits: [
    "yurt disi musteri ziyaret",
    "yurtdisi musteri ziyaret",
    "yurt disina musteri ziyaret",
    "musteri ziyaret",
  ],
  foreignAdvertising: ["yurt disi reklam", "yurtdisi reklam", "yurt disi tanitim", "reklam", "tanitim"],
  foreignFacilityPlan: [
    "yurt disi ofis",
    "yurtdisi ofis",
    "yurt disinda ofis",
    "yurt disi depo",
    "yurt disi magaza",
    "showroom",
  ],
  exports: ["ihracat yap", "ihracatci", "ihracat", "ihrac", "disa satis", "export"],
  hasECommerce: ["eticaret", "e ticaret", "online satis", "internetten satis"],
  carbonFootprintCalculated: ["karbon ayak izi", "karbon"],
  fairParticipation: ["fuar"],
  hasCapacityReport: ["kapasite rapor", "kapasite"],
  hasIndustryRegistry: ["sanayi sicil", "sicil belge"],
  hasInvestmentIncentive: ["yatirim tesvik", "tesvik belge"],
  foreignEmployees: ["yabanci calisan", "yabanci personel", "yabanci isci", "calisma izni"],
  kvkCompliance: ["kvkk", "kvk", "kisisel veri"],
  insuranceIncentive: ["sigorta tesvik", "sgk tesvik", "sigorta prim destek"],
  employmentSupport: ["iskur", "istihdam destek", "ilave istihdam", "mesem"],
  globalCompanyRelations: ["kuresel firma", "global firma", "yabanci firma", "uluslararasi firma"],
  externalTraining: ["disaridan egitim", "dis egitim", "egitim"],
};

/** Kalite belgeleri */
const CERTIFICATE_TERMS: Record<string, string[]> = {
  "cert:ISO_9001": ["iso 9001", "9001", "kalite yonetim", "kalite belge"],
  "cert:ISO_10002": ["iso 10002", "10002", "musteri memnuniyet"],
  "cert:ISO_14001": ["iso 14001", "14001", "cevre yonetim", "cevre belge"],
  "cert:ISO_22000": ["iso 22000", "22000", "gida guvenlig"],
  "cert:ISO_27001": ["iso 27001", "27001", "bilgi guvenlig"],
  "cert:ISO_45001": ["iso 45001", "45001", "isg belge", "is sagligi"],
  "cert:ISO_50001": ["iso 50001", "50001", "enerji yonetim"],
};

/** Sayı soruları */
const NUMBER_TERMS: Record<string, string[]> = {
  whiteCollarCount: ["beyaz yaka"],
  blueCollarCount: ["mavi yaka"],
  engineerCount: ["muhendis"],
  employeeCount: ["calisan", "personel", "isci", "eleman"],
};

// ---------------------------------------------------------------------------
// Sayılar: "50'den fazla", "en az 3", "100 ile 250 arası", "50 milyonun üstünde"
// ---------------------------------------------------------------------------

type Range = { min: number | null; max: number | null };

const numberOf = (word: string) => {
  const match = word.match(/^(\d+)/);
  return match ? Number(match[1]) : null;
};

/**
 * Bir sorunun yakınındaki sayı ifadesini okur ve kullanılan kelimeleri işaretler.
 * Sayıdan önce ya da sonra en fazla birkaç kelime bakılır.
 */
function readRange(tokens: Token[], from: number, to: number, multiplier: (tokens: Token[], index: number) => number = () => 1): Range | null {
  for (let i = Math.max(0, from); i < Math.min(tokens.length, to); i++) {
    const token = tokens[i];
    if (token.used) continue;
    const value = numberOf(token.norm);
    if (value === null) continue;
    const scaled = value * multiplier(tokens, i);
    const next = tokens.slice(i + 1, i + 5).map((t) => t.norm);
    const prev = tokens.slice(Math.max(0, i - 2), i).map((t) => t.norm);
    const mark = (count: number) => {
      for (let k = i; k < Math.min(tokens.length, i + count); k++) tokens[k].used = true;
      if (prev.includes("en")) tokens.slice(Math.max(0, i - 2), i).forEach((t) => (t.used = true));
    };

    // "100 ile 250 arası"
    if (next[0] === "ile" && next[1] && numberOf(next[1]) !== null) {
      const second = numberOf(next[1])! * multiplier(tokens, i + 2);
      mark(3 + (next.slice(2).some((w) => w.startsWith("aras")) ? next.slice(2).findIndex((w) => w.startsWith("aras")) + 1 : 0));
      return { min: Math.min(scaled, second), max: Math.max(scaled, second) };
    }
    // "en az 50", "en fazla 50"
    if (prev[prev.length - 2] === "en" || prev[prev.length - 1] === "en" || prev.join(" ").endsWith("en az") || prev.join(" ").endsWith("en fazla")) {
      const word = prev[prev.length - 1];
      if (word === "az") {
        mark(1);
        return { min: scaled, max: null };
      }
      if (word === "fazla" || word === "cok") {
        mark(1);
        return { min: null, max: scaled };
      }
    }
    // "50'den fazla / üstünde / üzeri", "50'den az / altında"
    const after = next.slice(0, 3).findIndex((w) =>
      ["fazla", "cok", "ustu", "uzeri", "ustunde", "uzerinde", "buyuk", "az", "alti", "altinda", "asagi", "kucuk"].some((s) => w.startsWith(s)),
    );
    if (after >= 0) {
      const word = next[after];
      mark(after + 2);
      if (word.startsWith("uzeri") && next[after - 1] === "ve") return { min: scaled, max: null };
      if (["az", "alti", "altinda", "asagi", "kucuk"].some((s) => word.startsWith(s))) {
        return { min: null, max: scaled };
      }
      return { min: scaled, max: null };
    }
    // Sadece sayı: "50 çalışanı olan" → tam olarak değil, en az kabul edilir
    mark(1);
    return { min: scaled, max: scaled };
  }
  return null;
}

/** Ciro: "50 milyon" → 50, "1 milyar" → 1000 (milyon TL cinsinden) */
function revenueMultiplier(tokens: Token[], i: number): number {
  const unit = tokens.slice(i + 1, i + 3).find((t) => t.norm.startsWith("milyon") || t.norm.startsWith("milyar"));
  if (!unit) return 1;
  unit.used = true;
  return unit.norm.startsWith("milyar") ? 1000 : 1;
}

/** Ciro aralıklarının milyon TL karşılığı */
const REVENUE_BANDS: Record<string, [number, number]> = {
  "1-10M": [1, 10],
  "10-50M": [10, 50],
  "50-100M": [50, 100],
  "100-250M": [100, 250],
  "250M-1B": [250, 1000],
  "1B+": [1000, Infinity],
};

function revenueOptionsFor(range: Range): string[] {
  const min = range.min ?? 0;
  const max = range.max ?? Infinity;
  const options = ANNUAL_REVENUE_OPTIONS.map((option) => option.value as string);
  // "50-100 milyon": tamamen aralığın içinde kalanlar; "100 milyonun üstü" gibi açık
  // aralıklarda ya da içte kalan yoksa aralıkla kesişenler
  const inside = options.filter((value) => {
    const [lo, hi] = REVENUE_BANDS[value];
    return lo >= min && hi <= max;
  });
  if (range.min !== null && range.max !== null && range.min !== range.max && inside.length) {
    return inside;
  }
  return options.filter((value) => {
    const [lo, hi] = REVENUE_BANDS[value];
    return hi > min && lo < max;
  });
}

// ---------------------------------------------------------------------------
// Ana fonksiyon
// ---------------------------------------------------------------------------

const fieldById = (id: string): FilterField | undefined => FILTER_FIELDS.find((f) => f.id === id);

export function parseCheckupQuery(sentence: string): QueryResult {
  const tokens = tokenize(sentence);
  const filters: ActiveFilter[] = [];
  const add = (fieldId: string, value: FilterValue) => {
    if (!fieldById(fieldId)) return;
    const rest = filters.filter((filter) => filter.fieldId !== fieldId);
    filters.length = 0;
    filters.push(...rest, { fieldId, value });
  };

  // 1. İl ve ilçe
  let city: string | null = null;
  for (const name of CITY_NAMES) {
    if (findPlace(tokens, name) !== undefined) {
      city = name;
      add("city", { kind: "values", values: [name] });
      break;
    }
  }
  for (const cityName of city ? [city] : CITY_NAMES) {
    const match = (TURKEY_LOCATIONS[cityName] ?? [])
      .filter((district) => district !== "Merkez")
      .find((district) => findPlace(tokens, district) !== undefined);
    if (match) {
      if (!city) add("city", { kind: "values", values: [cityName] });
      const option = districtOptionsOf(cityName).find((o) => o.label === match);
      if (option) add("district", { kind: "values", values: [option.value] });
      break;
    }
  }

  // 2. Var / Yok soruları ve kalite belgeleri: uzun ifadeler önce (ör. "yurt dışı marka" > "marka")
  type Hit = { fieldId: string; at: number; length: number };
  const hits: Hit[] = [];
  const allTerms = [
    ...Object.entries(CERTIFICATE_TERMS),
    ...Object.entries(YES_NO_TERMS),
  ].flatMap(([fieldId, phrases]) =>
    phrases.map((phrase) => ({ fieldId, stems: phrase.split(" ") })),
  );
  allTerms.sort((a, b) => b.stems.length - a.stems.length || b.stems.join("").length - a.stems.join("").length);
  for (const term of allTerms) {
    if (hits.some((hit) => hit.fieldId === term.fieldId)) continue;
    const match = matchPhrase(tokens, term.stems);
    if (!match) continue;
    consume(tokens, match);
    hits.push({ fieldId: term.fieldId, at: match.at, length: match.indexes.length });
  }
  // Aynı soruya ait diğer kelimeler de o soruya sayılır ("arge tasarım merkezi")
  for (const term of allTerms) {
    if (!hits.some((hit) => hit.fieldId === term.fieldId)) continue;
    let match = matchPhrase(tokens, term.stems);
    while (match) {
      consume(tokens, match);
      match = matchPhrase(tokens, term.stems);
    }
  }
  hits.sort((a, b) => a.at - b.at);

  // Her soru için olumlu mu olumsuz mu? Olumsuzluk ifadesi sorudan sonra,
  // bir sonraki soruya kadar aranır (en fazla 4 kelime).
  const CONNECTORS = ["ve", "ile", "veya", "ya", "da", "de", "hem"];
  const polarity = hits.map((hit, index) => {
    const end = Math.min(
      index + 1 < hits.length ? hits[index + 1].at : tokens.length,
      hit.at + hit.length + 4,
    );
    let negative = false;
    let explicit = false;
    // İfadenin kendi kelimeleri de bakılır: "kosgeb desteğinden yararlanmamış"
    // cümlesinde "yararlanmamış" ifadenin bir parçası olarak eşleşmiş olabilir.
    for (let i = hit.at + 1; i < end; i++) {
      if (isNegative(tokens[i].norm)) {
        negative = true;
        explicit = true;
        tokens[i].used = true;
      }
      if (i >= hit.at + hit.length && !CONNECTORS.includes(tokens[i].norm)) explicit = true;
    }
    return { negative, explicit, end };
  });
  // "tasarım tescili ve faydalı modeli olmayan": ikisi de olmayan
  for (let i = hits.length - 2; i >= 0; i--) {
    if (!polarity[i].explicit) polarity[i].negative = polarity[i + 1].negative;
  }

  hits.forEach((hit, index) => {
    const { negative, end } = polarity[index];
    const field = fieldById(hit.fieldId);
    if (!negative && field?.kind === "yesno" && field.countKey) {
      // "en az 3 patenti olan", "%20'den fazla ihracat yapan"
      const range = readRange(tokens, hit.at - 4, hit.at) ?? readRange(tokens, hit.at + hit.length, end);
      add(hit.fieldId, { kind: "values", values: ["yes"], minCount: range?.min ?? null });
      return;
    }
    add(hit.fieldId, { kind: "values", values: [negative ? "no" : "yes"] });
  });

  // 3. Ciro
  const revenueAt = findPhrase(tokens, ["ciro"])[0];
  if (revenueAt !== undefined) {
    tokens[revenueAt].used = true;
    const range =
      readRange(tokens, revenueAt + 1, revenueAt + 8, revenueMultiplier) ??
      readRange(tokens, revenueAt - 6, revenueAt, revenueMultiplier);
    if (range) {
      const values = revenueOptionsFor(range);
      if (values.length) add("annualRevenue", { kind: "values", values });
    }
  }

  // 4. Sayı soruları (çalışan, mühendis…)
  for (const [fieldId, phrases] of Object.entries(NUMBER_TERMS)) {
    for (const phrase of phrases) {
      const match = matchPhrase(tokens, phrase.split(" "));
      if (!match) continue;
      consume(tokens, match);
      const at = match.at;
      const after = match.indexes[match.indexes.length - 1] + 1;
      const range = readRange(tokens, at - 5, at) ?? readRange(tokens, after, after + 6);
      if (range) add(fieldId, { kind: "range", min: range.min, max: range.max === range.min ? null : range.max });
      break;
    }
  }

  // 5. NACE kodu: "nace 25", "25.11 sektörü"
  const naceAt = findPhrase(tokens, ["nace"])[0];
  const naceCode = sentence.match(/\b\d{2}(?:\.\d{1,2}){0,2}\b/);
  if (naceAt !== undefined && naceCode) {
    tokens[naceAt].used = true;
    tokens.forEach((t) => {
      if (t.raw.startsWith(naceCode[0])) t.used = true;
    });
    add("naceCode", { kind: "text", text: naceCode[0] });
  }

  const unknownWords = tokens
    .filter(
      (t) =>
        !t.used &&
        !isNegative(t.norm) &&
        !/^\d/.test(t.norm) &&
        t.norm.length > 1 &&
        !STOP_WORDS.some((stop) => t.norm === stop || (stop.length > 3 && startsWithStem(t.norm, stop))),
    )
    .map((t) => t.raw);

  return { filters, unknownWords };
}
