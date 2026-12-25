/**
 * Kış / yeni yıl teması ve özel gün kartları.
 * Tarihler Türkiye saatine göredir; süresi biten her şey kendiliğinden kapanır.
 *
 * Yeni bir özel gün için GREETINGS listesine bir satır eklemek yeterlidir.
 */

export type GreetingKind = "yeni-yil" | "mubarek-gun";

export type Greeting = {
  /** Kişinin kartı gördüğü bu adla hatırlanır; her gün için ayrı olmalı */
  id: string;
  kind: GreetingKind;
  /** İlk ve son gün (dahil), YYYY-AA-GG */
  from: string;
  to: string;
  title: (fullName: string) => string;
  text: string;
  /** Mübarek günlerde minareler arasında yazan ışıklı yazı (büyük harf, kısa) */
  mahya?: string;
};

/** Karın ve ışıkların göründüğü günler (dahil) */
const WINTER = { from: "2026-12-25", to: "2027-01-08" };
/** Kış temasının durduğu günler: 4 Ocak 2027 Miraç Kandili */
const WINTER_OFF = ["2027-01-04"];
const NEW_YEAR = "2027-01-01";

const KANDIL_TEXT =
  "Bu mübarek gecenin ailenize ve sevdiklerinize sağlık, huzur ve bereket getirmesini dileriz.";
const BAYRAM_TEXT =
  "Ailenizle ve sevdiklerinizle birlikte sağlık, huzur ve bereket dolu bir bayram dileriz.";

/** Dini günler: Diyanet 2027 takvimi. Aynı güne iki kart düşerse listede önce gelen görünür. */
const GREETINGS: Greeting[] = [
  {
    id: "mirac-2027-01",
    kind: "mubarek-gun",
    from: "2027-01-04",
    to: "2027-01-04",
    title: () => "Miraç Kandiliniz mübarek olsun",
    text: KANDIL_TEXT,
    mahya: "MİRAÇ KANDİLİ",
  },
  {
    id: "yeni-yil-2027",
    kind: "yeni-yil",
    from: NEW_YEAR,
    to: WINTER.to,
    title: (fullName) => `Hayırlı seneler${fullName ? `, Sayın ${fullName}` : ""}`,
    text: "2027'nin sağlık, huzur ve bereket getirmesini dileriz.",
  },
  {
    id: "berat-2027",
    kind: "mubarek-gun",
    from: "2027-01-22",
    to: "2027-01-22",
    title: () => "Berat Kandiliniz mübarek olsun",
    text: KANDIL_TEXT,
    mahya: "BERAT KANDİLİ",
  },
  {
    id: "ramazan-2027",
    kind: "mubarek-gun",
    from: "2027-02-08",
    to: "2027-02-08",
    title: () => "Hayırlı Ramazanlar",
    text: "Ramazan ayının sağlık, huzur ve bereket getirmesini dileriz.",
    mahya: "HOŞ GELDİN RAMAZAN",
  },
  {
    id: "kadir-2027",
    kind: "mubarek-gun",
    from: "2027-03-05",
    to: "2027-03-05",
    title: () => "Kadir Geceniz mübarek olsun",
    text: KANDIL_TEXT,
    mahya: "KADİR GECESİ",
  },
  {
    id: "ramazan-bayrami-2027",
    kind: "mubarek-gun",
    from: "2027-03-08",
    to: "2027-03-11",
    title: () => "Ramazan Bayramınız mübarek olsun",
    text: BAYRAM_TEXT,
    mahya: "İYİ BAYRAMLAR",
  },
  {
    // Arefe cumartesi olduğu için kart cuma gününden başlar
    id: "kurban-bayrami-2027",
    kind: "mubarek-gun",
    from: "2027-05-14",
    to: "2027-05-19",
    title: () => "Kurban Bayramınız mübarek olsun",
    text: BAYRAM_TEXT,
    mahya: "İYİ BAYRAMLAR",
  },
  {
    id: "mevlid-2027",
    kind: "mubarek-gun",
    from: "2027-08-13",
    to: "2027-08-13",
    title: () => "Mevlid Kandiliniz mübarek olsun",
    text: KANDIL_TEXT,
    mahya: "MEVLİD KANDİLİ",
  },
  {
    id: "regaip-2027",
    kind: "mubarek-gun",
    from: "2027-12-02",
    to: "2027-12-02",
    title: () => "Regaip Kandiliniz mübarek olsun",
    text: KANDIL_TEXT,
    mahya: "REGAİP KANDİLİ",
  },
  {
    id: "mirac-2027-12",
    kind: "mubarek-gun",
    from: "2027-12-24",
    to: "2027-12-24",
    title: () => "Miraç Kandiliniz mübarek olsun",
    text: KANDIL_TEXT,
    mahya: "MİRAÇ KANDİLİ",
  },
];

const dayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" });

/** Türkiye'de bugün, YYYY-AA-GG. Yerelde denemek için adrese ?tarih=2027-01-04 yazılabilir. */
export function getSeasonDay(): string {
  if (process.env.NODE_ENV !== "production") {
    const test = new URLSearchParams(window.location.search).get("tarih");
    if (test && /^\d{4}-\d{2}-\d{2}$/.test(test)) return test;
  }
  return dayFormatter.format(new Date());
}

export function isWinterDay(day: string): boolean {
  return day >= WINTER.from && day <= WINTER.to && !WINTER_OFF.includes(day);
}

export function isNewYear(day: string): boolean {
  return day >= NEW_YEAR;
}

// ── Kişinin "Kış teması" tercihi (Görünüm panelinden, bu tarayıcıda) ──

const WINTER_OFF_KEY = "kokpit-winter-off";
const CHANGE_EVENT = "kokpit-season-change";

export function isWinterEnabled(): boolean {
  try {
    return localStorage.getItem(WINTER_OFF_KEY) !== "true";
  } catch {
    return true;
  }
}

export function setWinterEnabled(enabled: boolean) {
  try {
    if (enabled) localStorage.removeItem(WINTER_OFF_KEY);
    else localStorage.setItem(WINTER_OFF_KEY, "true");
  } catch {
    // Tarayıcı izin vermezse tercih hatırlanmaz
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// ── Özel gün kartı: ilk görüldüğü gün boyunca durur, kapatılınca bir daha çıkmaz ──

const greetingKey = (id: string, userId: number) => `kokpit-greeting:${userId}:${id}`;

function readGreeting(id: string, userId: number): string | null {
  try {
    return localStorage.getItem(greetingKey(id, userId));
  } catch {
    return null;
  }
}

function writeGreeting(id: string, userId: number, value: string) {
  try {
    localStorage.setItem(greetingKey(id, userId), value);
  } catch {
    // Tarayıcı izin vermezse kart sonraki girişte yine çıkar
  }
}

const greetingOf = (day: string) =>
  GREETINGS.find((item) => day >= item.from && day <= item.to) ?? null;

/** Bugün kandil, Ramazan'ın ilk günü ya da bayramsa: giriş ekranı ve ana sayfa bandı değişir */
export function findHolyDay(day: string): Greeting | null {
  const greeting = greetingOf(day);
  return greeting?.kind === "mubarek-gun" ? greeting : null;
}

/** Bugün bu kişiye gösterilecek kart; yoksa null. Mübarek günlerde dilek bandın içindedir. */
export function findGreeting(day: string, userId: number): Greeting | null {
  const greeting = greetingOf(day);
  if (!greeting || greeting.kind === "mubarek-gun") return null;
  const seen = readGreeting(greeting.id, userId);
  return seen === null || seen === day ? greeting : null;
}

/** Kart ekrana geldi: yarın yeniden çıkmasın */
export function markGreetingSeen(id: string, userId: number, day: string) {
  if (readGreeting(id, userId) === null) writeGreeting(id, userId, day);
}

export function closeGreeting(id: string, userId: number) {
  writeGreeting(id, userId, "kapatildi");
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** useSyncExternalStore için: gün dönünce ya da tercih değişince haber verir */
export function subscribeSeason(onChange: () => void) {
  const timer = window.setInterval(onChange, 30_000);
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
