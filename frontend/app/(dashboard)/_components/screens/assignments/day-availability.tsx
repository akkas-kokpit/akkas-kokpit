import {
  dayRange,
  splitIso,
  statusOf,
  type Assignment,
} from "@/lib/assignments";

const QUARTER_MS = 15 * 60_000;
/** Bundan kısa boşluklar "boş" sayılmaz */
const MIN_GAP_MS = 60 * 60_000;

export type AvailabilityKind = "free" | "partial" | "full";

type Interval = { start: number; end: number };

export type DayAvailability = {
  kind: AvailabilityKind;
  /** Kartın büyük yazısı: "Şu an boş" (bugün), "Gün boyu boş" (diğer günler), "13:00'ten sonra boş", "Dolu" */
  headline: string;
  /** Altındaki küçük açıklama */
  detail: string;
  /** Doluluk çubuğu için mesai içindeki dolu dilimler (yüzde) */
  segments: { left: number; width: number }[];
  /** Bugünse şu anın çubuktaki yeri (yüzde), değilse null */
  nowPercent: number | null;
  /** "Ata" butonuna basınca forma gelecek saatler */
  suggestion: { startTime: string; endTime?: string } | null;
};

/* ---------- Türkçe ek yardımcıları ---------- */

// Saatin okunuşundaki son kelimeye göre ekler: [ayrılma, yönelme]
// 13:00 → "on üç" → 'ten / 'e,   08:30 → "sekiz otuz" → 'dan / 'a
const SUFFIXES: Record<number, [string, string]> = {
  0: ["dan", "a"],
  1: ["den", "e"],
  2: ["den", "ye"],
  3: ["ten", "e"],
  4: ["ten", "e"],
  5: ["ten", "e"],
  6: ["dan", "ya"],
  7: ["den", "ye"],
  8: ["den", "e"],
  9: ["dan", "a"],
  10: ["dan", "a"],
  20: ["den", "ye"],
  30: ["dan", "a"],
  40: ["tan", "a"],
  50: ["den", "ye"],
};

function lastSpoken(value: number) {
  if (value === 0) return 0;
  return value % 10 !== 0 ? value % 10 : value;
}

/** "13:00" → "13:00'ten" (from) ya da "13:00'e" (to) */
export function timeWith(time: string, kind: "from" | "to"): string {
  const [h, m] = time.split(":").map(Number);
  const pair = SUFFIXES[m !== 0 ? lastSpoken(m) : lastSpoken(h)] ?? [
    "den",
    "e",
  ];
  return `${time}'${kind === "from" ? pair[0] : pair[1]}`;
}

const MONTHS: [string, string][] = [
  ["Ocak", "tan"],
  ["Şubat", "tan"],
  ["Mart", "tan"],
  ["Nisan", "dan"],
  ["Mayıs", "tan"],
  ["Haziran", "dan"],
  ["Temmuz", "dan"],
  ["Ağustos", "tan"],
  ["Eylül", "den"],
  ["Ekim", "den"],
  ["Kasım", "dan"],
  ["Aralık", "tan"],
];

/** "2026-06-03T…" → "3 Haziran'dan beri" */
export function sinceLabel(iso: string): string {
  const { date } = splitIso(iso);
  const [, month, day] = date.split("-").map(Number);
  const [name, suffix] = MONTHS[month - 1];
  return `${day} ${name}'${suffix} beri`;
}

/* ---------- Saat yardımcıları ---------- */

function timeOf(ms: number) {
  return splitIso(new Date(ms)).time;
}

function ceilQuarter(ms: number) {
  return Math.ceil(ms / QUARTER_MS) * QUARTER_MS;
}

/** Şu andan sonraki ilk çeyrek saat: 14:09 → "14:15" (gün dışına taşmaz) */
export function nextQuarter(now: Date): string {
  const next = ceilQuarter(now.getTime());
  const { date, time } = splitIso(new Date(next));
  return date === splitIso(now).date ? time : "23:45";
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged: Interval[] = [];

  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

function freeGaps(busy: Interval[], from: number, to: number): Interval[] {
  const gaps: Interval[] = [];
  let cursor = from;

  for (const interval of busy) {
    if (interval.end <= cursor) continue;
    if (interval.start > cursor)
      gaps.push({ start: cursor, end: Math.min(interval.start, to) });
    cursor = Math.max(cursor, interval.end);
    if (cursor >= to) break;
  }
  if (cursor < to) gaps.push({ start: cursor, end: to });

  return gaps.filter((gap) => gap.end - gap.start >= MIN_GAP_MS);
}

/* ---------- Asıl hesap ---------- */

/**
 * Bir aracın seçili gündeki durumunu özetler.
 * Bugün için geçmiş saatler "boş" sayılmaz, hesap şu andan başlar.
 */
export function computeAvailability(
  date: string,
  assignments: Assignment[],
  now: Date,
  isToday: boolean,
): DayAvailability {
  // Hesap tüm gün üzerinden yapılır: 00:00 – ertesi gün 00:00
  const { from: dayStart, to: dayEnd } = dayRange(date);
  const windowStart = Date.parse(dayStart);
  const windowEnd = Date.parse(dayEnd);
  const span = windowEnd - windowStart;

  const busy = mergeIntervals(
    assignments
      .map((a) => ({
        start: Math.max(Date.parse(a.startedAt), windowStart),
        end: Math.min(a.endedAt ? Date.parse(a.endedAt) : Infinity, windowEnd),
      }))
      .filter((i) => i.end > i.start),
  );

  const segments = busy.map((i) => ({
    left: ((i.start - windowStart) / span) * 100,
    width: ((i.end - i.start) / span) * 100,
  }));

  const nowMs = now.getTime();
  const nowPercent =
    isToday && nowMs > windowStart && nowMs < windowEnd
      ? ((nowMs - windowStart) / span) * 100
      : null;

  const base = { segments, nowPercent };
  const from = isToday
    ? Math.max(windowStart, ceilQuarter(nowMs))
    : windowStart;

  // Bugün ve gün bitmiş ya da bitmesine 1 saatten az kalmış:
  // artık saat boşluğuna değil, aracın şu an kullanımda olup olmadığına bakılır
  if (from >= windowEnd || (isToday && windowEnd - from < MIN_GAP_MS)) {
    const inUse = assignments.some((a) => statusOf(a, now) === "ACTIVE");
    const detail = from >= windowEnd ? "Gün bitti" : "Gün bitmek üzere";
    return inUse
      ? {
          ...base,
          kind: "full",
          headline: "Kullanımda",
          detail,
          suggestion: null,
        }
      : {
          ...base,
          kind: "free",
          headline: "Şu an boş",
          detail,
          suggestion: { startTime: nextQuarter(now) },
        };
  }

  const gaps = freeGaps(busy, from, windowEnd);

  if (gaps.length === 0) {
    return {
      ...base,
      kind: "full",
      headline: "Dolu",
      detail: isToday ? "Gün sonuna kadar atanmış" : "Gün boyu atanmış",
      suggestion: null,
    };
  }

  // Kartta en uzun boşluk öne çıkar, diğerleri açıklamada yazılır
  const first = gaps.reduce((best, gap) =>
    gap.end - gap.start > best.end - best.start ? gap : best,
  );
  const startTime = timeOf(first.start);
  const endTime = first.end < windowEnd ? timeOf(first.end) : undefined;
  const coversAll = first.start === from && first.end === windowEnd;

  if (coversAll) {
    const hasAny = assignments.length > 0;
    return {
      ...base,
      kind: "free",
      // Bugün tek ifade: "Şu an boş". Diğer günlerde "şu an" anlamsız olduğu için "Gün boyu boş"
      headline: isToday ? "Şu an boş" : "Gün boyu boş",
      detail: !hasAny
        ? isToday
          ? "Bugün için ataması yok"
          : "Bu gün için ataması yok"
        : isToday
          ? "Gün sonuna kadar başka ataması yok"
          : "Başka ataması yok",
      suggestion: {
        // Boş bir gün için sabah varsayılanı 08:30
        startTime: !hasAny && !isToday ? "08:30" : startTime,
      },
    };
  }

  let headline: string;
  let detail: string;

  if (first.start === from) {
    headline = `${timeWith(endTime ?? "24:00", "to")} kadar boş`;
    detail = `${endTime} sonrası dolu`;
  } else if (!endTime) {
    headline = `${timeWith(startTime, "from")} sonra boş`;
    detail = isToday ? "Şu an dolu" : `${startTime} öncesi dolu`;
  } else {
    headline = `${startTime}–${endTime} arası boş`;
    detail = "Öncesi ve sonrası dolu";
  }

  if (gaps.length > 1) {
    detail = `Ayrıca boş: ${gaps
      .filter((g) => g !== first)
      .map((g) => `${timeOf(g.start)}–${timeOf(g.end)}`)
      .join(", ")}`;
  }

  return {
    ...base,
    kind: "partial",
    headline,
    detail,
    suggestion: {
      // Gece yarısından başlayan boşlukta forma sabah saati gelsin
      startTime: first.start === windowStart ? "08:00" : startTime,
      endTime,
    },
  };
}
/* ---------- Yaklaşan atama yardımcıları ---------- */

/** "2026-10-18T05:30:00Z" → "18 Ekim 08:30'dan itibaren" */
export function fromLabel(iso: string): string {
  const { date, time } = splitIso(iso);
  const [, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1][0]} ${timeWith(time, "from")} itibaren`;
}

const VOWELS = "aeıioöuü";
const BACK_VOWELS = "aıou";

/** Yönelme eki: "Ali Demir" → "Ali Demir'e", "Test Kullanıcı" → "Test Kullanıcı'ya" */
export function withDative(name: string): string {
  const lower = name.toLocaleLowerCase("tr-TR");
  const lastVowel = [...lower].reverse().find((ch) => VOWELS.includes(ch));
  const suffix = lastVowel && BACK_VOWELS.includes(lastVowel) ? "a" : "e";
  const buffer = VOWELS.includes(lower.at(-1) ?? "") ? "y" : "";
  return `${name}'${buffer}${suffix}`;
}
