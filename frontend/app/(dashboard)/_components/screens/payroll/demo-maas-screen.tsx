"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, FileSpreadsheet, Save } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  fetchDemoSalaryDifferences,
  formatAmount,
  MONTH_NAMES,
  parseAmount,
  saveDemoSalaries,
  type DemoSalaryDifferences,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { errorText, Notice, PayrollActionBar, PayrollHeader, selectClass, usePayrollPeriod } from "./payroll-shared";

function save(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Demo maaş farkı (bilgi): ödeme kararı alınırsa fark sonraki ayın bordrosuna ek ödeme olarak girilir */
async function downloadDemoDiff(all: DemoSalaryDifferences) {
  const data = { ...all, rows: all.rows.filter((row) => row.demoSalary !== null) };
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  const sheet = workbook.addWorksheet("Demo Maaş Farkı");
  sheet.columns = [{ width: 6 }, { width: 11 }, { width: 28 }, { width: 20 }, { width: 8 }, { width: 15 }, { width: 15 }, { width: 16 }, { width: 16 }, { width: 18 }];
  sheet.getCell("A1").value = `DEMO MAAŞ FARKI — ${MONTH_NAMES[data.month - 1]} ${data.year}`;
  sheet.getCell("A1").font = { bold: true, size: 13 };
  sheet.getCell("A2").value =
    "Bilgi amaçlıdır; ödeme yapılmaz. Ödeme kararı alınırsa fark bir sonraki ayın bordrosuna ek ödeme olarak girilir ve vergisi orada kesilir. Yalnız esas ücret karşılaştırılır.";
  sheet.mergeCells(2, 1, 2, 10);
  sheet.getRow(2).alignment = { wrapText: true };
  sheet.getRow(2).height = 30;
  const headRow = 4;
  const head = sheet.getRow(headRow);
  ["Sıra", "Sicil No", "Adı Soyadı", "Firma", "Gün", "Aylık Ücret", "Demo Maaş", "Bordro Neti", "Demo Neti", "Fark (sonraki aya)"].forEach((label, i) => {
    const cell = head.getCell(i + 1);
    cell.value = label;
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE9E9E9" } };
  });
  data.rows.forEach((row, index) => {
    sheet.getRow(headRow + 1 + index).values = [
      index + 1,
      row.sicilNo,
      row.name,
      row.company ?? "",
      row.premiumDays,
      Number(row.wage),
      Number(row.demoSalary ?? 0),
      Number(row.bordroNet),
      Number(row.demoNet ?? 0),
      Number(row.difference ?? 0),
    ];
  });
  const first = headRow + 1;
  const last = headRow + data.rows.length;
  const total = sheet.getRow(last + 1);
  total.getCell(3).value = `TOPLAM (${data.rows.length} kişi)`;
  for (const col of ["H", "I", "J"]) total.getCell(col).value = { formula: `SUM(${col}${first}:${col}${last})` };
  total.font = { bold: true };
  const thin = { style: "thin" as const, color: { argb: "FF888888" } };
  for (let r = headRow; r <= last + 1; r += 1) {
    for (let c = 1; c <= 10; c += 1) sheet.getRow(r).getCell(c).border = { top: thin, left: thin, bottom: thin, right: thin };
  }
  sheet.getColumn(2).numFmt = "@";
  for (const c of [6, 7, 8, 9, 10]) sheet.getColumn(c).numFmt = "#,##0.00";
  sheet.views = [{ state: "frozen", ySplit: headRow }];
  sheet.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  const buffer = await workbook.xlsx.writeBuffer();
  save(
    `demo-maas-farki-${data.year}-${String(data.month).padStart(2, "0")}.xlsx`,
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
}

/**
 * Demo Maaş: ayın bordrosu olan herkes için demo maaş girilir (Ücret Kartı'ndaki alana
 * yazılır; Kıdem-İhbar da oradan okur). Demo maaşla hesaplanacak net ile bordro neti
 * ve farkı gösterir, Excel'e alınır. Bilgi amaçlıdır: bordroya, SGK'ya, vergiye ve
 * ödeme listelerine girmez. Fark ödenecekse sonraki ayın Ek Ödeme fişine (Net) girilir.
 */
export function DemoMaasScreen() {
  const router = useRouter();
  const { year, month, setPeriod } = usePayrollPeriod();
  const [data, setData] = useState<DemoSalaryDifferences | null>(null);
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    () =>
      fetchDemoSalaryDifferences(year, month)
        .then((result) => {
          setData(result);
          setDraft(Object.fromEntries(result.rows.map((row) => [row.userId, row.demoSalary ? formatAmount(row.demoSalary) : ""])));
        })
        .catch((err) => setError(errorText(err))),
    [year, month],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const changed = useMemo(() => {
    if (!data) return [];
    return data.rows.filter((row) => {
      const now = (draft[row.userId] ?? "").trim();
      const before = row.demoSalary ? formatAmount(row.demoSalary) : "";
      return now !== before;
    });
  }, [data, draft]);

  async function saveAll() {
    if (!data) return;
    const items: { userId: number; demoSalary: string | null }[] = [];
    for (const row of changed) {
      const text = (draft[row.userId] ?? "").trim();
      const value = text ? parseAmount(text) : null;
      if (text && !value) return setError(`${row.name}: demo maaş geçerli bir tutar olmalı (ör. 40.000,00).`);
      items.push({ userId: row.userId, demoSalary: value });
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await saveDemoSalaries(items);
      setNotice(`${items.length} kişinin demo maaşı kaydedildi.`);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function excel() {
    if (!data) return;
    if (data.totals.count === 0) return setError("Bu ayda demo maaşı girilmiş kimse yok.");
    if (changed.length > 0) return setError("Kaydedilmemiş değişiklik var. Önce Kaydet'e basın.");
    await downloadDemoDiff(data);
  }

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        title="Demo Maaş"
        description="Demo maaşı girip bordro netiyle farkını görün ve Excel'e alın. Bilgi amaçlıdır: bordroya, SGK ve vergiye, ödeme listelerine girmez."
      />
      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4 text-sm">
        <label className="flex items-center gap-2">
          Dönem
          <select className={cn(selectClass, "w-32")} value={month} onChange={(e) => setPeriod(year, Number(e.target.value))}>
            {MONTH_NAMES.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
          </select>
          <select className={cn(selectClass, "w-24")} value={year} onChange={(e) => setPeriod(Number(e.target.value), month)} aria-label="Yıl">
            {[year - 1, year, year + 1].map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <span className="text-xs text-muted-foreground">
          Demo maaşı ücret kartının yöntemiyle aynı birimde girin: netten brüte çalışanda net, brütten nete çalışanda brüt. Fark ödenmeye
          karar verilirse sonraki ayın Ek Ödeme fişine &quot;Net&quot; olarak girilir.
        </span>
      </section>

      <section className="overflow-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="px-3 py-2 text-left font-medium">Sicil</th>
              <th className="px-3 py-2 text-left font-medium">Adı Soyadı</th>
              <th className="px-3 py-2 text-left font-medium">Firma</th>
              <th className="px-3 py-2 text-left font-medium">Yöntem</th>
              <th className="px-3 py-2 text-right font-medium">Gün</th>
              <th className="px-3 py-2 text-right font-medium">Aylık Ücret</th>
              <th className="px-3 py-2 text-right font-medium">Demo Maaş</th>
              <th className="px-3 py-2 text-right font-medium">Bordro Neti</th>
              <th className="px-3 py-2 text-right font-medium">Demo Neti</th>
              <th className="px-3 py-2 text-right font-medium">Fark</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {data && data.rows.length === 0 && (
              <tr>
                <td colSpan={10} className="px-3 py-6 text-center text-muted-foreground">
                  Bu ay bordro yok. Önce Personel Puantaj Listesi&apos;nden fişleri oluşturup hesaplayın.
                </td>
              </tr>
            )}
            {data?.rows.map((row) => (
              <tr key={row.userId} className="border-t border-border/60">
                <td className="px-3 py-1.5 font-mono text-xs">{row.sicilNo}</td>
                <td className="px-3 py-1.5">{row.name}</td>
                <td className="px-3 py-1.5 text-xs">{row.company ?? "—"}</td>
                <td className="px-3 py-1.5 text-xs">{row.method === "NET" ? "Netten brüte" : "Brütten nete"}</td>
                <td className="px-3 py-1.5 text-right">{row.premiumDays}</td>
                <td className="px-3 py-1.5 text-right">{formatAmount(row.wage)}</td>
                <td className="px-3 py-1 text-right">
                  <Input
                    inputMode="decimal"
                    className="ml-auto h-8 w-32 text-right"
                    value={draft[row.userId] ?? ""}
                    placeholder="—"
                    aria-label={`${row.name} demo maaş`}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [row.userId]: e.target.value }))}
                  />
                </td>
                <td className="px-3 py-1.5 text-right">{formatAmount(row.bordroNet)}</td>
                <td className="px-3 py-1.5 text-right">{row.demoNet ? formatAmount(row.demoNet) : "—"}</td>
                <td className="px-3 py-1.5 text-right font-medium">{row.difference ? formatAmount(row.difference) : "—"}</td>
              </tr>
            ))}
          </tbody>
          {data && data.totals.count > 0 && (
            <tfoot>
              <tr className="border-t border-border font-semibold">
                <td colSpan={7} className="px-3 py-2">Toplam (demo maaşı girilen {data.totals.count} kişi)</td>
                <td className="px-3 py-2 text-right">{formatAmount(data.totals.bordroNet)}</td>
                <td className="px-3 py-2 text-right">{formatAmount(data.totals.demoNet)}</td>
                <td className="px-3 py-2 text-right">{formatAmount(data.totals.difference)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </section>

      <PayrollActionBar>
        <Button onClick={() => void saveAll()} disabled={busy || changed.length === 0}>
          <Save aria-hidden />
          {busy ? "Kaydediliyor…" : changed.length ? `Kaydet (${changed.length})` : "Kaydet"}
        </Button>
        <Button variant="outline" onClick={() => void excel()} disabled={busy || !data}>
          <FileSpreadsheet aria-hidden />
          Excel&apos;e al
        </Button>
        <Button variant="ghost" onClick={() => router.push("/bordrolama/banka-maas")}>
          <ArrowLeft aria-hidden />
          Banka Maaş Ödeme Listesi
        </Button>
      </PayrollActionBar>
    </div>
  );
}
