"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, FileText, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createGarnishmentPaymentList,
  fetchGarnishmentNotices,
  fetchGarnishmentPayments,
  formatAmount,
  MONTH_NAMES,
  type GarnishmentPaymentResult,
  type GarnishmentPaymentScreen,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { errorText, Notice, PayrollActionBar, PayrollHeader, selectClass, usePayrollPeriod } from "./payroll-shared";
import { useConfirm } from "../../use-confirm";

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const trDay = (iso: string) => iso.slice(0, 10).split("-").reverse().join(".");
const groupIban = (iban: string) => iban.replace(/(.{4})/g, "$1 ").trim();
const TYPE = { ICRA: "İcra", NAFAKA: "Nafaka" } as const;

function save(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Bankaya gidecek icra/nafaka ödeme listesi: alıcı, IBAN, tutar, açıklamada dosya no */
async function downloadList(result: GarnishmentPaymentResult) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  const sheet = workbook.addWorksheet("İcra Nafaka Ödeme");
  sheet.columns = [{ width: 6 }, { width: 9 }, { width: 18 }, { width: 30 }, { width: 24 }, { width: 34 }, { width: 14 }, { width: 38 }];

  sheet.getCell("A1").value = "İCRA / NAFAKA ÖDEME LİSTESİ";
  sheet.getCell("A1").font = { bold: true, size: 13 };
  const info = [
    `Ödeyen firma: ${result.payer.companyName ?? "—"}`,
    `Banka / hesap IBAN: ${result.payer.bankName ?? "—"} / ${result.payer.bankIban ? groupIban(result.payer.bankIban) : "—"}`,
    `Ödeme tarihi: ${trDay(result.paymentDate)}`,
  ];
  info.forEach((text, i) => {
    sheet.getRow(i + 2).getCell(1).value = text;
    sheet.mergeCells(i + 2, 1, i + 2, 8);
  });

  const headRow = 6;
  ["Sıra", "Türü", "Dosya No", "Alıcı (icra müdürlüğü / alacaklı)", "Borçlu personel", "Alıcı IBAN", "Tutar (TL)", "Açıklama"].forEach((label, i) => {
    const cell = sheet.getRow(headRow).getCell(i + 1);
    cell.value = label;
    cell.font = { bold: true };
    cell.alignment = { wrapText: true, vertical: "middle" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE9E9E9" } };
  });
  result.rows.forEach((row, index) => {
    sheet.getRow(headRow + 1 + index).values = [
      index + 1,
      TYPE[row.type],
      row.fileNo,
      row.receiver,
      row.debtor,
      row.iban ?? "",
      Number(row.amount),
      row.description,
    ];
  });
  const first = headRow + 1;
  const last = headRow + result.rows.length;
  const total = sheet.getRow(last + 1);
  total.getCell(4).value = `TOPLAM (${result.count} ödeme)`;
  total.getCell(7).value = { formula: `SUM(G${first}:G${last})`, result: Number(result.total) };
  total.font = { bold: true };

  const thin = { style: "thin" as const, color: { argb: "FF888888" } };
  for (let r = headRow; r <= last + 1; r += 1) {
    for (let c = 1; c <= 8; c += 1) sheet.getRow(r).getCell(c).border = { top: thin, left: thin, bottom: thin, right: thin };
  }
  sheet.getColumn(3).numFmt = "@";
  sheet.getColumn(6).numFmt = "@";
  sheet.getColumn(7).numFmt = "#,##0.00";

  const sign = sheet.getRow(last + 4);
  sign.getCell(2).value = "Hazırlayan";
  sign.getCell(6).value = "Onaylayan (yetkili imza)";
  sign.font = { bold: true };

  sheet.views = [{ state: "frozen", ySplit: headRow }];
  sheet.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  const buffer = await workbook.xlsx.writeBuffer();
  save(result.fileName, new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
}

/** Halkbank ödeme türü kodu: icra / nafaka ödemesi 99 Diğer Ödemeler (firmanın Halkbank dosyasındaki gibi) */
const HALKBANK_PAYMENT_CODE = 99;
const upper = (text: string) => text.toLocaleUpperCase("tr-TR");

/**
 * Halkbank toplu ödeme dosyası (Excel): firmanın icra ödemesinde kullandığı Halkbank
 * BTO düzeni. Sol üstte firma müşteri no, borçlu şube, borçlu hesap no / IBAN, dosya
 * açıklaması; sağda ödeme yapılacak toplam tutar ve kişi; ödeme türü kodları.
 * Satırlarda ödeme tarihi (YYYYAAGG), alıcı (icra müdürlüğü / nafaka alacaklısı) IBAN
 * ve adı, tutar, ödeme türü kodu, açıklama (alıcı, borçlu personel, dosya no).
 * IBAN'la ödendiği için alıcı banka / şube kodu boş. Firma bilgileri İşyeri bilgileri'nden.
 */
async function downloadHalkbank(result: GarnishmentPaymentResult, year: number, month: number) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  const sheet = workbook.addWorksheet("Toplu Ödeme");
  sheet.columns = [{ width: 24 }, { width: 22 }, { width: 18 }, { width: 32 }, { width: 34 }, { width: 16 }, { width: 18 }, { width: 60 }];
  const blue = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF1F6FB5" } };
  const white = { bold: true, color: { argb: "FFFFFFFF" } };
  const thin = { style: "thin" as const, color: { argb: "FF7F7F7F" } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  const first = 10;
  const last = first + result.rows.length - 1;
  const date = result.paymentDate.replace(/-/g, "");

  const header: Array<[string, string]> = [
    ["Firma Müşteri No*", result.payer.bankCorporateCode ?? ""],
    ["Borçlu Hesap Şube Kodu**", result.payer.bankBranchCode ?? ""],
    ["Borçlu Hesap No / IBAN*", result.payer.bankAccountNo ?? result.payer.bankIban ?? ""],
    ["Dosya Açıklaması*", upper(`${year} ${MONTH_NAMES[month - 1]} AYI PERSONEL İCRA ÖDEMESİ`)],
    ["E-Dekont E-Posta Adresi", ""],
  ];
  header.forEach(([label, value], i) => {
    const row = sheet.getRow(1 + i);
    row.getCell(1).value = label;
    row.getCell(1).font = white;
    row.getCell(1).fill = blue;
    row.getCell(2).numFmt = "@";
    row.getCell(2).value = value;
    sheet.mergeCells(1 + i, 2, 1 + i, 3);
    for (const c of [1, 2, 3]) row.getCell(c).border = box;
  });
  sheet.getCell("A6").value = "*: Zorunlu Saha";
  sheet.getCell("A7").value = "**: Hesap No ile yapılan işlemlerde zorunludur.";
  for (const ref of ["A6", "A7"]) sheet.getCell(ref).font = { bold: true, color: { argb: "FFC00000" } };

  sheet.mergeCells("D1:E1");
  sheet.getCell("D1").value = "Ödeme Yapılacak";
  sheet.getCell("D2").value = "Toplam Tutar";
  sheet.getCell("E2").value = { formula: `SUM(F${first}:F${last})`, result: Number(result.total) };
  sheet.getCell("E2").numFmt = "#,##0.00";
  sheet.getCell("D3").value = "Toplam Kişi";
  sheet.getCell("E3").value = { formula: `COUNT(F${first}:F${last})`, result: result.count };
  for (const ref of ["D1", "D2", "D3", "E2", "E3"]) {
    const cell = sheet.getCell(ref);
    cell.fill = blue;
    cell.font = white;
    cell.border = box;
    cell.alignment = { horizontal: ref.startsWith("E") ? "right" : "center" };
  }

  const codes = [
    "1 Konut Kirası (Havale - EFT)", "2 İşyeri Kirası (Havale - EFT)", "3 Diğer Kira (Havale - EFT)", "4 Aidat (Havale - EFT)",
    "5 Eğitim (Havale - EFT)", "8 E-Ticaret (Havale - EFT)", "9 Ticari Ödeme (EFT)", "10 Bireysel Ödeme (EFT)",
    "11 Yatırım (EFT)", "12 Finansal (EFT)", "99 Diğer Ödemeler (Havale - EFT)",
  ];
  sheet.getCell("H1").value = "Ödeme Tür Kodları";
  sheet.getCell("H1").font = white;
  sheet.getCell("H1").fill = blue;
  codes.forEach((text, i) => {
    const cell = sheet.getCell(`H${2 + Math.floor(i / 2)}`);
    cell.value = cell.value ? `${cell.value}   ·   ${text}` : text;
    cell.font = { size: 9 };
  });

  const head = sheet.getRow(9);
  ["Ödeme Tarihi*", "Alıcı Banka Kodu**", "Alıcı Şube Kodu**", "Alıcı Hesap No / IBAN*", "Alıcı Ad-Soyad/Ünvanı*", "Tutar*", "Ödeme Türü Kodu*", "Açıklama"].forEach(
    (label, i) => {
      const cell = head.getCell(i + 1);
      cell.value = label;
      cell.font = white;
      cell.fill = blue;
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    },
  );
  head.height = 30;
  for (const c of [1, 2, 3, 4]) sheet.getColumn(c).numFmt = "@";
  result.rows.forEach((row, index) => {
    const line = sheet.getRow(first + index);
    line.values = [
      date,
      null,
      null,
      row.iban ?? "",
      upper(row.receiver),
      Number(row.amount),
      HALKBANK_PAYMENT_CODE,
      upper(`${row.receiver}  ${row.debtor} DOSYA NO :${row.fileNo}`),
    ];
    line.getCell(6).numFmt = "#,##0.00";
    line.getCell(7).numFmt = "0";
  });
  sheet.getCell("D2").numFmt = "General";
  sheet.getCell("D3").numFmt = "General";

  const buffer = await workbook.xlsx.writeBuffer();
  save(
    result.fileName.replace(/\.xlsx$/i, "") + "-halkbank.xlsx",
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
}

/**
 * İcra / Nafaka Ödeme Listesi: ayın bordrosunda maaştan kesilen icra ve
 * nafaka tutarlarını dosyaların hesabına göndermek için bankaya verilecek liste.
 */
export function IcraOdemeScreen() {
  const [confirmDialog, ask] = useConfirm();
  const router = useRouter();
  const { year, month, setPeriod } = usePayrollPeriod();
  const [screen, setScreen] = useState<GarnishmentPaymentScreen | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [paymentDate, setPaymentDate] = useState("");
  const [result, setResult] = useState<GarnishmentPaymentResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchGarnishmentPayments(year, month);
      setScreen(data);
      // Daha önce listeye alınmamış ve IBAN'ı olanlar seçili gelir
      setSelected(new Set(data.rows.filter((row) => !row.listedAt && row.iban).map((row) => row.id)));
      setPaymentDate((current) => current || data.paymentDate || today());
      setError(null);
    } catch (err) {
      setError(errorText(err, "Bilgiler alınamadı."));
    }
  }, [year, month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResult(null);
    setPaymentDate("");
    void load();
  }, [load]);

  const rows = useMemo(() => screen?.rows ?? [], [screen]);
  const chosen = rows.filter((row) => selected.has(row.id));
  const chosenTotal = chosen.reduce((sum, row) => sum + Number(row.amount), 0);
  const listedAgain = chosen.filter((row) => row.listedAt).length;
  const noIban = rows.filter((row) => !row.iban);

  function toggle(id: number) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** İcra müdürlüğüne aylık kesinti bildirim yazısı (seçilen dosyalar, PDF) */
  async function notices() {
    if (chosen.length === 0) return setError("Bildirim yazısı için kesinti seçin.");
    setBusy(true);
    setError(null);
    try {
      const data = await fetchGarnishmentNotices({ year, month, ids: chosen.map((row) => row.id) });
      const { downloadGarnishmentNoticesPdf } = await import("./icra-bildirim-pdf");
      await downloadGarnishmentNoticesPdf(data);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    if (chosen.length === 0) return setError("Listeye alınacak kesinti seçin.");
    if (!paymentDate) return setError("Ödeme tarihini seçin.");
    if (
      listedAgain > 0 &&
      !(await ask({
        title: `${listedAgain} ödeme daha önce bir listeye alındı`,
        body: "Yine de eklensin mi? Bankaya iki kez göndermediğinizden emin olun.",
        confirmLabel: "Yine de ekle",
      }))
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await createGarnishmentPaymentList({ year, month, ids: chosen.map((row) => row.id), paymentDate });
      setResult(created);
      await downloadHalkbank(created, year, month);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        title="İcra / Nafaka Ödeme Listesi"
        description="Ayın bordrosunda maaştan kesilen icra ve nafaka tutarlarını dosyaların hesabına göndermek için bankaya verilecek listeyi (Excel) oluşturur."
      />

      {error && <Notice tone="error">{error}</Notice>}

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
        <label className="flex items-center gap-2">
          Ödeme tarihi
          <Input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="h-8 w-44" />
        </label>
        {screen?.payer && (
          <span className="text-xs text-muted-foreground">
            Ödeyen: {screen.payer.companyName ?? "firma girilmedi"} · {screen.payer.bankName ?? "banka girilmedi"}
            {screen.payer.bankIban ? ` · ${groupIban(screen.payer.bankIban)}` : " · IBAN girilmedi"}
          </span>
        )}
      </section>

      {screen?.payer && (!screen.payer.bankCorporateCode || !screen.payer.bankBranchCode || !screen.payer.bankAccountNo) && (
        <Notice tone="info">
          Halkbank dosyası için firmanın firma müşteri no, şube kodu ve hesap numarası eksik. Bordrolama → Banka Maaş Ödeme Listesi →
          &quot;İşyeri bilgileri&quot; → Maaş ödeme hesabı bölümünden girin; boş kalırsa dosyada bu alanlar boş çıkar.
        </Notice>
      )}

      {noIban.length > 0 && (
        <Notice tone="info">
          <div className="font-medium">IBAN&apos;ı olmayan dosyalar listeye giremez ({noIban.length}):</div>
          <ul className="mt-1 list-disc pl-5">
            {noIban.map((row) => (
              <li key={row.id}>
                {row.fileNo} · {row.debtor} · {formatAmount(row.amount)} TL — {row.ibanProblem}
                {row.bankName || row.accountNo ? ` (kartta: ${[row.bankName, row.accountNo].filter(Boolean).join(" / ")})` : ""}
              </li>
            ))}
          </ul>
          <div className="mt-1">IBAN&apos;ı Personel İcra/Nafaka Takibi&apos;nde dosya kartından girin ya da bu ödemeleri ayrıca yapın.</div>
        </Notice>
      )}

      <section className="overflow-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="w-8 px-3 py-2" />
              <th className="px-3 py-2 text-left font-medium">Türü</th>
              <th className="px-3 py-2 text-left font-medium">Dosya No</th>
              <th className="px-3 py-2 text-left font-medium">Alıcı</th>
              <th className="px-3 py-2 text-left font-medium">Borçlu</th>
              <th className="px-3 py-2 text-left font-medium">Alıcı IBAN</th>
              <th className="px-3 py-2 text-right font-medium">Tutar</th>
              <th className="px-3 py-2 text-left font-medium">Durum</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {screen && rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">
                  {MONTH_NAMES[month - 1]} {year} bordrosunda icra/nafaka kesintisi yok. Bordro hesaplandıktan sonra burada görünür.
                </td>
              </tr>
            )}
            {rows.map((row) => (
              <tr key={row.id} className={cn("border-t border-border/60", !row.iban && "text-muted-foreground")}>
                <td className="px-3 py-1.5">
                  <input
                    type="checkbox"
                    aria-label={`${row.fileNo} seç`}
                    checked={selected.has(row.id)}
                    disabled={!row.iban || busy}
                    onChange={() => toggle(row.id)}
                  />
                </td>
                <td className="px-3 py-1.5">{TYPE[row.type]}</td>
                <td className="px-3 py-1.5">{row.fileNo}</td>
                <td className="px-3 py-1.5">{row.receiver || "—"}</td>
                <td className="px-3 py-1.5">{row.debtor}</td>
                <td className="px-3 py-1.5 font-mono text-xs">{row.iban ? groupIban(row.iban) : row.ibanProblem}</td>
                <td className="px-3 py-1.5 text-right">{formatAmount(row.amount)}</td>
                <td className="px-3 py-1.5 text-xs">
                  {row.listedAt ? (
                    <span className="text-amber-700 dark:text-amber-300">
                      Listeye alındı {new Date(row.listedAt).toLocaleDateString("tr-TR")}
                      {row.listedBy ? ` · ${row.listedBy}` : ""}
                    </span>
                  ) : (
                    "Bekliyor"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {rows.length > 0 && (
        <p className="text-sm">
          Seçili: <span className="font-semibold">{chosen.length} ödeme</span>, toplam{" "}
          <span className="font-semibold">{formatAmount(chosenTotal.toFixed(2))} TL</span>
          {listedAgain > 0 && <span className="text-xs text-amber-700 dark:text-amber-300"> · {listedAgain} tanesi daha önce listeye alındı</span>}
        </p>
      )}

      {result && (
        <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4 text-sm">
          <span className="font-semibold">
            {result.fileName} · {result.count} ödeme · {formatAmount(result.total)} TL
          </span>
          <Button variant="outline" onClick={() => void downloadHalkbank(result, year, month)}>
            <Download aria-hidden />
            Halkbank dosyası
          </Button>
          <Button variant="ghost" onClick={() => void downloadList(result)}>
            <Download aria-hidden />
            Kontrol listesi
          </Button>
        </section>
      )}

      <PayrollActionBar>
        <Button onClick={() => void create()} disabled={busy || chosen.length === 0}>
          <FileSpreadsheet aria-hidden />
          {busy ? "Oluşturuluyor…" : "Halkbank ödeme dosyasını oluştur (Excel)"}
        </Button>
        <Button
          variant="outline"
          onClick={() => void notices()}
          disabled={busy || chosen.length === 0}
          title="Seçilen dosyalar için icra müdürlüğüne aylık kesinti bildirim yazısı. TC kimlik no içerir."
        >
          <FileText aria-hidden />
          Kesinti bildirim yazısı (PDF)
        </Button>
        <Button variant="ghost" onClick={() => router.push("/bordrolama/icra-nafaka")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>
      {confirmDialog}
    </div>
  );
}
