"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Building2, Download, HandCoins, Landmark, Printer, ReceiptText, Search, Wallet } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import {
  ADJUSTMENT_KIND_LABELS,
  fetchSlip,
  fetchSlips,
  formatAmount,
  formatDays,
  formatMinutes,
  MONTH_NAMES,
  personName,
  runPayroll,
  type PeriodStatus,
  type Slip,
  type SlipDetail,
  type SlipTotals,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import {
  Cell,
  errorText,
  HeadCell,
  Notice,
  PayrollTabs,
  PeriodPicker,
  PeriodStatusBadge,
  TableCard,
  usePayrollPeriod,
} from "./payroll-shared";

const isZero = (value: string) => Number(value) === 0;

/** Bordrolar: dönemin hesaplanmış bordroları, toplamlar ve pusula */
export function SlipsScreen() {
  const { year, month, setPeriod } = usePayrollPeriod();
  const [slips, setSlips] = useState<Slip[] | null>(null);
  const [totals, setTotals] = useState<SlipTotals | null>(null);
  const [status, setStatus] = useState<PeriodStatus>("OPEN");
  const [calculatedAt, setCalculatedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchSlips(year, month);
      setSlips(data.slips);
      setTotals(data.totals);
      setStatus(data.period.status);
      setCalculatedAt(data.period.calculatedAt);
      setError(null);
    } catch (err) {
      setError(errorText(err, "Bordrolar alınamadı."));
    }
  }, [year, month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSlips(null);
    setWarnings([]);
    void load();
  }, [load]);

  async function calculate() {
    setBusy(true);
    setError(null);
    try {
      const result = await runPayroll(year, month);
      setWarnings(result.warnings);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return (slips ?? []).filter((slip) => !q || personName(slip.person).toLocaleLowerCase("tr-TR").includes(q));
  }, [slips, query]);

  const closed = status === "CLOSED";

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Bordrolar"
        description="Ücret kartı, onaylı puantaj ve ek ödemelerden hesaplanır."
        actions={<PeriodPicker year={year} month={month} onChange={setPeriod} />}
      >
        <PayrollTabs />
      </PageHeader>

      {error && <Notice tone="error">{error}</Notice>}
      {status === "OPEN" && (slips?.length ?? 0) > 0 && (
        <Notice tone="info">Bordro hesaplandıktan sonra puantaj ya da ek ödeme değişti. Güncel rakamlar için yeniden hesaplayın.</Notice>
      )}
      {warnings.length > 0 && (
        <Notice tone="info">
          <div className="font-medium">Hesaplandı, ama dikkat:</div>
          <ul className="mt-1 list-disc pl-5">
            {warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        </Notice>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{MONTH_NAMES[month - 1]} {year}</span>
        <PeriodStatusBadge status={status} />
        {calculatedAt && (
          <span className="text-xs text-muted-foreground">Son hesap: {new Date(calculatedAt).toLocaleString("tr-TR")}</span>
        )}
        <div className="relative w-full max-w-60 sm:ml-2">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Personel ara" className="pl-8" />
        </div>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" disabled={!slips?.length} onClick={() => slips && downloadSlipsExcel(slips, year, month)}>
            <Download aria-hidden />
            Excel
          </Button>
          <Button disabled={closed || busy} onClick={calculate}>
            <ReceiptText aria-hidden />
            {busy ? "Hesaplanıyor…" : slips?.length ? "Yeniden hesapla" : "Bordroyu hesapla"}
          </Button>
        </div>
      </div>

      {totals && slips && slips.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
          <StatCard icon={Wallet} tone="teal" label="Toplam brüt" value={formatAmount(totals.grossEarnings)} hint={`${slips.length} kişi`} />
          <StatCard
            icon={Landmark}
            tone="amber"
            label="SGK + vergiler (işçi)"
            value={formatAmount(
              String(
                [totals.employeeSgk, totals.employeeUnemployment, totals.incomeTaxPayable, totals.stampTaxPayable].reduce(
                  (sum, value) => sum + Math.round(Number(value) * 100),
                  0,
                ) / 100,
              ),
            )}
          />
          <StatCard icon={HandCoins} tone="emerald" label="Bankaya ödenecek" value={formatAmount(totals.payable)} />
          <StatCard icon={Building2} tone="violet" label="İşveren maliyeti" value={formatAmount(totals.employerCost)} />
        </div>
      )}

      <TableCard>
        <table className="w-full min-w-[1100px] border-collapse text-sm">
          <thead>
            <tr>
              <HeadCell>Personel</HeadCell>
              <HeadCell className="text-right">Gün</HeadCell>
              <HeadCell className="text-right">Brüt</HeadCell>
              <HeadCell className="text-right">SGK + işsizlik</HeadCell>
              <HeadCell className="text-right">Gelir vergisi</HeadCell>
              <HeadCell className="text-right">Damga</HeadCell>
              <HeadCell className="text-right">BES</HeadCell>
              <HeadCell className="text-right">Net</HeadCell>
              <HeadCell className="text-right">Ek / kesinti</HeadCell>
              <HeadCell className="text-right">Ödenecek</HeadCell>
              <HeadCell className="text-right">İşveren maliyeti</HeadCell>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {slips === null ? (
              <tr><td colSpan={11} className="py-8 text-center text-muted-foreground">Yükleniyor…</td></tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={11} className="py-10 text-center text-muted-foreground">
                  Bu dönem için bordro yok. Puantajları onayladıktan sonra &quot;Bordroyu hesapla&quot;ya basın.
                </td>
              </tr>
            ) : (
              visible.map((slip) => {
                const extra = Number(slip.netEarnings) - Number(slip.netDeductions);
                return (
                  <tr key={slip.id} onClick={() => setOpenId(slip.id)} className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-muted/50">
                    <Cell>
                      <div className="font-medium">{personName(slip.person)}</div>
                      <div className="text-xs text-muted-foreground">{slip.person.company ?? ""}</div>
                    </Cell>
                    <Cell className="text-right">{slip.premiumDays}</Cell>
                    <Cell className="text-right">{formatAmount(slip.grossEarnings)}</Cell>
                    <Cell className="text-right">{formatAmount(String(Number(slip.employeeSgk) + Number(slip.employeeUnemployment)))}</Cell>
                    <Cell className="text-right">{formatAmount(slip.incomeTaxPayable)}</Cell>
                    <Cell className="text-right">{formatAmount(slip.stampTaxPayable)}</Cell>
                    <Cell className="text-right">{isZero(slip.besDeduction) ? "—" : formatAmount(slip.besDeduction)}</Cell>
                    <Cell className="text-right">{formatAmount(slip.netPay)}</Cell>
                    <Cell className={cn("text-right", extra < 0 && "text-rose-700 dark:text-rose-300")}>
                      {extra === 0 ? "—" : `${extra < 0 ? "−" : "+"}${formatAmount(String(Math.abs(extra)))}`}
                    </Cell>
                    <Cell className="text-right font-semibold">{formatAmount(slip.payable)}</Cell>
                    <Cell className="text-right">{formatAmount(slip.employerCost)}</Cell>
                  </tr>
                );
              })
            )}
          </tbody>
          {totals && visible.length > 0 && !query && (
            <tfoot className="tabular-nums">
              <tr className="border-t-2 border-border font-semibold">
                <Cell>Toplam</Cell>
                <Cell />
                <Cell className="text-right">{formatAmount(totals.grossEarnings)}</Cell>
                <Cell className="text-right">{formatAmount(String(Number(totals.employeeSgk) + Number(totals.employeeUnemployment)))}</Cell>
                <Cell className="text-right">{formatAmount(totals.incomeTaxPayable)}</Cell>
                <Cell className="text-right">{formatAmount(totals.stampTaxPayable)}</Cell>
                <Cell className="text-right">{formatAmount(totals.besDeduction)}</Cell>
                <Cell className="text-right">{formatAmount(totals.netPay)}</Cell>
                <Cell />
                <Cell className="text-right">{formatAmount(totals.payable)}</Cell>
                <Cell className="text-right">{formatAmount(totals.employerCost)}</Cell>
              </tr>
            </tfoot>
          )}
        </table>
      </TableCard>

      {openId !== null && <SlipPanel id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Bordro detayı / pusula                                                     */
/* ------------------------------------------------------------------------ */

type Line = { label: string; value: string; minus?: boolean; strong?: boolean };

function lines(detail: SlipDetail) {
  const { slip, adjustments } = detail;
  const earnings: Line[] = [
    { label: `Esas ücret (${slip.premiumDays} gün)`, value: slip.baseSalary },
    { label: "Fazla mesai", value: slip.overtimePay },
    { label: "Hafta tatili çalışması", value: slip.weekendPay },
    { label: "Resmi tatil çalışması", value: slip.holidayPay },
    ...adjustments
      .filter((item) => item.kind === "GROSS_EARNING")
      .map((item) => ({ label: item.title, value: item.amount })),
    { label: "Geç kalma kesintisi", value: slip.lateDeduction, minus: true },
  ].filter((line) => !isZero(line.value));
  earnings.push({ label: "Brüt kazanç", value: slip.grossEarnings, strong: true });

  const deductions: Line[] = [
    { label: "SGK işçi payı (%14)", value: slip.employeeSgk },
    { label: "İşsizlik işçi payı (%1)", value: slip.employeeUnemployment },
    { label: "Gelir vergisi", value: slip.incomeTaxPayable },
    { label: "Damga vergisi", value: slip.stampTaxPayable },
    { label: "BES", value: slip.besDeduction },
    ...adjustments
      .filter((item) => item.kind === "NET_DEDUCTION")
      .map((item) => ({ label: item.title, value: item.amount })),
  ].filter((line) => !isZero(line.value));

  const netAdditions: Line[] = adjustments
    .filter((item) => item.kind === "NET_EARNING")
    .map((item) => ({ label: `${item.title} (vergisiz)`, value: item.amount }));

  return { earnings, deductions, netAdditions };
}

function LineList({ items }: { items: Line[] }) {
  return (
    <dl className="flex flex-col text-sm">
      {items.map((line) => (
        <div key={line.label} className={cn("flex justify-between gap-4 border-b border-border/60 py-1.5 last:border-0", line.strong && "font-semibold")}>
          <dt className={cn(!line.strong && "text-muted-foreground")}>{line.label}</dt>
          <dd className="tabular-nums">{line.minus ? "−" : ""}{formatAmount(line.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border p-3">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

function SlipPanel({ id, onClose }: { id: number; onClose: () => void }) {
  const [detail, setDetail] = useState<SlipDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchSlip(id)
      .then(setDetail)
      .catch((err) => setError(errorText(err, "Bordro alınamadı.")));
  }, [id]);

  return (
    <SidePanel label="Bordro detayı" onClose={onClose} size="lg">
      <div className="flex flex-col gap-4 p-5">
        {error && <Notice tone="error">{error}</Notice>}
        {!detail ? (
          !error && <p className="text-sm text-muted-foreground">Yükleniyor…</p>
        ) : (
          <SlipBody detail={detail} />
        )}
      </div>
    </SidePanel>
  );
}

function SlipBody({ detail }: { detail: SlipDetail }) {
  const { slip, period, timesheet } = detail;
  const { earnings, deductions, netAdditions } = lines(detail);
  const totalDeductions = deductions.reduce((sum, line) => sum + Math.round(Number(line.value) * 100), 0) / 100;

  return (
    <>
      <div className="flex items-start justify-between gap-3 pr-10">
        <div>
          <h2 className="text-lg font-semibold">{personName(slip.person)}</h2>
          <p className="text-sm text-muted-foreground">
            {MONTH_NAMES[period.month - 1]} {period.year} bordrosu
            {slip.person.company && ` · ${slip.person.company}`}
            {slip.person.jobTitle && ` · ${slip.person.jobTitle}`}
          </p>
        </div>
        <Button variant="outline" onClick={() => printSlip(detail)}>
          <Printer aria-hidden />
          Pusula yazdır
        </Button>
      </div>

      <div className="rounded-xl bg-emerald-500/10 p-4">
        <div className="text-xs text-emerald-800 dark:text-emerald-200">Bankaya ödenecek</div>
        <div className="text-2xl font-semibold tabular-nums">{formatAmount(slip.payable)} TL</div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Box title="Kazançlar">
          <LineList items={earnings} />
        </Box>
        <Box title="Kesintiler">
          <LineList items={[...deductions, { label: "Toplam kesinti", value: String(totalDeductions), strong: true }]} />
        </Box>
      </div>

      <Box title="Net">
        <LineList
          items={[
            { label: "Net ücret", value: slip.netPay },
            ...netAdditions,
            ...(isZero(slip.netDeductions) ? [] : [{ label: "Netten kesintiler", value: slip.netDeductions, minus: true }]),
            { label: "Ödenecek", value: slip.payable, strong: true },
          ]}
        />
      </Box>

      <div className="grid gap-3 sm:grid-cols-2">
        <Box title="Vergi">
          <LineList
            items={[
              { label: "GV matrahı", value: slip.incomeTaxBase },
              { label: "Önceki kümülatif matrah", value: slip.cumulativeTaxBaseBefore },
              { label: "Kümülatif matrah", value: slip.cumulativeTaxBaseAfter },
              { label: "Hesaplanan GV", value: slip.incomeTaxCalculated },
              { label: "Asgari ücret GV istisnası", value: slip.minimumWageIncomeTaxExemption },
              { label: "Hesaplanan damga", value: slip.stampTaxCalculated },
              { label: "Asgari ücret DV istisnası", value: slip.minimumWageStampExemption },
            ]}
          />
        </Box>
        <Box title="İşveren">
          <LineList
            items={[
              { label: "SGK matrahı", value: slip.sgkBase },
              { label: "SGK işveren payı", value: slip.employerSgk },
              { label: "İşsizlik işveren payı", value: slip.employerUnemployment },
              { label: "Hazine indirimi", value: slip.treasuryDiscount, minus: true },
              { label: "Toplam maliyet", value: slip.employerCost, strong: true },
            ]}
          />
        </Box>
      </div>

      {timesheet && (
        <Box title="Puantaj">
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
            {[
              ["Çalışılan", `${timesheet.workedDays} gün`],
              ["Hafta tatili", `${timesheet.weekendDays} gün`],
              ["Resmi tatil", `${timesheet.holidayDays} gün`],
              ["Yıllık izin", formatDays(timesheet.annualLeaveDays)],
              ["Rapor", formatDays(timesheet.sickDays)],
              ["Ücretsiz izin", formatDays(timesheet.unpaidLeaveDays)],
              ["Devamsız", formatDays(timesheet.absentDays)],
              ["Fazla mesai", formatMinutes(timesheet.overtimeMinutes)],
              ["Geç kalma kesintisi", formatMinutes(timesheet.lateDeductionMinutes)],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-2">
                <span className="text-muted-foreground">{label}</span>
                <span className="tabular-nums">{value}</span>
              </div>
            ))}
          </div>
        </Box>
      )}

      {detail.adjustments.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Ek kalemler: {detail.adjustments.map((item) => `${item.title} (${ADJUSTMENT_KIND_LABELS[item.kind]})`).join(", ")}
        </p>
      )}
    </>
  );
}

/* ------------------------------------------------------------------------ */
/* Pusula yazdırma ve Excel                                                   */
/* ------------------------------------------------------------------------ */

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function printSlip(detail: SlipDetail) {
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

async function downloadSlipsExcel(slips: Slip[], year: number, month: number) {
  // Kütüphane büyük; yalnızca Excel'e basılınca yüklenir
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`${MONTH_NAMES[month - 1]} ${year}`, { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
  const columns: [string, (slip: Slip) => string | number, number][] = [
    ["Personel", (s) => personName(s.person), 28],
    ["Şirket", (s) => s.person.company ?? "", 20],
    ["Prim günü", (s) => s.premiumDays, 10],
    ["Aylık brüt", (s) => Number(s.monthlyGross), 14],
    ["Esas ücret", (s) => Number(s.baseSalary), 14],
    ["Fazla mesai", (s) => Number(s.overtimePay) + Number(s.weekendPay), 14],
    ["Resmi tatil", (s) => Number(s.holidayPay), 14],
    ["Geç kalma kesintisi", (s) => Number(s.lateDeduction), 14],
    ["Brüt ek ödeme", (s) => Number(s.grossAdjustments), 14],
    ["Brüt kazanç", (s) => Number(s.grossEarnings), 14],
    ["SGK matrahı", (s) => Number(s.sgkBase), 14],
    ["SGK işçi", (s) => Number(s.employeeSgk), 12],
    ["İşsizlik işçi", (s) => Number(s.employeeUnemployment), 12],
    ["GV matrahı", (s) => Number(s.incomeTaxBase), 14],
    ["Kümülatif matrah", (s) => Number(s.cumulativeTaxBaseAfter), 16],
    ["Gelir vergisi", (s) => Number(s.incomeTaxPayable), 12],
    ["Damga vergisi", (s) => Number(s.stampTaxPayable), 12],
    ["BES", (s) => Number(s.besDeduction), 10],
    ["Net ücret", (s) => Number(s.netPay), 14],
    ["Net ek ödeme", (s) => Number(s.netEarnings), 12],
    ["Kesintiler", (s) => Number(s.netDeductions), 12],
    ["Ödenecek", (s) => Number(s.payable), 14],
    ["SGK işveren", (s) => Number(s.employerSgk), 12],
    ["İşsizlik işveren", (s) => Number(s.employerUnemployment), 12],
    ["Hazine indirimi", (s) => Number(s.treasuryDiscount), 12],
    ["İşveren maliyeti", (s) => Number(s.employerCost), 16],
  ];
  sheet.columns = columns.map(([header, , width]) => ({ header, width }));
  sheet.getRow(1).font = { bold: true };
  for (const slip of slips) sheet.addRow(columns.map(([, get]) => get(slip)));
  const totalRow = sheet.addRow(
    columns.map(([, get], index) =>
      index === 0 ? "Toplam" : index < 3 ? "" : Math.round(slips.reduce((sum, slip) => sum + Number(get(slip)), 0) * 100) / 100,
    ),
  );
  totalRow.font = { bold: true };
  for (let col = 4; col <= columns.length; col++) sheet.getColumn(col).numFmt = "#,##0.00";

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `bordro-${year}-${String(month).padStart(2, "0")}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}
