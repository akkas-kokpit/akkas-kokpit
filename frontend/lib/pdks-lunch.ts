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

export function pdksLunchSeconds(from: number, elapsedSeconds: number) {
  if (!Number.isFinite(from) || elapsedSeconds <= 0) return 0;
  return elapsedScheduledBreak(from + elapsedSeconds * 1000) - elapsedScheduledBreak(from);
}
