"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Download, Save, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  createBankExport,
  fetchBankScreen,
  formatAmount,
  MONTH_NAMES,
  type BankExportResult,
  type BankFormat,
  type BankScreen,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { BackLink, errorText, Notice, PayrollTabs, selectClass, usePayrollPeriod } from "./payroll-shared";

/** Şirket hesap bilgileri her seferinde yazılmasın diye tarayıcıda hatırlanır (gizli bilgi değil) */
const COMPANY_KEY = "kokpit.payroll.bank.company";

type Company = { bankCode: string; branchCode: string; accountNumber: string; accountSuffix: string };

function loadCompany(): Company {
  try {
    const raw = window.localStorage.getItem(COMPANY_KEY);
    if (raw) return { bankCode: "", branchCode: "", accountNumber: "", accountSuffix: "", ...(JSON.parse(raw) as Partial<Company>) };
  } catch {
    // depolama kapalı
  }
  return { bankCode: "", branchCode: "", accountNumber: "", accountSuffix: "" };
}

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

/** "TR330006100519786457841326" → "TR33 0006 …  1326" (ekranda; dosyada tam hali) */
const maskIban = (iban: string) => `${iban.slice(0, 4)} ${iban.slice(4, 8)} •••• •••• •••• ${iban.slice(-4)}`;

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

async function downloadResult(result: BankExportResult) {
  if (result.format === "TXT" && result.content !== null) {
    download(result.fileName, new Blob([result.content], { type: "text/plain;charset=utf-8" }));
    return;
  }
  // Excel: TCKN ve IBAN metin olarak (Excel sayıya çevirip bozmasın)
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Maaş Ödeme", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: "Sıra", width: 6 },
    { header: "Sicil No", width: 11 },
    { header: "Adı Soyadı", width: 28 },
    { header: "TCKN", width: 14 },
    { header: "IBAN", width: 32 },
    { header: "Tutar", width: 14 },
    { header: "Ödeme Tarihi", width: 13 },
    { header: "Açıklama", width: 22 },
  ];
  sheet.getRow(1).font = { bold: true };
  const paymentDate = result.paymentDate.split("-").reverse().join(".");
  result.rows.forEach((row, index) => {
    sheet.addRow([index + 1, row.sicilNo, row.name, row.tcNo ?? "", row.iban, Number(row.amount), paymentDate, result.description]);
  });
  const total = sheet.addRow(["", "", "Toplam", "", "", Number(result.total), "", ""]);
  total.font = { bold: true };
  sheet.getColumn(4).numFmt = "@";
  sheet.getColumn(5).numFmt = "@";
  sheet.getColumn(6).numFmt = "#,##0.00";
  const buffer = await workbook.xlsx.writeBuffer();
  download(result.fileName, new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
}

/** Banka Maaş Ödeme Listesi (DİA): ayın bordrolarından bankaya yüklenecek dosya */
export function BankaMaasScreen() {
  const router = useRouter();
  const { year, month, setPeriod } = usePayrollPeriod();
  const [screen, setScreen] = useState<BankScreen | null>(null);
  const [branch, setBranch] = useState("");
  const [paymentDate, setPaymentDate] = useState(today);
  const [company, setCompany] = useState<Company>({ bankCode: "", branchCode: "", accountNumber: "", accountSuffix: "" });
  const [format, setFormat] = useState<BankFormat>("EXCEL");
  const [result, setResult] = useState<BankExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setScreen(await fetchBankScreen(year, month));
      setError(null);
    } catch (err) {
      setError(errorText(err, "Bilgiler alınamadı."));
    }
  }, [year, month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCompany(loadCompany());
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResult(null);
    void load();
  }, [load]);

  const setC = (key: keyof Company) => (value: string) => setCompany((current) => ({ ...current, [key]: value }));

  async function create() {
    if (!paymentDate) return setError("Ödeme tarihini seçin.");
    const exported = screen?.exportedCount ?? 0;
    if (exported > 0 && !window.confirm(`${MONTH_NAMES[month - 1]} ${year} için ${exported} kişi daha önce bir dosyaya aktarıldı. Yeni dosya oluşturulsun mu? Bankaya iki kez yüklemediğinizden emin olun.`)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      try {
        window.localStorage.setItem(COMPANY_KEY, JSON.stringify(company));
      } catch {
        // depolama kapalı
      }
      const created = await createBankExport({
        year,
        month,
        branch: branch || null,
        paymentDate,
        bankCode: company.bankCode.trim() || null,
        branchCode: company.branchCode.trim() || null,
        accountNumber: company.accountNumber.trim() || null,
        accountSuffix: company.accountSuffix.trim() || null,
        format,
      });
      setResult(created);
      await downloadResult(created);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        back={<BackLink />} title="Banka Maaş Ödeme Listesi" description="Seçilen ayın bordrolarından bankaya yüklenecek maaş ödeme dosyasını oluşturur.">
        <PayrollTabs />
      </PageHeader>

      {error && <Notice tone="error">{error}</Notice>}

      <div className="flex items-center gap-2 text-sm">
        Firma
        <span className="flex h-8 min-w-56 items-center rounded-lg border border-input bg-card px-2.5">GENEL</span>
      </div>

      <section className="max-w-3xl rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-semibold">Banka Maaş Ödeme Bilgileri</h2>
        <fieldset disabled={busy} className="grid gap-2 sm:grid-cols-2">
          <Row label="Düzenleme Ayı">
            <select className={selectClass} value={month} onChange={(e) => setPeriod(year, Number(e.target.value))}>
              {MONTH_NAMES.map((name, index) => <option key={name} value={index + 1}>{name}-{year}</option>)}
            </select>
            <select className={cn(selectClass, "w-24")} value={year} onChange={(e) => setPeriod(Number(e.target.value), month)} aria-label="Yıl">
              {[year - 1, year, year + 1].map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </Row>
          <Row label="Personel Şubesi">
            <select className={selectClass} value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="">Tüm şubeler</option>
              {screen?.branches.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </Row>
          <Row label="Ödeme Tarihi">
            <Input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="h-8" />
          </Row>
          <span />
          <Row label="Banka Kodu"><Input value={company.bankCode} maxLength={30} onChange={(e) => setC("bankCode")(e.target.value)} className="h-8" /></Row>
          <Row label="Şube Kodu"><Input value={company.branchCode} maxLength={30} onChange={(e) => setC("branchCode")(e.target.value)} className="h-8" /></Row>
          <Row label="Hesap Numarası"><Input value={company.accountNumber} maxLength={30} onChange={(e) => setC("accountNumber")(e.target.value)} className="h-8" /></Row>
          <Row label="Hesap Numarası Eki"><Input value={company.accountSuffix} maxLength={30} onChange={(e) => setC("accountSuffix")(e.target.value)} className="h-8" /></Row>
          <div className="sm:col-span-2">
            <Row label="İşlem">
              <select className={selectClass} value={format} onChange={(e) => setFormat(e.target.value as BankFormat)}>
                {screen?.formats.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
              </select>
            </Row>
          </div>
        </fieldset>
        {screen && (
          <p className="mt-3 text-xs text-muted-foreground">
            {MONTH_NAMES[month - 1]} {year}: {screen.slipCount} bordro, ödenecek toplam {formatAmount(screen.total)} TL.
            {screen.exportedCount > 0 && (
              <span className="text-amber-700 dark:text-amber-300"> {screen.exportedCount} kişi daha önce dosyaya aktarıldı.</span>
            )}
            {screen.slipCount === 0 && " Önce Personel Puantaj Listesi'nden fişleri oluşturup hesaplayın."}
          </p>
        )}
        <div className="mt-4 flex justify-center gap-2">
          <Button onClick={() => void create()} disabled={busy || !screen || screen.slipCount === 0}>
            <Save aria-hidden />
            {busy ? "Oluşturuluyor…" : "Oluştur"}
          </Button>
          <Button variant="ghost" onClick={() => router.push("/bordrolama")}>
            <X aria-hidden />
            Vazgeç
          </Button>
        </div>
      </section>

      {result && (
        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold">
              {result.fileName} · {result.count} kişi · {formatAmount(result.total)} TL
            </h2>
            <Button variant="outline" onClick={() => void downloadResult(result)}>
              <Download aria-hidden />
              Tekrar indir
            </Button>
          </div>
          {result.excluded.length > 0 && (
            <Notice tone="info">
              <div className="font-medium">Dosyaya girmeyenler ({result.excluded.length}):</div>
              <ul className="mt-1 list-disc pl-5">
                {result.excluded.map((item) => <li key={item.name}>{item.name}: {item.reason}</li>)}
              </ul>
              <div className="mt-1">IBAN, Kişi Kartı&apos;ndan girilir.</div>
            </Notice>
          )}
          <div className="overflow-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">Sicil No</th>
                  <th className="px-3 py-2 text-left font-medium">Adı Soyadı</th>
                  <th className="px-3 py-2 text-left font-medium">IBAN</th>
                  <th className="px-3 py-2 text-right font-medium">Tutar</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {result.rows.map((row) => (
                  <tr key={row.sicilNo} className="border-t border-border/60">
                    <td className="px-3 py-1.5">{row.sicilNo}</td>
                    <td className="px-3 py-1.5">{row.name}</td>
                    <td className="px-3 py-1.5 font-mono text-xs">{maskIban(row.iban)}</td>
                    <td className="px-3 py-1.5 text-right">{formatAmount(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            Dosyada IBAN ve TC açık yazılıdır; bankaya yükledikten sonra bilgisayarınızda bırakmayın. Bu dışa aktarma kişilerin erişim kaydına yazıldı.
          </p>
        </section>
      )}

      {screen && screen.exports.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="mb-2 text-sm font-semibold">Bu ay oluşturulan dosyalar</h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="py-1 text-left font-medium">Oluşturma</th>
                <th className="py-1 text-left font-medium">Oluşturan</th>
                <th className="py-1 text-left font-medium">Ödeme Tarihi</th>
                <th className="py-1 text-left font-medium">Şube</th>
                <th className="py-1 text-left font-medium">Biçim</th>
                <th className="py-1 text-right font-medium">Kişi</th>
                <th className="py-1 text-right font-medium">Tutar</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {screen.exports.map((item) => (
                <tr key={item.id} className="border-t border-border/60">
                  <td className="py-1.5">{new Date(item.createdAt).toLocaleString("tr-TR")}</td>
                  <td className="py-1.5">{item.createdBy ?? ""}</td>
                  <td className="py-1.5">{item.paymentDate.split("-").reverse().join(".")}</td>
                  <td className="py-1.5">{item.branch ?? "Tümü"}</td>
                  <td className="py-1.5">{item.format === "TXT" ? "TXT" : "Excel"}</td>
                  <td className="py-1.5 text-right">{item.recordCount}</td>
                  <td className="py-1.5 text-right">{formatAmount(item.totalAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
