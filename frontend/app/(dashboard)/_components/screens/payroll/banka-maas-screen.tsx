"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Factory, FileSpreadsheet, RotateCcw, Undo2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createBankExport,
  fetchBankPayments,
  fetchBankScreen,
  fetchDemoSalaryDifferences,
  setBankPaymentStatus,
  formatAmount,
  MONTH_NAMES,
  type BankExportResult,
  type BankPaymentRow,
  type BankScreen,
  type DemoSalaryDifferences,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { errorText, Notice, PayrollActionBar, PayrollHeader, selectClass, usePayrollPeriod } from "./payroll-shared";
import { WorkplacePanel } from "./workplace-panel";

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

const trDay = (iso: string) => iso.split("-").reverse().join(".");

/** "TR330006100519786457841326" → "TR33 0006 •••• … 1326" (ekranda; dosyada tam hali) */
const maskIban = (iban: string) => `${iban.slice(0, 4)} ${iban.slice(4, 8)} •••• •••• •••• ${iban.slice(-4)}`;

/** "TR330006100519786457841326" → "TR33 0006 1005 1978 6457 8413 26" */
const groupIban = (iban: string) => iban.replace(/(.{4})/g, "$1 ").trim();

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-2 text-sm">
      <span className="text-right text-[13px] text-slate-700 dark:text-slate-300">{label}</span>
      <span className="flex min-w-0 items-center gap-2">{children}</span>
    </label>
  );
}

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Bankaya gidecek tek liste: başlıkta ödeyen hesap, kişi başına IBAN ve tutar, altta toplam */
async function downloadResult(result: BankExportResult) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  const sheet = workbook.addWorksheet("Ödeme Listesi");
  sheet.columns = [{ width: 6 }, { width: 11 }, { width: 30 }, { width: 34 }, { width: 16 }, { width: 24 }];

  const info: Array<[string, string]> = [
    ["Ödeyen firma", result.payer.companyName ?? "—"],
    ["Banka / hesap IBAN", `${result.payer.bankName ?? "—"} / ${result.payer.bankIban ? groupIban(result.payer.bankIban) : "—"}`],
    ["Ödeme tarihi", trDay(result.paymentDate)],
    ["Açıklama", result.description],
  ];
  sheet.getCell("A1").value = "BANKA MAAŞ ÖDEME LİSTESİ";
  sheet.getCell("A1").font = { bold: true, size: 13 };
  info.forEach(([label, value], i) => {
    const row = sheet.getRow(i + 2);
    row.getCell(1).value = `${label}: ${value}`;
    sheet.mergeCells(i + 2, 1, i + 2, 6);
  });

  const headRow = 7;
  const head = sheet.getRow(headRow);
  ["Sıra", "Sicil No", "Adı Soyadı", "IBAN", "Tutar (TL)", "Açıklama"].forEach((label, i) => {
    const cell = head.getCell(i + 1);
    cell.value = label;
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE9E9E9" } };
  });
  result.rows.forEach((row, index) => {
    const line = sheet.getRow(headRow + 1 + index);
    line.values = [index + 1, row.sicilNo, row.name, row.iban, Number(row.amount), result.description];
  });
  const first = headRow + 1;
  const last = headRow + result.rows.length;
  const total = sheet.getRow(last + 1);
  total.getCell(3).value = `TOPLAM (${result.count} kişi)`;
  total.getCell(5).value = { formula: `SUM(E${first}:E${last})`, result: Number(result.total) };
  total.font = { bold: true };

  const thin = { style: "thin" as const, color: { argb: "FF888888" } };
  for (let r = headRow; r <= last + 1; r += 1) {
    for (let c = 1; c <= 6; c += 1) sheet.getRow(r).getCell(c).border = { top: thin, left: thin, bottom: thin, right: thin };
  }
  sheet.getColumn(2).numFmt = "@";
  sheet.getColumn(4).numFmt = "@";
  sheet.getColumn(5).numFmt = "#,##0.00";

  const sign = sheet.getRow(last + 4);
  sign.getCell(2).value = "Hazırlayan";
  sign.getCell(5).value = "Onaylayan (yetkili imza)";
  sign.font = { bold: true };

  sheet.views = [{ state: "frozen", ySplit: headRow }];
  sheet.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${headRow}:${headRow}` };

  const buffer = await workbook.xlsx.writeBuffer();
  download(result.fileName, new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
}

/** IBAN'daki 5 haneli banka kodu, baştaki sıfırlar atılmış (Garanti: 00062 → 62) */
const bankCodeOf = (iban: string) => String(Number(iban.slice(4, 9)));

/**
 * Garanti BBVA maaş ödeme dosyası (Excel): firmanın verdiği örnek düzen. Başlıkta
 * kurum / şube / hesap (İşyeri bilgileri), toplam adet ve tutar, döviz, GGAAYYYY
 * ödeme tarihi, ödeme tipi M; satırlarda isim, banka kodu, IBAN, tutar, izahatlar.
 * Kişinin şube / hesap alanı boş: ödeme IBAN'a yapılır. TCKN yazılmaz (opsiyonel).
 */
async function downloadGaranti(result: BankExportResult) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  const sheet = workbook.addWorksheet("Maaş Ödeme");
  sheet.columns = [{ width: 28 }, { width: 18 }, { width: 13 }, { width: 14 }, { width: 15 }, { width: 35 }, { width: 16 }, { width: 23 }, { width: 23 }];
  const debit = "MAAŞ ÖDEMESİ";
  const [y, mo, d] = result.paymentDate.split("-");
  const first = 16;
  const last = first + result.rows.length - 1;

  sheet.getCell("A2").value = "Garanti BBVA Maaş Ödeme Dosyası";
  sheet.getCell("A2").font = { bold: true };
  sheet.getCell("A3").value = result.payer.companyName ?? "";
  const header: Array<[string, string | number | { formula: string; result: number }, string, string?]> = [
    ["Kurum Kodu", result.payer.bankCorporateCode ?? "", "Bankanın firmaya verdiği kurum kodu", "@"],
    ["Şube Kodu", result.payer.bankBranchCode ?? "", "Firmanın ödeme yapacağı şube", "@"],
    ["Hesap", result.payer.bankAccountNo ?? "", "Firmanın ödeme hesabı", "@"],
    ["Toplam Adet", { formula: `COUNT(G${first}:G${last})`, result: result.count }, "Ödeme sayısı", "0"],
    ["Toplam Tutar", { formula: `SUM(G${first}:G${last})`, result: Number(result.total) }, "Ödenecek tutarların toplamı (TL)", "#,##0.00"],
    ["Döviz Kodu", "TL", "Türk lirası"],
    ["Ödeme Tarihi", `${d}${mo}${y}`, "GGAAYYYY", "@"],
    ["Ödeme Tipi", "M", "Maaş"],
    ["Borç İzahat", debit, "Gönderen hesap açıklaması"],
  ];
  header.forEach(([label, value, note, format], i) => {
    const row = sheet.getRow(5 + i);
    row.getCell(1).value = label;
    row.getCell(1).font = { bold: true };
    const cell = row.getCell(2);
    if (format) cell.numFmt = format;
    cell.value = value;
    row.getCell(4).value = note;
  });

  const head = sheet.getRow(15);
  ["İsim", "TCKN (Opsiyonel)", "Banka Kodu", "Şube Kodu", "Hesap", "IBAN (Boşluksuz 26 Karakter)", "Tutar", "Borç İzahat", "Alacak İzahat"].forEach((label, i) => {
    const cell = head.getCell(i + 1);
    cell.value = label;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF233B50" } };
  });
  for (const c of [2, 3, 4, 5, 6]) sheet.getColumn(c).numFmt = "@";
  result.rows.forEach((row, index) => {
    const line = sheet.getRow(first + index);
    line.values = [
      row.name.toLocaleUpperCase("tr-TR"),
      null,
      bankCodeOf(row.iban),
      null,
      null,
      row.iban,
      Number(row.amount),
      debit,
      result.description.toLocaleUpperCase("tr-TR"),
    ];
    line.getCell(7).numFmt = "#,##0.00";
  });
  // Başlıktaki biçimler sütun biçiminden sonra yeniden (Toplam Adet / Tutar)
  sheet.getCell("B8").numFmt = "0";
  sheet.getCell("B9").numFmt = "#,##0.00";

  const buffer = await workbook.xlsx.writeBuffer();
  download(
    result.fileName.replace(/\.xlsx$/i, "") + "-garanti.xlsx",
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
}

/** Banka dosyası: şimdilik Garanti BBVA; diğer bankalar eklendikçe bu listeye girer */
type BankFileFormat = "GARANTI" | "GENERAL";
const BANK_FORMATS: { value: BankFileFormat; label: string }[] = [{ value: "GARANTI", label: "Garanti BBVA" }];
const FORMAT_KEY = "kokpit.payroll.bankFormat";
const downloadAs = (format: BankFileFormat, result: BankExportResult) =>
  format === "GARANTI" ? downloadGaranti(result) : downloadResult(result);

/** Demo maaş farkı (bilgi): ödeme kararı alınırsa fark sonraki ayın bordrosuna ek ödeme olarak girilir */
async function downloadDemoDiff(data: DemoSalaryDifferences) {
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
      Number(row.demoSalary),
      Number(row.bordroNet),
      Number(row.demoNet),
      Number(row.difference),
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
  download(
    `demo-maas-farki-${data.year}-${String(data.month).padStart(2, "0")}.xlsx`,
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
}

const RETURN_REASONS = ["IBAN hatalı", "Hesap kapalı", "Ad soyad uyuşmuyor", "Hesap bloke", "Diğer"];

function StatusBadge({ row }: { row: BankPaymentRow }) {
  if (row.status === "NOT_LISTED") return <span>Listeye alınmadı</span>;
  if (row.status === "SENT") return <span className="text-sky-700 dark:text-sky-300">Gönderildi</span>;
  if (row.status === "PAID") return <span className="text-emerald-700 dark:text-emerald-300">Ödendi</span>;
  return (
    <span className="font-medium text-amber-700 dark:text-amber-300" title={row.statusBy ? `${row.statusBy} · ${row.statusAt ? new Date(row.statusAt).toLocaleString("tr-TR") : ""}` : undefined}>
      Döndü{row.note ? ` · ${row.note}` : ""}
    </span>
  );
}

/** Banka Maaş Ödeme Listesi: ayın bordrolarından bankaya gönderilecek tek liste */
export function BankaMaasScreen() {
  const router = useRouter();
  const { year, month, setPeriod } = usePayrollPeriod();
  const [screen, setScreen] = useState<BankScreen | null>(null);
  const [companyKey, setCompanyKey] = useState("all");
  const [paymentDate, setPaymentDate] = useState("");
  const [description, setDescription] = useState("");
  const [result, setResult] = useState<BankExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [workplaceOpen, setWorkplaceOpen] = useState(false);
  // Banka dosyası biçimi: bu tarayıcıda hatırlanır
  const [format, setFormat] = useState<BankFileFormat>(() => {
    try {
      const saved = typeof window !== "undefined" ? window.localStorage.getItem(FORMAT_KEY) : null;
      return BANK_FORMATS.some((item) => item.value === saved) ? (saved as BankFileFormat) : "GARANTI";
    } catch {
      return "GARANTI";
    }
  });
  const chooseFormat = (value: BankFileFormat) => {
    setFormat(value);
    try {
      window.localStorage.setItem(FORMAT_KEY, value);
    } catch {
      // tarayıcı saklamaya izin vermiyorsa yalnız bu oturumda
    }
  };
  const [onlyReturned, setOnlyReturned] = useState(false);
  const [payments, setPayments] = useState<BankPaymentRow[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [reason, setReason] = useState(RETURN_REASONS[0]);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [data, rows] = await Promise.all([fetchBankScreen(year, month), fetchBankPayments(year, month)]);
      setScreen(data);
      setPayments(rows);
      setPicked(new Set());
      setPaymentDate((current) => current || data.paymentDate || today());
      setDescription((current) => current || data.defaultDescription);
      setCompanyKey((current) => (data.companies.some((item) => item.key === current) ? current : (data.companies[0]?.key ?? "all")));
      setError(null);
    } catch (err) {
      setError(errorText(err, "Bilgiler alınamadı."));
    }
  }, [year, month]);

  useEffect(() => {
    // Ay değişince tarih ve açıklama o ayınkinden başlasın
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResult(null);
    setPaymentDate("");
    setDescription("");
    void load();
  }, [load]);

  const company = useMemo(() => screen?.companies.find((item) => item.key === companyKey) ?? null, [screen, companyKey]);
  const returned = payments.filter((row) => row.status === "RETURNED");
  const listedCount = onlyReturned ? (company?.returnedCount ?? 0) : (company?.slipCount ?? 0);

  async function mark(status: "SENT" | "PAID" | "RETURNED") {
    const ids = [...picked];
    if (ids.length === 0) return setError("Önce listeden kişi seçin.");
    setBusy(true);
    setError(null);
    try {
      setPayments(await setBankPaymentStatus({ year, month, slipIds: ids, status, note: status === "RETURNED" ? reason : null }));
      setPicked(new Set());
      setNotice(
        status === "RETURNED"
          ? `${ids.length} ödeme "döndü" olarak işaretlendi. IBAN'ı düzeltip "Sadece bankadan dönenler" ile yeni liste oluşturun.`
          : status === "PAID"
            ? `${ids.length} ödeme "ödendi" olarak işaretlendi.`
            : `${ids.length} ödeme "gönderildi" durumuna alındı.`,
      );
      setScreen(await fetchBankScreen(year, month));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  const payerMissing = company ? !company.payer.bankIban || !company.payer.companyName : false;

  async function demoDiff() {
    setBusy(true);
    setError(null);
    try {
      const data = await fetchDemoSalaryDifferences(year, month);
      if (data.rows.length === 0) setError("Bu ayın bordrosunda demo maaşı girilmiş kimse yok (Ücret Kartları → Demo maaş).");
      else await downloadDemoDiff(data);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    if (!company) return;
    if (!paymentDate) return setError("Ödeme tarihini seçin.");
    if (!description.trim()) return setError("Açıklama girin (ör. ARALIK 2026 MAAS).");
    if (
      !onlyReturned &&
      company.exportedCount > 0 &&
      !window.confirm(
        `${MONTH_NAMES[month - 1]} ${year} için ${company.exportedCount} kişi daha önce bir listeye alındı. Yeni liste oluşturulsun mu? Bankaya iki kez göndermediğinizden emin olun.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const key = company.key === "all" || company.key === "none" ? company.key : Number(company.key);
      const created = await createBankExport({ year, month, company: key, paymentDate, description: description.trim(), onlyReturned });
      setOnlyReturned(false);
      setResult(created);
      await downloadAs(format, created);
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
        title="Banka Maaş Ödeme Listesi"
        description="Ayın bordrolarından bankaya gönderilecek ödeme listesini (Excel) oluşturur: ad soyad, IBAN, tutar, açıklama."
      />

      {error && <Notice tone="error">{error}</Notice>}

      <section className="max-w-3xl rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-semibold">Ödeme Bilgileri</h2>
        <fieldset disabled={busy} className="grid gap-2">
          <Row label="Dönem">
            <select className={selectClass} value={month} onChange={(e) => setPeriod(year, Number(e.target.value))}>
              {MONTH_NAMES.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
            </select>
            <select className={cn(selectClass, "w-24")} value={year} onChange={(e) => setPeriod(Number(e.target.value), month)} aria-label="Yıl">
              {[year - 1, year, year + 1].map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </Row>
          <Row label="Firma">
            <select className={selectClass} value={companyKey} onChange={(e) => setCompanyKey(e.target.value)}>
              {screen?.companies.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label} · {item.slipCount} kişi
                </option>
              ))}
            </select>
          </Row>
          <Row label="Ödeme tarihi">
            <Input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="h-8 w-44" />
            <span className="text-xs text-muted-foreground">Bordro ve pusulada da bu tarih yazar.</span>
          </Row>
          <Row label="Açıklama">
            <Input value={description} maxLength={50} onChange={(e) => setDescription(e.target.value)} className="h-8" />
          </Row>
          {(company?.returnedCount ?? 0) > 0 && (
            <Row label="Liste">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={onlyReturned} onChange={(e) => setOnlyReturned(e.target.checked)} />
                Sadece bankadan dönenler ({company?.returnedCount} kişi, {formatAmount(company?.returnedTotal ?? "0")} TL)
              </label>
            </Row>
          )}
        </fieldset>

        {company && (
          <div className="mt-3 grid gap-1 rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">Ödeyen hesap</span>
              <Button variant="ghost" size="sm" onClick={() => setWorkplaceOpen(true)}>
                <Factory aria-hidden />
                İşyeri bilgileri
              </Button>
            </div>
            <div>{company.payer.companyName ?? "Firma unvanı girilmedi"}</div>
            <div className="font-mono text-xs">
              {company.payer.bankName ?? "Banka girilmedi"} · {company.payer.bankIban ? groupIban(company.payer.bankIban) : "IBAN girilmedi"}
            </div>
          </div>
        )}
        {payerMissing && (
          <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
            Firmanın banka hesabı girilmemiş. Liste yine oluşur ama başlıkta ödeyen hesap boş kalır; İşyeri bilgileri&apos;nden ekleyin.
          </p>
        )}

        {company && (
          <p className="mt-3 text-sm">
            <span className="font-semibold">{listedCount} kişi</span>, ödenecek toplam{" "}
            <span className="font-semibold tabular-nums">{formatAmount(onlyReturned ? company.returnedTotal : company.total)} TL</span>
            {!onlyReturned && company.exportedCount > 0 && (
              <span className="text-xs text-amber-700 dark:text-amber-300"> · {company.exportedCount} kişi daha önce listeye alındı.</span>
            )}
          </p>
        )}
        {screen && screen.companies[0]?.slipCount === 0 && (
          <p className="mt-2 text-xs text-muted-foreground">Bu ay bordro yok. Önce Personel Puantaj Listesi&apos;nden fişleri oluşturup hesaplayın.</p>
        )}
      </section>

      <section className="flex max-w-3xl flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4 text-sm">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">Demo maaş farkı (bilgi)</div>
          <p className="text-xs text-muted-foreground">
            Bankaya her zaman bordrodaki net gider. Bu liste demo maaşı girilenler için demo maaşla hesaplanacak net ile bordro neti
            arasındaki farkı gösterir; ödeme yapmaz. Fark ödenmeye karar verilirse bir sonraki ayın bordrosuna Ek Ödeme fişiyle (Net)
            girilir, vergisi orada kesilir.
          </p>
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void demoDiff()}>
          <FileSpreadsheet aria-hidden />
          Demo Maaş Farkı (Excel)
        </Button>
      </section>

      {result && (
        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold">
              {result.fileName} · {result.count} kişi · {formatAmount(result.total)} TL
            </h2>
            <Button variant="outline" onClick={() => void downloadAs(format, result)}>
              <Download aria-hidden />
              Tekrar indir ({BANK_FORMATS.find((item) => item.value === format)?.label})
            </Button>
          </div>
          {result.excluded.length > 0 && (
            <Notice tone="info">
              <div className="font-medium">Listeye girmeyenler ({result.excluded.length}):</div>
              <ul className="mt-1 list-disc pl-5">
                {result.excluded.map((item) => <li key={item.name}>{item.name}: {item.reason}</li>)}
              </ul>
              <div className="mt-1">IBAN, Kişi Kartı&apos;ndan girilir. Bu kişilerin ödemesi ayrıca yapılmalı.</div>
            </Notice>
          )}
          <div className="overflow-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">Sıra</th>
                  <th className="px-3 py-2 text-left font-medium">Adı Soyadı</th>
                  <th className="px-3 py-2 text-left font-medium">IBAN</th>
                  <th className="px-3 py-2 text-right font-medium">Tutar</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {result.rows.map((row, index) => (
                  <tr key={row.sicilNo} className="border-t border-border/60">
                    <td className="px-3 py-1.5">{index + 1}</td>
                    <td className="px-3 py-1.5">{row.name}</td>
                    <td className="px-3 py-1.5 font-mono text-xs">{maskIban(row.iban)}</td>
                    <td className="px-3 py-1.5 text-right">{formatAmount(row.amount)}</td>
                  </tr>
                ))}
                <tr className="border-t border-border font-semibold">
                  <td />
                  <td className="px-3 py-1.5">Toplam ({result.count} kişi)</td>
                  <td />
                  <td className="px-3 py-1.5 text-right">{formatAmount(result.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            Listede IBAN&apos;lar açık yazılıdır; bankaya gönderdikten sonra bilgisayarınızda bırakmayın. Bu dışa aktarma kişilerin erişim kaydına yazıldı.
          </p>
        </section>
      )}

      {payments.some((row) => row.status !== "NOT_LISTED") && (
        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Ödeme durumu</h2>
              <p className="text-xs text-muted-foreground">
                Bankanın sonucuna göre işaretleyin: ödenenler &quot;Ödendi&quot;, geri dönenler &quot;Döndü&quot;. Dönenlere yeni liste &quot;Sadece bankadan dönenler&quot; ile çıkarılır.
              </p>
            </div>
            {returned.length > 0 && (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                {returned.length} ödeme döndü · {formatAmount(returned.reduce((t, r) => t + Number(r.amount), 0).toFixed(2))} TL
              </span>
            )}
          </div>
          {notice && <Notice tone="success">{notice}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" disabled={busy || picked.size === 0} onClick={() => void mark("PAID")}>
              <CheckCircle2 aria-hidden />
              Ödendi
            </Button>
            <select className={cn(selectClass, "h-8 w-52")} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Dönüş nedeni">
              {RETURN_REASONS.map((item) => <option key={item}>{item}</option>)}
            </select>
            <Button variant="outline" size="sm" disabled={busy || picked.size === 0} onClick={() => void mark("RETURNED")}>
              <RotateCcw aria-hidden />
              Döndü
            </Button>
            <Button variant="ghost" size="sm" disabled={busy || picked.size === 0} onClick={() => void mark("SENT")}>
              <Undo2 aria-hidden />
              Gönderildi&apos;ye geri al
            </Button>
            <span className="text-xs text-muted-foreground">{picked.size} seçili</span>
          </div>
          <div className="overflow-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="w-8 px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label="Hepsini seç"
                      checked={picked.size > 0 && picked.size === payments.filter((r) => r.status !== "NOT_LISTED").length}
                      onChange={(e) =>
                        setPicked(e.target.checked ? new Set(payments.filter((r) => r.status !== "NOT_LISTED").map((r) => r.slipId)) : new Set())
                      }
                    />
                  </th>
                  <th className="px-3 py-2 text-left font-medium">Adı Soyadı</th>
                  <th className="px-3 py-2 text-right font-medium">Tutar</th>
                  <th className="px-3 py-2 text-left font-medium">Listeye alındı</th>
                  <th className="px-3 py-2 text-left font-medium">Durum</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {payments.map((row) => (
                  <tr key={row.slipId} className={cn("border-t border-border/60", row.status === "NOT_LISTED" && "text-muted-foreground")}>
                    <td className="px-3 py-1.5">
                      <input
                        type="checkbox"
                        aria-label={`${row.name} seç`}
                        disabled={row.status === "NOT_LISTED"}
                        checked={picked.has(row.slipId)}
                        onChange={() =>
                          setPicked((current) => {
                            const next = new Set(current);
                            if (next.has(row.slipId)) next.delete(row.slipId);
                            else next.add(row.slipId);
                            return next;
                          })
                        }
                      />
                    </td>
                    <td className="px-3 py-1.5">{row.name}</td>
                    <td className="px-3 py-1.5 text-right">{formatAmount(row.amount)}</td>
                    <td className="px-3 py-1.5 text-xs">{row.listedAt ? new Date(row.listedAt).toLocaleDateString("tr-TR") : "—"}</td>
                    <td className="px-3 py-1.5 text-xs">
                      <StatusBadge row={row} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {screen && screen.exports.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="mb-2 text-sm font-semibold">Bu ay oluşturulan listeler</h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="py-1 text-left font-medium">Oluşturma</th>
                <th className="py-1 text-left font-medium">Oluşturan</th>
                <th className="py-1 text-left font-medium">Firma</th>
                <th className="py-1 text-left font-medium">Ödeme tarihi</th>
                <th className="py-1 text-left font-medium">Açıklama</th>
                <th className="py-1 text-right font-medium">Kişi</th>
                <th className="py-1 text-right font-medium">Tutar</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {screen.exports.map((item) => (
                <tr key={item.id} className="border-t border-border/60">
                  <td className="py-1.5">{new Date(item.createdAt).toLocaleString("tr-TR")}</td>
                  <td className="py-1.5">{item.createdBy ?? ""}</td>
                  <td className="py-1.5">{item.scope}</td>
                  <td className="py-1.5">{trDay(item.paymentDate)}</td>
                  <td className="py-1.5">{item.description ?? ""}</td>
                  <td className="py-1.5 text-right">{item.recordCount}</td>
                  <td className="py-1.5 text-right">{formatAmount(item.totalAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {format === "GARANTI" && company && (!company.payer.bankCorporateCode || !company.payer.bankBranchCode || !company.payer.bankAccountNo) && (
        <Notice tone="info">
          Garanti BBVA dosyası için firmanın kurum kodu, şube kodu ve hesap numarası eksik. &quot;İşyeri bilgileri&quot; → Maaş ödeme hesabı
          bölümünden girin; boş kalırsa dosyada bu alanlar boş çıkar.
        </Notice>
      )}

      <PayrollActionBar>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Banka</span>
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={format}
            onChange={(e) => chooseFormat(e.target.value as BankFileFormat)}
          >
            {BANK_FORMATS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <Button onClick={() => void create()} disabled={busy || !company || listedCount === 0}>
          <FileSpreadsheet aria-hidden />
          {busy ? "Oluşturuluyor…" : onlyReturned ? "Dönenler için liste oluştur (Excel)" : "Ödeme listesini oluştur (Excel)"}
        </Button>
        <Button variant="ghost" onClick={() => router.push("/bordrolama")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>

      {workplaceOpen && (
        <WorkplacePanel
          onClose={() => {
            setWorkplaceOpen(false);
            void load();
          }}
        />
      )}
    </div>
  );
}
