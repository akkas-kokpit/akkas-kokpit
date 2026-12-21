/**
 * İcra / nafaka kesintisinin aylık hesabı (veritabanına dokunmaz).
 *
 * - Nafaka dosyaları önce kesilir: aylık tutar girilmişse o, yoksa netin oranı.
 * - İcra dosyaları sırayla kesilir (İşlem Tarihi, Sıra No): ilk dosyanın oranı
 *   (varsayılan 1/4) kadar pay ayrılır; dosya biterse kalan pay sıradaki
 *   dosyaya geçer. Aylık tutar girilmişse o dosyadan en çok o kadar kesilir.
 * - Hiçbir dosyadan kalan borcundan fazlası kesilmez; toplam kesinti
 *   ödenecek tutarı aşmaz.
 * - Dosya, İşlem Tarihi'nin ayından başlar; kapatılan dosya Bitiş Tarihi'nin
 *   ayından sonra kesilmez.
 */

import { max, min, ratio, round2, ZERO, type Money } from "./money.js";

export type GarnishmentFile = {
  id: number;
  type: "ICRA" | "NAFAKA";
  sequence: number;
  date: Date;
  endDate: Date | null;
  monthlyAmount: Money;
  ratio: string;
};

/** "1/4", "%25", "25%", "0,25" → [pay, payda]; geçersizse null */
export function parseRatio(text: string): [number, number] | null {
  const value = text.trim().replace(/\s+/g, "");
  if (!value) return null;
  const fraction = /^(\d+)\/(\d+)$/.exec(value);
  if (fraction) {
    const [num, den] = [Number(fraction[1]), Number(fraction[2])];
    return den > 0 && num <= den ? [num, den] : null;
  }
  const percent = /^%?(\d{1,3}(?:[.,]\d{1,2})?)%?$/.exec(value);
  if (percent && value.includes("%")) {
    const hundredths = Math.round(Number(percent[1].replace(",", ".")) * 100);
    return hundredths <= 10000 ? [hundredths, 10000] : null;
  }
  const decimal = /^0?[.,](\d{1,4})$/.exec(value);
  if (decimal) return [Number(decimal[1]), 10 ** decimal[1].length];
  return null;
}

function monthStart(year: number, month: number) {
  return Date.UTC(year, month - 1, 1);
}

function monthEnd(year: number, month: number) {
  return Date.UTC(year, month, 0);
}

export function isApplicable(file: GarnishmentFile, year: number, month: number) {
  if (file.date.getTime() > monthEnd(year, month)) return false;
  if (file.endDate && file.endDate.getTime() < monthStart(year, month)) return false;
  return true;
}

/**
 * @param net  Kesintiye esas net ücret
 * @param available  Kesilebilecek en çok tutar (ödenecek tutar)
 * @param remaining  Dosyaların bu aydan önceki kalan borcu
 */
export function garnishmentLines(
  files: GarnishmentFile[],
  remaining: Map<number, Money>,
  year: number,
  month: number,
  net: Money,
  available: Money,
) {
  const lines: { garnishmentId: number; amount: Money }[] = [];
  const rest = new Map(remaining);
  let left = max(ZERO, available);
  const base = max(ZERO, net);
  const share = (file: GarnishmentFile) => {
    const parsed = parseRatio(file.ratio) ?? [1, 4];
    return round2(ratio(base, parsed[0], parsed[1]));
  };
  const take = (file: GarnishmentFile, wanted: Money) => {
    const amount = round2(min(min(wanted, rest.get(file.id) ?? ZERO), left));
    if (amount <= ZERO) return ZERO;
    lines.push({ garnishmentId: file.id, amount });
    rest.set(file.id, (rest.get(file.id) ?? ZERO) - amount);
    left -= amount;
    return amount;
  };

  const active = files
    .filter((file) => isApplicable(file, year, month) && (remaining.get(file.id) ?? ZERO) > ZERO)
    .sort((a, b) => a.date.getTime() - b.date.getTime() || a.sequence - b.sequence || a.id - b.id);

  for (const file of active.filter((f) => f.type === "NAFAKA")) {
    take(file, file.monthlyAmount > ZERO ? file.monthlyAmount : share(file));
  }

  const icra = active.filter((f) => f.type === "ICRA");
  if (icra.length) {
    let budget = share(icra[0]);
    for (const file of icra) {
      if (budget <= ZERO || left <= ZERO) break;
      const wanted = file.monthlyAmount > ZERO ? min(budget, file.monthlyAmount) : budget;
      budget -= take(file, wanted);
      // Sıra haczi: dosya bitmeden sıradakine geçilmez
      if ((rest.get(file.id) ?? ZERO) > ZERO) break;
    }
  }
  return lines;
}
