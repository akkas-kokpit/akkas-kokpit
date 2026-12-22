/** Kişiye mesai girilmemişse genel mesai (dk): 08:45–18:30 */
export const PDKS_DEFAULT_WORKDAY = [8 * 60 + 45, 18 * 60 + 30] as const;
export const PDKS_DEFAULT_START_TIME = "08:45";
export const PDKS_DEFAULT_END_TIME = "18:30";

const DAY_SECONDS = 24 * 60 * 60;
const ISTANBUL_OFFSET_SECONDS = 3 * 60 * 60;
export const PDKS_SCHEDULED_BREAKS = [
  [10 * 60, 10 * 60 + 5],
  [11 * 60, 11 * 60 + 5],
  [12 * 60 + 20, 13 * 60],
  [14 * 60 + 30, 14 * 60 + 35],
  [16 * 60, 16 * 60 + 5],
  [17 * 60 + 30, 17 * 60 + 35],
] as const;

function elapsedScheduledBreak(timestamp: number) {
  const local = Math.floor(timestamp / 1000) + ISTANBUL_OFFSET_SECONDS;
  const day = Math.floor(local / DAY_SECONDS);
  const time = local - day * DAY_SECONDS;
  return PDKS_SCHEDULED_BREAKS.reduce((total, [start, end]) => {
    const startSeconds = start * 60;
    const endSeconds = end * 60;
    return total + day * (endSeconds - startSeconds) +
      Math.max(0, Math.min(time, endSeconds) - startSeconds);
  }, 0);
}

/**
 * Canlı sayaç: son yanıttan (serverTime) bu yana geçen sürenin, çalışmanın sayılmaya
 * başladığı andan (mesai başlama saati) sonraki kısmı. Öncesi çalışmaya sayılmaz.
 */
export function pdksCountedSince(
  serverTimeMs: number,
  elapsedSeconds: number,
  countingStartsAt?: string | null,
) {
  const startMs = countingStartsAt ? Date.parse(countingStartsAt) : NaN;
  const from = Number.isFinite(startMs) ? Math.max(serverTimeMs, startMs) : serverTimeMs;
  const seconds = Math.max(0, Math.floor((serverTimeMs + elapsedSeconds * 1000 - from) / 1000));
  return { from, seconds };
}

export function pdksLunchSeconds(from: number, elapsedSeconds: number) {
  if (!Number.isFinite(from) || elapsedSeconds <= 0) return 0;
  return elapsedScheduledBreak(from + elapsedSeconds * 1000) - elapsedScheduledBreak(from);
}

/**
 * Kalan net süre bu andan itibaren çalışılırsa günün tamamlanacağı an (ms).
 * Ofiste planlı molalar (öğle arası, çay molaları) araya girer ve süreye
 * eklenir; uzaktan mesaide planlı mola düşülmez. Dakikaya yukarı yuvarlanır:
 * gösterilen saatte çıkan kişi hedefi eksiksiz tamamlamış olur.
 */
export function pdksFinishAt(fromMs: number, remainingSeconds: number, remote = false) {
  if (!Number.isFinite(fromMs) || remainingSeconds <= 0) return fromMs;
  const netAfter = (seconds: number) => seconds - (remote ? 0 : pdksLunchSeconds(fromMs, seconds));
  // net süre geçen süreyle birlikte artar (azalmaz): ikili arama ile ilk yeten saniye
  let low = remainingSeconds;
  let high = remainingSeconds + DAY_SECONDS;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (netAfter(mid) >= remainingSeconds) high = mid;
    else low = mid + 1;
  }
  // Sayaç tam saniye sayar: saniyenin küsuratı bir dakika ileri atmasın
  return Math.ceil((fromMs + low * 1000 - 999) / 60_000) * 60_000;
}
