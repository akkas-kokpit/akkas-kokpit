/**
 * KVK sözleşmesinin sıradaki bitiş / yenileme tarihi.
 *
 * 1. Yazılı bitiş tarihi ileride ise o geçerlidir.
 * 2. Değilse yazılı bitiş ile "sözleşme tarihi + süre"nin geç olanı alınır.
 * 3. O tarih de geçmişse: otomatik uzama varsa süre kadar ileri alınır (rolled),
 *    yoksa ya da bilinmiyorsa süresi geçmiş sayılır.
 *
 * Tarihler "2026-12-22" biçiminde metindir.
 */
export type KvkRenewalInput = {
  contractDate: string | null;
  endDate: string | null;
  months: number | null;
  autoRenew: boolean | null;
};

export type KvkRenewal = {
  date: string | null;
  /** Bugünden kaç gün sonra; geçmişse eksi */
  daysLeft: number | null;
  /** written: yazılı bitiş tarihi · calculated: hesaplandı · rolled: otomatik uzadı */
  source: "written" | "calculated" | "rolled" | null;
};

const DAY = 86_400_000;
const utc = (date: string) => Date.parse(`${date}T00:00:00.000Z`);

/** Ay ekler; ayın son gününü aşarsa o ayın son gününe çeker (31.01 + 1 ay = 28.02) */
export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

export function kvkRenewal(input: KvkRenewalInput, today: string): KvkRenewal {
  const result = (date: string, source: KvkRenewal["source"]): KvkRenewal => ({
    date,
    daysLeft: Math.round((utc(date) - utc(today)) / DAY),
    source,
  });
  const { contractDate, endDate, autoRenew } = input;
  const months = input.months && input.months > 0 ? input.months : null;

  if (endDate && endDate >= today) return result(endDate, "written");

  const calculated = contractDate && months ? addMonths(contractDate, months) : null;
  const base = [endDate, calculated].filter((value): value is string => value !== null).sort().at(-1);
  if (!base) return { date: null, daysLeft: null, source: null };
  if (base >= today) return result(base, "calculated");
  if (!autoRenew || !months) return result(base, base === endDate ? "written" : "calculated");

  // Her adım ilk tarihten hesaplanır ki ay sonları kaymasın
  let step = 1;
  while (addMonths(base, months * step) < today) step += 1;
  return result(addMonths(base, months * step), "rolled");
}
