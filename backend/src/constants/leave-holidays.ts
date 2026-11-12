/**
 * Resmi tatiller (2429 sayılı Kanun). İzin iş günü hesabında bu günler sayılmaz.
 * half: true → arife: 13.00'ten sonrası tatil (öğleden önce çalışılır).
 * Dini bayram tarihleri her yıl değişir; yeni yıl gelmeden buraya eklenmeli.
 * Kaynak: Diyanet dini günler takvimi.
 */
export type LeaveHoliday = { date: string; name: string; half?: boolean };

const FIXED: { monthDay: string; name: string; half?: boolean }[] = [
  { monthDay: "01-01", name: "Yılbaşı" },
  { monthDay: "04-23", name: "Ulusal Egemenlik ve Çocuk Bayramı" },
  { monthDay: "05-01", name: "Emek ve Dayanışma Günü" },
  { monthDay: "05-19", name: "Atatürk'ü Anma, Gençlik ve Spor Bayramı" },
  { monthDay: "07-15", name: "Demokrasi ve Millî Birlik Günü" },
  { monthDay: "08-30", name: "Zafer Bayramı" },
  { monthDay: "10-28", name: "Cumhuriyet Bayramı arifesi", half: true },
  { monthDay: "10-29", name: "Cumhuriyet Bayramı" },
];

/** Dini bayramlar (yıla göre) */
const RELIGIOUS: LeaveHoliday[] = [
  // 2026
  { date: "2026-03-19", name: "Ramazan Bayramı arifesi", half: true },
  { date: "2026-03-20", name: "Ramazan Bayramı 1. gün" },
  { date: "2026-03-21", name: "Ramazan Bayramı 2. gün" },
  { date: "2026-03-22", name: "Ramazan Bayramı 3. gün" },
  { date: "2026-05-26", name: "Kurban Bayramı arifesi", half: true },
  { date: "2026-05-27", name: "Kurban Bayramı 1. gün" },
  { date: "2026-05-28", name: "Kurban Bayramı 2. gün" },
  { date: "2026-05-29", name: "Kurban Bayramı 3. gün" },
  { date: "2026-05-30", name: "Kurban Bayramı 4. gün" },
  // 2027
  { date: "2027-03-08", name: "Ramazan Bayramı arifesi", half: true },
  { date: "2027-03-09", name: "Ramazan Bayramı 1. gün" },
  { date: "2027-03-10", name: "Ramazan Bayramı 2. gün" },
  { date: "2027-03-11", name: "Ramazan Bayramı 3. gün" },
  { date: "2027-05-15", name: "Kurban Bayramı arifesi", half: true },
  { date: "2027-05-16", name: "Kurban Bayramı 1. gün" },
  { date: "2027-05-17", name: "Kurban Bayramı 2. gün" },
  { date: "2027-05-18", name: "Kurban Bayramı 3. gün" },
  { date: "2027-05-19", name: "Kurban Bayramı 4. gün" },
];

/** Sabit tatillerin eklendiği yıllar */
const YEARS = [2025, 2026, 2027, 2028];

function buildHolidays(): Map<string, LeaveHoliday> {
  const map = new Map<string, LeaveHoliday>();
  for (const year of YEARS) {
    for (const item of FIXED) {
      const date = `${year}-${item.monthDay}`;
      map.set(date, { date, name: item.name, half: item.half });
    }
  }
  // Dini bayram ile sabit tatil aynı güne düşerse (ör. 19 Mayıs 2027) tam gün sayılır
  for (const item of RELIGIOUS) {
    const existing = map.get(item.date);
    map.set(item.date, {
      date: item.date,
      name: existing ? `${existing.name} / ${item.name}` : item.name,
      half: existing ? existing.half && item.half : item.half,
    });
  }
  return map;
}

export const LEAVE_HOLIDAYS: ReadonlyMap<string, LeaveHoliday> = buildHolidays();

export function holidayList(): LeaveHoliday[] {
  return [...LEAVE_HOLIDAYS.values()].sort((a, b) => a.date.localeCompare(b.date));
}
