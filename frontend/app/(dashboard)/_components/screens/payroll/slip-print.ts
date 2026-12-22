import { formatAmount, MONTH_NAMES, personName, type SlipDetail } from "@/lib/payroll";

const isZero = (value: string) => Number(value) === 0;

export type Line = { label: string; value: string; minus?: boolean; strong?: boolean };

const sum = (values: string[]) => values.reduce((total, value) => total + Number(value), 0);

export function lines(detail: SlipDetail) {
  const { slip, adjustments } = detail;
  const garnishments = detail.garnishments ?? [];
  const grossEarnings = adjustments.filter((item) => item.kind === "GROSS_EARNING" && !isZero(item.amount));
  const grossDeductions = adjustments.filter((item) => item.kind === "GROSS_DEDUCTION" && !isZero(item.amount));
  const grossUps = adjustments.filter((item) => item.kind === "NET_GROSSUP_EARNING");
  // Net girilen ek kazançların brüt karşılığı ve tutarı ücretten hesaplanan (gün/saat) fişler:
  // bordrodaki ek kazanç toplamından listelenenler çıkınca kalan
  const rest =
    Number(slip.grossAdjustments) - sum(grossEarnings.map((item) => item.amount)) + sum(grossDeductions.map((item) => item.amount));
  // Gün/saat ile girilen, tutarı ücretten hesaplanan fişler (ör. "Hafta tatili 2 gün")
  const unitBased = adjustments.filter(
    (item) => (item.kind === "GROSS_EARNING" || item.kind === "GROSS_DEDUCTION") && isZero(item.amount) && Number(item.quantity) > 0,
  );
  const unitText = (item: (typeof adjustments)[number]) =>
    `${item.title} (${Number(item.quantity).toLocaleString("tr-TR")} ${item.paymentUnit === "SAAT" ? "saat" : "gün"})`;
  const restParts = [
    ...(grossUps.length
      ? [`${grossUps.map((item) => item.title).join(", ")} (net ${formatAmount(sum(grossUps.map((item) => item.amount)).toFixed(2))}, brüt karşılığı)`]
      : []),
    ...unitBased.map(unitText),
  ];
  const restLabel = restParts.length ? restParts.join(" + ") : "Diğer ek kazanç / kesinti";

  const earnings: Line[] = [
    { label: `Esas ücret (${slip.premiumDays} gün)`, value: slip.baseSalary },
    { label: "Fazla mesai 1 (%50)", value: slip.overtimePay },
    { label: "Fazla mesai 2 (%25)", value: slip.overtime2Pay },
    { label: "Gece mesaisi", value: slip.nightWorkPay },
    { label: "İşverenin ödediği rapor", value: slip.employerSickPay },
    { label: "Hafta sonu mesaisi", value: slip.weekendPay },
    { label: "Resmi tatil mesaisi", value: slip.holidayPay },
    ...grossEarnings.map((item) => ({ label: item.title, value: item.amount })),
    ...(Math.abs(rest) >= 0.005 ? [{ label: restLabel, value: Math.abs(rest).toFixed(2), minus: rest < 0 }] : []),
    ...grossDeductions.map((item) => ({ label: `${item.title} (brütten)`, value: item.amount, minus: true })),
    { label: "Geç kalma kesintisi", value: slip.lateDeduction, minus: true },
  ].filter((line) => !isZero(line.value));
  earnings.push({ label: "Brüt kazanç", value: slip.grossEarnings, strong: true });

  const deductions: Line[] = [
    { label: slip.sgdp ? "SGDP işçi payı (%7,5, emekli)" : "SGK işçi payı (%14)", value: slip.employeeSgk },
    { label: "İşsizlik işçi payı (%1)", value: slip.employeeUnemployment },
    { label: "Gelir vergisi", value: slip.incomeTaxPayable },
    { label: "Damga vergisi", value: slip.stampTaxPayable },
    { label: "BES", value: slip.besDeduction },
    ...adjustments
      .filter((item) => item.kind === "NET_DEDUCTION")
      .map((item) => ({ label: item.title, value: item.amount })),
    ...garnishments.map((item) => ({
      label: `${item.type === "NAFAKA" ? "Nafaka" : "İcra"} (dosya ${item.fileNo})`,
      value: item.amount,
    })),
  ].filter((line) => !isZero(line.value));

  const netAdditions: Line[] = adjustments
    .filter((item) => item.kind === "NET_EARNING")
    .map((item) => ({ label: `${item.title} (vergisiz)`, value: item.amount }));

  return { earnings, deductions, netAdditions };
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export function printSlip(detail: SlipDetail) {
  const { slip, period } = detail;
  const { earnings, deductions, netAdditions } = lines(detail);
  const rows = (items: Line[]) =>
    items
      .map((line) => `<tr class="${line.strong ? "b" : ""}"><td>${escapeHtml(line.label)}</td><td class="r">${line.minus ? "−" : ""}${formatAmount(line.value)}</td></tr>`)
      .join("");
  const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>Ücret pusulası</title>
<style>
body{font:12px/1.4 system-ui,Segoe UI,Arial,sans-serif;margin:24px;color:#111}
h1{font-size:16px;margin:0 0 2px}p{margin:0 0 12px;color:#555}
.g{display:grid;grid-template-columns:1fr 1fr;gap:16px}table{width:100%;border-collapse:collapse}
td{padding:3px 0;border-bottom:1px solid #ddd}.r{text-align:right;font-variant-numeric:tabular-nums}.b td{font-weight:600;border-bottom:2px solid #333}
h2{font-size:12px;text-transform:uppercase;color:#555;margin:12px 0 4px}.pay{margin-top:16px;font-size:16px;font-weight:700}
.s{margin-top:48px;display:flex;justify-content:space-between}.s div{width:40%;border-top:1px solid #333;padding-top:4px;text-align:center}
</style></head><body>
<h1>Ücret pusulası · ${MONTH_NAMES[period.month - 1]} ${period.year}</h1>
<p>${escapeHtml(personName(slip.person))}${slip.person.company ? " · " + escapeHtml(slip.person.company) : ""}${slip.person.jobTitle ? " · " + escapeHtml(slip.person.jobTitle) : ""} · Prim günü: ${slip.premiumDays}</p>
<div class="g"><div><h2>Kazançlar</h2><table>${rows(earnings)}</table></div>
<div><h2>Kesintiler</h2><table>${rows(deductions)}</table></div></div>
<h2>Net</h2><table>${rows([{ label: "Net ücret", value: slip.netPay }, ...netAdditions, { label: "Ödenecek", value: slip.payable, strong: true }])}</table>
<h2>Vergi</h2><table>${rows([
    { label: "Kümülatif GV matrahı", value: slip.cumulativeTaxBaseAfter },
    { label: "Asgari ücret GV istisnası", value: slip.minimumWageIncomeTaxExemption },
    { label: "Asgari ücret DV istisnası", value: slip.minimumWageStampExemption },
  ])}</table>
<div class="pay">Ödenecek: ${formatAmount(slip.payable)} TL</div>
<div class="s"><div>İşveren</div><div>Çalışan</div></div>
<script>window.onload=function(){window.print()}</script></body></html>`;
  const win = window.open("", "_blank", "width=820,height=900");
  if (!win) return;
  win.document.write(html);
  win.document.close();
}

