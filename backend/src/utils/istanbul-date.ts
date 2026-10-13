const istanbulDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** İstanbul saatine göre bugünün tarihi: "2026-10-13" */
export function todayInIstanbul(): string {
  return istanbulDateFormatter.format(new Date());
}

/** "2026-10-13" → veritabanındaki tarih alanı için Date */
export function toDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Veritabanındaki tarih alanı → "2026-10-13" */
export function fromDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = toDateOnly(value);

  return !Number.isNaN(date.getTime()) && fromDateOnly(date) === value;
}
