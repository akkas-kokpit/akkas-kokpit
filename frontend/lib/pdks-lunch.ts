const DAY_SECONDS = 24 * 60 * 60;
const ISTANBUL_OFFSET_SECONDS = 3 * 60 * 60;
const LUNCH_START_SECONDS = 12 * 60 * 60 + 20 * 60;
const LUNCH_END_SECONDS = 13 * 60 * 60;

function elapsedLunch(timestamp: number) {
  const local = Math.floor(timestamp / 1000) + ISTANBUL_OFFSET_SECONDS;
  const day = Math.floor(local / DAY_SECONDS);
  const time = local - day * DAY_SECONDS;
  return day * (LUNCH_END_SECONDS - LUNCH_START_SECONDS) +
    Math.max(0, Math.min(time, LUNCH_END_SECONDS) - LUNCH_START_SECONDS);
}

export function pdksLunchSeconds(from: number, elapsedSeconds: number) {
  if (!Number.isFinite(from) || elapsedSeconds <= 0) return 0;
  return elapsedLunch(from + elapsedSeconds * 1000) - elapsedLunch(from);
}
