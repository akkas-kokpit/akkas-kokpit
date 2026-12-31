"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, FileSpreadsheet, RotateCcw, Save, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  buildAccountingVoucher,
  fetchAccountingAccounts,
  formatAmount,
  MONTH_NAMES,
  saveAccountingAccounts,
  type AccountingAccount,
  type AccountingVoucher,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { errorText, Notice, PayrollActionBar, PayrollHeader, selectClass, usePayrollPeriod } from "./payroll-shared";
import { useConfirm } from "../../use-confirm";

const pad = (n: number) => String(n).padStart(2, "0");
const trDay = (iso: string) => iso.split("-").reverse().join(".");

/** Fiş Excel'i: firma başına bir fiş sayfası + kişi dökümü */
async function downloadVoucher(voucher: AccountingVoucher) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  const thin = { style: "thin" as const, color: { argb: "FF888888" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const shade = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFE9E9E9" } };
  const used = new Set<string>();
  const sheetName = (raw: string) => {
    let name = raw.replace(/[:\\/?*[\]]/g, " ").slice(0, 28);
    for (let i = 2; used.has(name); i += 1) name = `${raw.slice(0, 25)} ${i}`;
    used.add(name);
    return name;
  };

  for (const v of voucher.vouchers) {
    const firm = v.company ?? "Firması girilmemiş personel";
    const severance = v.kind === "SEVERANCE";
    const sheet = workbook.addWorksheet(sheetName(`${severance ? "Kıdem" : "Fiş"} ${firm}`));
    sheet.columns = [{ width: 14 }, { width: 34 }, { width: 18 }, { width: 46 }, { width: 16 }, { width: 16 }];
    sheet.getCell("A1").value = severance ? "MUHASEBE FİŞİ (KIDEM-İHBAR TAZMİNATI)" : "MUHASEBE FİŞİ (MAAŞ TAHAKKUKU)";
    sheet.getCell("A1").font = { bold: true, size: 13 };
    [
      `Firma: ${firm}`,
      `Fiş tarihi: ${trDay(v.date)}`,
      `Açıklama: ${v.description}`,
      `Dönem: ${MONTH_NAMES[voucher.month - 1]} ${voucher.year} · ${v.personCount} kişi`,
    ].forEach((text, i) => {
      sheet.getRow(i + 2).getCell(1).value = text;
      sheet.mergeCells(i + 2, 1, i + 2, 6);
    });
    const head = 7;
    ["Hesap Kodu", "Hesap Adı", "Masraf Merkezi", "Açıklama", "Borç", "Alacak"].forEach((label, i) => {
      const cell = sheet.getRow(head).getCell(i + 1);
      cell.value = label;
      cell.font = { bold: true };
      cell.fill = shade;
      cell.border = border;
    });
    v.lines.forEach((line, index) => {
      const row = sheet.getRow(head + 1 + index);
      row.values = [line.code, line.name, line.costCenter ?? "", line.description, Number(line.debit) || null, Number(line.credit) || null];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        if (col <= 6) cell.border = border;
      });
    });
    const first = head + 1;
    const last = head + v.lines.length;
    const total = sheet.getRow(last + 1);
    total.getCell(4).value = "TOPLAM";
    total.getCell(5).value = { formula: `SUM(E${first}:E${last})`, result: Number(v.totalDebit) };
    total.getCell(6).value = { formula: `SUM(F${first}:F${last})`, result: Number(v.totalCredit) };
    total.font = { bold: true };
    for (let c = 1; c <= 6; c += 1) {
      total.getCell(c).border = border;
      total.getCell(c).fill = shade;
    }
    sheet.getColumn(1).numFmt = "@";
    sheet.getColumn(5).numFmt = "#,##0.00";
    sheet.getColumn(6).numFmt = "#,##0.00";
    let after = last + 3;
    // Masraf merkezi özeti: her merkezin işveren maliyeti
    if (v.costCenters && v.costCenters.length > 0) {
      const titleRow = sheet.getRow(after);
      titleRow.getCell(1).value = "MASRAF MERKEZİ ÖZETİ";
      titleRow.font = { bold: true };
      const labels = ["Masraf Merkezi", "Kişi", "Brüt", "SGK işveren", "İşsizlik işveren", "İşveren maliyeti"];
      labels.forEach((label, i) => {
        const cell = sheet.getRow(after + 1).getCell(i + 1);
        cell.value = label;
        cell.font = { bold: true };
        cell.fill = shade;
        cell.border = border;
      });
      v.costCenters.forEach((c, i) => {
        const row = sheet.getRow(after + 2 + i);
        row.values = [c.costCenter, c.personCount, Number(c.gross), Number(c.employerSgk), Number(c.employerUnemployment), Number(c.employerCost)];
        row.eachCell({ includeEmpty: true }, (cell, col) => {
          if (col <= 6) cell.border = border;
          if (col >= 3 && col <= 6) cell.numFmt = "#,##0.00";
        });
      });
      after += v.costCenters.length + 3;
    }
    const sign = sheet.getRow(after + 1);
    sign.getCell(1).value = "Hazırlayan";
    sign.getCell(4).value = "Kontrol eden (muhasebe)";
    sign.font = { bold: true };
    sheet.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

    // Kişi dökümü: fişteki toplamların kimden geldiği
    const people = workbook.addWorksheet(sheetName(`${severance ? "Kıdem döküm" : "Döküm"} ${firm}`));
    const cols: Array<[string, keyof (typeof v.people)[number]]> = [
      ["Sicil No", "sicilNo"],
      ["Adı Soyadı", "name"],
      ["Masraf Merkezi", "costCenter"],
      ["Brüt + vergisiz ek", "gross"],
      ["SGK/SGDP işçi", "employeeSgk"],
      ["İşsizlik işçi", "employeeUnemployment"],
      ["Gelir vergisi", "incomeTax"],
      ["Damga vergisi", "stampTax"],
      ["BES", "bes"],
      ["İcra/nafaka", "garnishment"],
      ["Avans/diğer", "otherDeductions"],
      ["Ödenecek net", "payable"],
      ["SGK/SGDP işveren", "employerSgk"],
      ["İşsizlik işveren", "employerUnemployment"],
      ["Hazine indirimi", "treasury"],
      ["Teşvik indirimi", "incentive"],
    ];
    people.columns = cols.map(([, key]) => ({ width: key === "name" ? 26 : key === "sicilNo" ? 11 : key === "costCenter" ? 18 : 15 }));
    const headRow = people.getRow(1);
    cols.forEach(([label], i) => {
      const cell = headRow.getCell(i + 1);
      cell.value = label;
      cell.font = { bold: true };
      cell.fill = shade;
      cell.alignment = { wrapText: true };
    });
    v.people.forEach((p, index) => {
      people.getRow(index + 2).values = cols.map(([, key]) =>
        key === "sicilNo" || key === "name" || key === "costCenter" ? (p[key] ?? "") : Number(p[key]),
      );
    });
    const sumRow = people.getRow(v.people.length + 2);
    sumRow.getCell(2).value = "TOPLAM";
    cols.forEach(([, key], i) => {
      if (key === "sicilNo" || key === "name" || key === "costCenter") return;
      const letter = people.getColumn(i + 1).letter;
      sumRow.getCell(i + 1).value = {
        formula: `SUM(${letter}2:${letter}${v.people.length + 1})`,
        result: v.people.reduce((t, p) => t + Number(p[key]), 0),
      };
      people.getColumn(i + 1).numFmt = "#,##0.00";
    });
    sumRow.font = { bold: true };
    people.views = [{ state: "frozen", ySplit: 1, xSplit: 3 }];
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `muhasebe-fisi-${voucher.year}-${pad(voucher.month)}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Muhasebe Fişi: ayın bordrolarından maaş tahakkuk fişi. Hesap kodları
 * firmanın hesap planına göre buradan değiştirilir.
 */
export function MuhasebeScreen() {
  const [confirmDialog, ask] = useConfirm();
  const router = useRouter();
  const { year, month, setPeriod } = usePayrollPeriod();
  const [voucher, setVoucher] = useState<AccountingVoucher | null>(null);
  const [accounts, setAccounts] = useState<AccountingAccount[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [preview, list] = await Promise.all([buildAccountingVoucher(year, month, false), fetchAccountingAccounts()]);
      setVoucher(preview);
      setAccounts(list);
    } catch (err) {
      setVoucher(null);
      setAccounts(await fetchAccountingAccounts().catch(() => null));
      setError(errorText(err, "Fiş hazırlanamadı."));
    }
  }, [year, month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNotice(null);
    void load();
  }, [load]);

  async function create() {
    if (!voucher) return;
    if (
      voucher.exportedBefore > 0 &&
      !(await ask({
        title: `${MONTH_NAMES[month - 1]} ${year} bordrosu daha önce muhasebe fişine alındı`,
        body: "Yine de oluşturulsun mu? Muhasebeye iki kez girilmediğinden emin olun.",
        confirmLabel: "Yine de oluştur",
      }))
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await buildAccountingVoucher(year, month, true);
      await downloadVoucher(created);
      setVoucher({ ...created, exportedBefore: created.slipCount });
      setNotice("Fiş indirildi; bordrolar \"muhasebeleşti\" olarak işaretlendi (Personel Puantaj Listesi › M).");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveAccounts() {
    if (!accounts) return;
    setBusy(true);
    setError(null);
    try {
      setAccounts(await saveAccountingAccounts(accounts.map(({ key, code, name }) => ({ key, code, name }))));
      setEditing(false);
      setNotice("Hesap kodları kaydedildi.");
      setVoucher(await buildAccountingVoucher(year, month, false).catch(() => null));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const setAccount = (key: string, field: "code" | "name", value: string) =>
    setAccounts((list) => list?.map((item) => (item.key === key ? { ...item, [field]: value } : item)) ?? null);

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        title="Muhasebe Fişi"
        description="Ayın bordrolarından maaş tahakkuk fişini, o ay muhasebeleşen Kıdem-İhbar Fişlerinden de ayrı bir fiş hazırlar. Hesap kodlarını firmanızın hesap planına göre değiştirebilirsiniz."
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
        {voucher && (
          <span className="text-xs text-muted-foreground">
            {voucher.slipCount} bordro
            {voucher.severanceCount ? ` · ${voucher.severanceCount} kıdem-ihbar fişi` : ""}
            {voucher.status !== "CLOSED" && " · dönem kapatılmadı, bordro değişirse fişi yeniden alın"}
            {voucher.exportedBefore > 0 && <span className="text-amber-700 dark:text-amber-300"> · daha önce muhasebe fişine alındı</span>}
          </span>
        )}
      </section>

      {voucher?.vouchers.map((v) => (
        <section key={`${v.kind ?? "PAYROLL"}-${v.company ?? "-"}`} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">
              {v.company ?? "Firması girilmemiş personel"}
              {v.kind === "SEVERANCE" && <span className="ml-2 font-normal text-muted-foreground">· Kıdem-İhbar</span>}
            </h2>
            <span className="text-xs text-muted-foreground">
              Fiş tarihi {trDay(v.date)} · {v.description} · {v.personCount} kişi
            </span>
          </div>
          <div className="overflow-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">Hesap Kodu</th>
                  <th className="px-3 py-2 text-left font-medium">Hesap Adı</th>
                  <th className="px-3 py-2 text-left font-medium">Masraf Merkezi</th>
                  <th className="px-3 py-2 text-left font-medium">Açıklama</th>
                  <th className="px-3 py-2 text-right font-medium">Borç</th>
                  <th className="px-3 py-2 text-right font-medium">Alacak</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {v.lines.map((line) => (
                  <tr key={`${line.key}-${line.costCenter ?? ""}`} className="border-t border-border/60">
                    <td className="px-3 py-1.5 font-mono text-xs">{line.code}</td>
                    <td className="px-3 py-1.5">{line.name}</td>
                    <td className="px-3 py-1.5 text-xs">{line.costCenter ?? ""}</td>
                    <td className="px-3 py-1.5 text-xs text-muted-foreground">{line.description}</td>
                    <td className="px-3 py-1.5 text-right">{Number(line.debit) ? formatAmount(line.debit) : ""}</td>
                    <td className="px-3 py-1.5 text-right">{Number(line.credit) ? formatAmount(line.credit) : ""}</td>
                  </tr>
                ))}
                <tr className="border-t border-border font-semibold">
                  <td colSpan={4} className="px-3 py-1.5">
                    Toplam {v.totalDebit === v.totalCredit ? "· dengeli" : "· DENGESİZ"}
                  </td>
                  <td className="px-3 py-1.5 text-right">{formatAmount(v.totalDebit)}</td>
                  <td className="px-3 py-1.5 text-right">{formatAmount(v.totalCredit)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {v.costCenters && v.costCenters.length > 1 && (
            <div className="overflow-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th className="px-3 py-2 text-left font-medium">Masraf Merkezi</th>
                    <th className="px-3 py-2 text-right font-medium">Kişi</th>
                    <th className="px-3 py-2 text-right font-medium">Brüt</th>
                    <th className="px-3 py-2 text-right font-medium">SGK işveren</th>
                    <th className="px-3 py-2 text-right font-medium">İşsizlik işveren</th>
                    <th className="px-3 py-2 text-right font-medium">İşveren maliyeti</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {v.costCenters.map((c) => (
                    <tr key={c.costCenter} className="border-t border-border/60">
                      <td className="px-3 py-1.5">{c.costCenter}</td>
                      <td className="px-3 py-1.5 text-right">{c.personCount}</td>
                      <td className="px-3 py-1.5 text-right">{formatAmount(c.gross)}</td>
                      <td className="px-3 py-1.5 text-right">{formatAmount(c.employerSgk)}</td>
                      <td className="px-3 py-1.5 text-right">{formatAmount(c.employerUnemployment)}</td>
                      <td className="px-3 py-1.5 text-right font-medium">{formatAmount(c.employerCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}

      {accounts && (
        <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Hesap kodları</h2>
              <p className="text-xs text-muted-foreground">
                Varsayılanlar Tek Düzen Hesap Planı&apos;na göredir. Muhasebenizin kullandığı alt hesapları (ör. 335.01.001) girin.
              </p>
            </div>
            {!editing ? (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <BookOpen aria-hidden />
                Değiştir
              </Button>
            ) : (
              <div className="flex gap-2">
                <Button size="sm" disabled={busy} onClick={() => void saveAccounts()}>
                  <Save aria-hidden />
                  Kaydet
                </Button>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setEditing(false); void load(); }}>
                  Vazgeç
                </Button>
              </div>
            )}
          </div>
          <div className="overflow-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">Kalem</th>
                  <th className="px-3 py-2 text-left font-medium">Hesap Kodu</th>
                  <th className="px-3 py-2 text-left font-medium">Hesap Adı</th>
                  {editing && <th className="w-10 px-3 py-2" />}
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.key} className="border-t border-border/60">
                    <td className="px-3 py-1.5 text-xs">{a.label}</td>
                    <td className="px-3 py-1.5">
                      {editing ? (
                        <Input className="h-8 w-32 font-mono" value={a.code} maxLength={40} onChange={(e) => setAccount(a.key, "code", e.target.value)} />
                      ) : (
                        <span className="font-mono text-xs">{a.code}</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      {editing ? (
                        <Input className="h-8" value={a.name} maxLength={120} onChange={(e) => setAccount(a.key, "name", e.target.value)} />
                      ) : (
                        <span>
                          {a.name}
                          {a.isDefault && <span className="ml-1 text-xs text-muted-foreground">(varsayılan)</span>}
                        </span>
                      )}
                    </td>
                    {editing && (
                      <td className="px-3 py-1.5">
                        <button
                          type="button"
                          className="rounded p-1 hover:bg-muted"
                          aria-label="Varsayılana döndür"
                          title="Varsayılana döndür"
                          onClick={() => { setAccount(a.key, "code", a.defaultCode); setAccount(a.key, "name", a.defaultName); }}
                        >
                          <RotateCcw className="size-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <PayrollActionBar>
        <Button onClick={() => void create()} disabled={busy || !voucher || editing}>
          <FileSpreadsheet aria-hidden />
          {busy ? "Hazırlanıyor…" : "Fişi oluştur (Excel)"}
        </Button>
        <Button variant="ghost" onClick={() => router.push("/bordrolama")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>
      {confirmDialog}
    </div>
  );
}
