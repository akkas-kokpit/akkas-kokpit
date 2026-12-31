"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Printer, Save, X, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createSeverance,
  fetchSeverance,
  fetchSeveranceDefaults,
  fetchSeveranceSlip,
  fetchWageCards,
  formatAmount,
  MONTH_NAMES,
  MUHSGK_PERIODS,
  parseAmount,
  personName,
  previewSeverance,
  SEVERANCE_CURRENCIES,
  updateSeverance,
  type MuhsgkPeriod,
  type PayrollPerson,
  type Severance,
  type SeveranceCalcInput,
  type SeveranceCurrency,
  type SeveranceDefaults,
  type SeverancePreview,
  type SeveranceWageSource,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { openPrintWindow, printSeveranceSlip } from "./kidem-ihbar-print";
import { Lookup } from "./lookup-field";
import { errorText, Notice, PayrollActionBar, PayrollHeader, selectClass } from "./payroll-shared";
import { useConfirm } from "../../use-confirm";

type Form = {
  userId: number | null;
  startDate: string;
  endDate: string;
  monthlyGross: string;
  currency: SeveranceCurrency;
  exchangeRate: string;
  otherPayments: string;
  cumulativeTaxBase: string;
  /** Kalan asgari ücret GV / DV istisnası ("123.45"; formda gösterilmez, Bilgileri Al getirir) */
  minWageIncomeTaxLeft: string;
  minWageStampLeft: string;
  unpaidLeaveDays: string;
  extraDays: string;
  includeNotice: boolean;
  includeSeverance: boolean;
  /** Hesaba esas ücret: ücret kartı ya da demo maaş (gerçek ücret) */
  wageSource: SeveranceWageSource;
  ledgerDate: string;
  accountingDate: string;
  muhsgkPeriod: MuhsgkPeriod;
  includeInMuhsgk: boolean;
};

const DAYS = ["Paz", "Pzt", "Sal", "Çar", "Prş", "Cum", "Cmt"];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
const weekday = (iso: string) => (iso ? DAYS[new Date(`${iso}T12:00:00`).getDay()] : "");
const show = (value: string | undefined, on = true) => formatAmount(on && value ? value : "0");
/** Hesaplanan vergi = ödenecek + istisna ("123.45" toplamı, kuruş hassas) */
const plus = (a: string | undefined, b: string | undefined) =>
  a === undefined ? undefined : ((Math.round(Number(a) * 100) + Math.round(Number(b ?? "0") * 100)) / 100).toFixed(2);
/** Damga vergisi oranı (binde 7,59), DİA'daki gibi yüzde olarak */
const STAMP_RATE = "0,7590";

function empty(): Form {
  return {
    userId: null,
    startDate: today(),
    endDate: today(),
    monthlyGross: "0,00",
    currency: "TL",
    exchangeRate: "1,00",
    otherPayments: "0,00",
    cumulativeTaxBase: "0,00",
    minWageIncomeTaxLeft: "0",
    minWageStampLeft: "0",
    unpaidLeaveDays: "0",
    extraDays: "0",
    includeNotice: false,
    includeSeverance: false,
    wageSource: "CARD",
    ledgerDate: "",
    accountingDate: "",
    muhsgkPeriod: "EXIT",
    includeInMuhsgk: true,
  };
}

function fromRow(row: Severance): Form {
  return {
    userId: row.person.id,
    startDate: row.startDate,
    endDate: row.endDate,
    monthlyGross: formatAmount(row.monthlyGross),
    currency: row.currency,
    exchangeRate: formatAmount(Number(row.exchangeRate).toFixed(2)),
    otherPayments: formatAmount(row.otherPayments),
    cumulativeTaxBase: formatAmount(row.cumulativeTaxBase),
    minWageIncomeTaxLeft: row.minWageIncomeTaxLeft,
    minWageStampLeft: row.minWageStampLeft,
    unpaidLeaveDays: String(row.unpaidLeaveDays),
    extraDays: String(row.extraDays),
    includeNotice: row.includeNotice,
    includeSeverance: row.includeSeverance,
    wageSource: row.wageSource ?? "CARD",
    ledgerDate: row.ledgerDate ?? "",
    accountingDate: row.accountingDate ?? "",
    muhsgkPeriod: row.muhsgkPeriod,
    includeInMuhsgk: row.includeInMuhsgk,
  };
}

/** Formdan hesap girdisi; tutar ya da gün geçersizse null */
function calcInput(form: Form): SeveranceCalcInput | null {
  const gross = parseAmount(form.monthlyGross || "0");
  const rate = form.currency === "TL" ? "1" : parseAmount(form.exchangeRate || "0");
  const other = parseAmount(form.otherPayments || "0");
  const base = parseAmount(form.cumulativeTaxBase || "0");
  const unpaid = Number(form.unpaidLeaveDays || "0");
  const extra = Number(form.extraDays || "0");
  if (gross === null || rate === null || other === null || base === null || !form.startDate || !form.endDate) return null;
  if (!Number.isInteger(unpaid) || !Number.isInteger(extra) || unpaid < 0 || extra < 0) return null;
  return {
    startDate: form.startDate,
    endDate: form.endDate,
    monthlyGross: gross,
    currency: form.currency,
    exchangeRate: rate,
    otherPayments: other,
    cumulativeTaxBase: base,
    minWageIncomeTaxLeft: form.minWageIncomeTaxLeft || "0",
    minWageStampLeft: form.minWageStampLeft || "0",
    unpaidLeaveDays: unpaid,
    extraDays: extra,
    includeNotice: form.includeNotice,
    includeSeverance: form.includeSeverance,
    wageSource: form.wageSource,
  };
}

/** DİA form satırı: sağa yaslı etiket + alan */
function Field({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex items-center gap-1", className)}>
      <span className="shrink-0 whitespace-nowrap text-right text-sm">{label}</span>
      {children}
    </div>
  );
}

/** Kıdem-İhbar Hesapla (DİA PER1031): Ekle / Değiştir / İncele */
export function KidemIhbarFisiScreen() {
  const [confirmDialog, ask] = useConfirm();
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const search = useSearchParams();
  const id = params.id && params.id !== "yeni" ? Number(params.id) : null;
  const readOnly = search.get("incele") === "1";

  const [form, setForm] = useState<Form | null>(id ? null : empty());
  const [row, setRow] = useState<Severance | null>(null);
  const [department, setDepartment] = useState<string | null>(null);
  const [people, setPeople] = useState<PayrollPerson[]>([]);
  const [companyId, setCompanyId] = useState("all");
  const [preview, setPreview] = useState<SeverancePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  /** Diğer ücret kaynağıyla hesap (ücret kartı ↔ demo maaş karşılaştırması) */
  const [altPreview, setAltPreview] = useState<SeverancePreview | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  /** Ücret kaynağı seçimi için brütler (Bilgileri Al getirir); demo yoksa seçim gösterilmez */
  const [wages, setWages] = useState<{ card: string | null; demo: SeveranceDefaults["demo"] } | null>(null);
  /** Kümülatif matrah çıkış ayının bordrosundan gelmediyse uyarı */
  const [taxWarn, setTaxWarn] = useState<string | null>(null);
  /** Kişiye daha önce açılmış fişler (bu fiş hariç) */
  const [others, setOthers] = useState<{ id: number; endDate: string; totalNet: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Çıkış tarihi elle değişince tarihe bağlı bilgiler kısa bir beklemeyle kendiliğinden yenilenir */
  const dateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetchWageCards()
      .then((cards) => setPeople(cards.map((card) => card.person)))
      .catch((err) => setError(errorText(err)));
    if (!id) {
      // Yeni fiş: Next sayfayı önceki ziyaretten saklı tutabiliyor (Cache Components); önceki kişinin bilgileri taşınmasın.
      // Sayfa her gösterildiğinde boş formla başlamak isteniyor; bu yüzden etki içinde sıfırlanır.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm(empty());
      setRow(null);
      setDepartment(null);
      setPreview(null);
      setPreviewError(null);
      setAltPreview(null);
      setHint(null);
      setWages(null);
      setTaxWarn(null);
      setOthers([]);
      setError(null);
      setBusy(false);
      return;
    }
    {
      fetchSeverance(id)
        .then((data) => {
          setRow(data);
          setDepartment(data.department);
          setForm(fromRow(data));
          // Kayıtlı fişte de ücret kaynağı seçimi için kartın ve demo maaşın brütü (fişteki değerler değişmez)
          fetchSeveranceDefaults(data.person.id, data.endDate)
            .then((d) => setWages({ card: d.monthlyGross, demo: d.demo }))
            .catch(() => undefined);
        })
        .catch((err) => setError(errorText(err, "Fiş bulunamadı.")));
    }
  }, [id]);

  // Alanlar değiştikçe hesap (kaydetmez)
  // Kişinin firmasının / şubesinin Personel Parametresi ile hesaplanır
  const calc = form ? calcInput(form) : null;
  const input = calc ? { ...calc, userId: form?.userId ?? null } : null;
  const inputKey = JSON.stringify(input);
  useEffect(() => {
    if (!input) return;
    const timer = setTimeout(() => {
      previewSeverance(input)
        .then((result) => {
          setPreview(result);
          setPreviewError(null);
        })
        .catch((err) => {
          setPreview(null);
          setPreviewError(errorText(err));
        });
    }, 250);
    return () => clearTimeout(timer);
    // inputKey değişince yeniden hesaplanır
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey]);

  // Demo maaş varsa diğer ücret kaynağının hesabı da yapılır (karşılaştırma); ikisi de resmi, vergili hesap
  const otherGross = wages?.demo?.gross ? (form?.wageSource === "DEMO" ? wages.card : wages.demo.gross) : null;
  const altInput = input && otherGross ? { ...input, monthlyGross: otherGross, currency: "TL" as const, exchangeRate: "1" } : null;
  const altKey = JSON.stringify(altInput);
  useEffect(() => {
    if (!altInput) return;
    const timer = setTimeout(() => {
      previewSeverance(altInput)
        .then(setAltPreview)
        .catch(() => setAltPreview(null));
    }, 250);
    return () => clearTimeout(timer);
    // altKey değişince yeniden hesaplanır
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [altKey]);

  const companies = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of people) if (p.companyId) map.set(p.companyId, p.company ?? "");
    return [...map].sort((a, b) => a[1].localeCompare(b[1], "tr"));
  }, [people]);

  if (!form) {
    return <div className="p-6 text-sm text-muted-foreground">{error ? <Notice tone="error">{error}</Notice> : "Yükleniyor…"}</div>;
  }

  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const person = people.find((p) => p.id === form.userId) ?? (row?.person.id === form.userId ? row.person : null);
  const choices = people.filter((p) => companyId === "all" || String(p.companyId ?? 0) === companyId);

  /**
   * Kişi seçilince (ve Bilgileri Al ile) kişinin kartlarından tarih, ücret, matrah, istisna ve ücretsiz izin.
   * onlyDateFields: çıkış tarihi elle değişince yalnız tarihe bağlı olanlar yenilenir; elle girilen
   * ücret ve işe başlama tarihi korunur.
   */
  async function loadDefaults(userId: number, endDate?: string, onlyDateFields = false) {
    try {
      const d = await fetchSeveranceDefaults(userId, endDate);
      setDepartment(d.department);
      setTaxWarn(taxBaseWarning(d));
      setOthers(d.existing.filter((e) => e.id !== id));
      setWages({ card: d.monthlyGross, demo: d.demo });
      // Demo seçiliyken bilgiler yeniden alınırsa demo brütüyle devam edilir; demo kalktıysa karta dönülür
      const useDemo = form?.wageSource === "DEMO" && !!d.demo?.gross;
      set({
        userId,
        ...(onlyDateFields
          ? {}
          : {
              startDate: d.startDate ?? form?.startDate ?? today(),
              endDate: d.endDate,
              monthlyGross: formatAmount((useDemo ? d.demo!.gross : d.monthlyGross) ?? "0"),
              wageSource: useDemo ? ("DEMO" as const) : ("CARD" as const),
              currency: "TL" as const,
              exchangeRate: "1,00",
            }),
        otherPayments: formatAmount(d.otherPayments),
        cumulativeTaxBase: formatAmount(d.cumulativeTaxBase),
        minWageIncomeTaxLeft: d.minWageIncomeTaxLeft,
        minWageStampLeft: d.minWageStampLeft,
        unpaidLeaveDays: String(d.unpaidLeaveDays),
        // Çıkış kodu varsa koda göre, yoksa hizmet süresine göre (ihbar hep, kıdem 1 yıl dolduysa)
        ...(d.rights
          ? { includeSeverance: d.rights.severance, includeNotice: d.rights.notice }
          : { includeSeverance: d.entitled.severance, includeNotice: d.entitled.notice }),
      });
      setHint(
        [
          d.exitCode && d.rights
            ? `SGK çıkış kodu ${d.exitCode}; ödenecek tazminat buna göre belirlendi.`
            : `${d.exitCode ? `SGK çıkış kodu ${d.exitCode} için kural yok` : "Personel Kartı'nda çıkış kodu yok"}; ödenecek tazminat hizmet süresine göre belirlendi; doğru değilse Personel Kartı'nda çıkış kodunu girin.`,
          !d.person.leaveDate ? "İşten ayrılış tarihi girilmemiş." : null,
          !d.monthlyGross ? "Ücret kartı yok; aylık brüt ücreti girin." : Number(d.monthlyGross) === 0 ? "Ücret kartında brüt 0; aylık brüt ücreti girin." : null,
          d.demo
            ? `Ücret Kartı'nda demo maaş var (${d.demo.method === "NET" ? "net" : "brüt"} ${formatAmount(d.demo.salary)}); Ücret Kaynağı'ndan seçilebilir.`
            : null,
          d.netWage ? `Ücret kartı net ücretli (net ${formatAmount(d.netWage)}); brüt karşılığı çıkış ayının vergi dilimine göre hesaplandı.` : null,
          d.otherPaymentTitles.length ? `Diğer ödemeler: ${d.otherPaymentTitles.join(", ")}.` : null,
          d.taxBaseMonth === d.exitMonth ? `Kümülatif matrah ${MONTH_NAMES[d.exitMonth - 1]} bordrosundan.` : null,
          d.taxBaseMonth === d.exitMonth
            ? `${MONTH_NAMES[d.exitMonth - 1]} maaşında kullanılmayan asgari ücret istisnası: GV ${formatAmount(d.minWageIncomeTaxLeft)}, DV ${formatAmount(d.minWageStampLeft)} (ihbara, DV'de artanı kıdeme uygulanır).`
            : null,
        ]
          .filter(Boolean)
          .join(" "),
      );
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function save(print: boolean) {
    if (!form || readOnly) return;
    if (!form.userId) return setError("Sicil no ile personel seçin.");
    const calc = calcInput(form);
    if (!calc) return setError("Tutar, kur ve günleri kontrol edin (ör. 36.000,00).");
    const win = print ? openPrintWindow() : null;
    setBusy(true);
    setError(null);
    try {
      const body = {
        ...calc,
        userId: form.userId,
        ledgerDate: form.ledgerDate || null,
        accountingDate: form.accountingDate || null,
        muhsgkPeriod: form.muhsgkPeriod,
        includeInMuhsgk: form.includeInMuhsgk,
      };
      const saved = id ? await updateSeverance(id, body) : await createSeverance(body);
      if (print) {
        const slip = await fetchSeveranceSlip(saved.id);
        if (!printSeveranceSlip(slip, win)) {
          await ask({
            title: "Fiş kaydedildi, yazdırılamadı",
            body: "Yazdırma penceresi açılamadı (tarayıcı açılır pencereyi engellemiş olabilir). Listeden Yazdır ile yazdırın.",
            confirmLabel: "Tamam",
            cancelLabel: "Kapat",
          });
        }
      }
      // Sayfa hafızada saklı kalabildiği için (Cache Components) düğmeler kilitli kalmasın
      setBusy(false);
      router.push("/bordrolama/kidem-ihbar");
    } catch (err) {
      win?.close();
      setError(errorText(err));
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void save(false);
  }

  const amountField = (key: "monthlyGross" | "otherPayments" | "cumulativeTaxBase" | "exchangeRate", label: string, disabled = false) => (
    <Input
      className="h-8 min-w-0 flex-1 text-right tabular-nums"
      inputMode="decimal"
      aria-label={label}
      value={form[key]}
      disabled={disabled}
      onChange={(e) => set({ [key]: e.target.value } as Partial<Form>)}
      onBlur={() => {
        const parsed = parseAmount(form[key] || "0");
        if (parsed) set({ [key]: formatAmount(parsed) } as Partial<Form>);
      }}
    />
  );
  const dayField = (key: "unpaidLeaveDays" | "extraDays", label: string) => (
    <Input
      className="h-8 min-w-0 flex-1 text-right tabular-nums"
      inputMode="numeric"
      aria-label={label}
      value={form[key]}
      onChange={(e) => set({ [key]: e.target.value.replace(/\D/g, "") } as Partial<Form>)}
    />
  );
  const dateField = (key: "startDate" | "endDate", label: string) => (
    <div className="flex items-center gap-1">
      <Input
        type="date"
        className="h-8 w-40"
        value={form[key]}
        onChange={(e) => {
          const value = e.target.value;
          set({ [key]: value } as Partial<Form>);
          const userId = form.userId;
          if (key === "endDate" && userId && !readOnly && value.length === 10) {
            if (dateTimer.current) clearTimeout(dateTimer.current);
            dateTimer.current = setTimeout(() => void loadDefaults(userId, value, true), 400);
          }
        }}
        aria-label={label}
        required
      />
      <span className="w-7 text-xs text-muted-foreground">{weekday(form[key])}</span>
    </div>
  );
  // Ödenecekse istisnalı gerçek hesap, ödenmeyecekse bilgi amaçlı (istisnasız) hesap
  const notice = form.includeNotice
    ? {
        gross: preview?.noticeGross,
        tax: plus(preview?.noticeIncomeTax, preview?.noticeIncomeTaxExemption),
        taxEx: preview?.noticeIncomeTaxExemption,
        stamp: plus(preview?.noticeStampTax, preview?.noticeStampExemption),
        stampEx: preview?.noticeStampExemption,
        net: preview?.noticeNet,
      }
    : { gross: preview?.noticeInfo.gross, tax: preview?.noticeInfo.incomeTax, taxEx: "0", stamp: preview?.noticeInfo.stampTax, stampEx: "0", net: preview?.noticeInfo.net };
  const severance = form.includeSeverance
    ? {
        base: preview?.severanceBase,
        gross: preview?.severanceGross,
        stamp: plus(preview?.severanceStampTax, preview?.severanceStampExemption),
        stampEx: preview?.severanceStampExemption,
        net: preview?.severanceNet,
      }
    : { base: preview?.severanceInfo.base, gross: preview?.severanceInfo.gross, stamp: preview?.severanceInfo.stampTax, stampEx: "0", net: preview?.severanceInfo.net };
  const payBadge = (paid: boolean) => (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px]",
        paid ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-muted text-muted-foreground",
      )}
    >
      {paid ? "Ödenecek" : "Ödenmez · bilgi"}
    </span>
  );
  const out = (value: string, label: string, strong = false) => (
    <Input className={cn("h-8 min-w-0 flex-1 bg-muted/50 text-right tabular-nums", strong && "font-semibold")} readOnly tabIndex={-1} value={value} aria-label={label} />
  );
  const percent = (label: string) => (
    <>
      <span className="text-sm">%</span>
      <Input className="h-8 w-20 bg-muted/50 text-right tabular-nums" readOnly tabIndex={-1} value={STAMP_RATE} aria-label={`${label} oranı`} />
    </>
  );
  /** DİA'daki gibi: etiket sütunu sabit, alanlar sağda */
  /** Telefonda etiket, çok satırlı alanın ilk satırıyla hizalanır */
  const row2 = "grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-1 md:grid-cols-[10rem_minmax(0,1fr)] [&>span:first-child]:self-start [&>span:first-child]:pt-1.5 md:[&>span:first-child]:self-center md:[&>span:first-child]:pt-0";

  return (
    <form onSubmit={submit} className="flex min-h-full flex-1 flex-col gap-2">
      <PayrollHeader
        back={{ href: "/bordrolama/kidem-ihbar", label: "Kıdem, İhbar Tazminatı Fişleri" }}
        title="Kıdem-İhbar Hesapla"
        description={readOnly ? "İnceleme: fiş değiştirilemez." : "Sicil no seçince bilgiler kartlardan gelir; değerler değiştirilebilir."}
      />
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-2">
        <Field label="Firma">
          <select className={cn(selectClass, "h-8 min-w-0 flex-1 sm:w-72 sm:flex-none")} value={companyId} onChange={(e) => setCompanyId(e.target.value)} disabled={readOnly}>
            <option value="all">GENEL</option>
            <option value="0">Firmasız</option>
            {companies.map(([cid, name]) => (
              <option key={cid} value={cid}>{name}</option>
            ))}
          </select>
        </Field>

        <fieldset className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 px-3 pt-1 pb-3" disabled={readOnly}>
          <legend className="rounded-t-md border border-b-0 border-border bg-card px-3 py-1 text-sm">Personel Kart Bilgileri</legend>

          <div className={row2}>
            <span className="text-sm md:text-right">Sicil No</span>
            {/* DİA'daki gibi yalnız kod + büyüteç; ad aşağıdaki satırda */}
            <div className="w-full max-w-72 [&_input[readonly]]:hidden">
              <Lookup
                label="Personel"
                code={person?.sicilNo ?? ""}
                name=""
                items={choices.map((p) => ({ key: p.id, code: p.sicilNo, name: personName(p), hint: p.leaveDate ? `çıkış ${p.leaveDate.split("-").reverse().join(".")}` : (p.company ?? "") }))}
                onPick={(key) => void loadDefaults(Number(key))}
                disabled={readOnly}
              />
            </div>
          </div>
          <div className={row2}>
            <span className="text-sm md:text-right">Adı Soyadı</span>
            <Input className="h-8 bg-muted/50" readOnly tabIndex={-1} value={person ? personName(person) : ""} aria-label="Adı Soyadı" />
          </div>
          <div className={row2}>
            <span className="text-sm md:text-right">Görevi / Departmanı</span>
            <div className="flex flex-col gap-1 sm:flex-row">
              <Input className="h-8 min-w-0 bg-muted/50 sm:w-96" readOnly tabIndex={-1} value={person?.jobTitle ?? ""} aria-label="Görevi" />
              <Input className="h-8 min-w-0 bg-muted/50 sm:w-44" readOnly tabIndex={-1} value={department ?? ""} aria-label="Departmanı" />
            </div>
          </div>
          <div className={row2}>
            <span className="text-sm md:text-right">İşe Başlama Tarihi</span>
            <div className="flex flex-wrap items-center gap-1">
              {dateField("startDate", "İşe Başlama Tarihi")}
              <div className="flex basis-full flex-wrap items-center gap-1 md:ml-auto md:basis-auto">
                <span className="text-sm">İşten Ayrılış Tarihi</span>
                {dateField("endDate", "İşten Ayrılış Tarihi")}
              </div>
              <span className="hidden flex-1 md:block" />
            </div>
          </div>
          <div className={row2}>
            <span className="text-sm md:text-right">Çalışma Süresi</span>
            <div className={cn("min-h-8 rounded-md border border-border bg-muted/50 px-2 py-1 text-sm font-semibold", previewError && "text-destructive")}>
              {previewError ?? preview?.summary ?? ""}
            </div>
          </div>
          {(wages?.demo || form.wageSource === "DEMO") && (
            <div className={row2}>
              <span className="text-sm md:text-right">Ücret Kaynağı</span>
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Ücret Kaynağı">
                  {(
                    [
                      ["CARD", "Ücret kartı", wages?.card ?? null],
                      ["DEMO", "Demo maaş (gerçek ücret)", wages?.demo?.gross ?? null],
                    ] as const
                  ).map(([key, label, gross]) => (
                    <Button
                      key={key}
                      type="button"
                      size="sm"
                      role="radio"
                      aria-checked={form.wageSource === key}
                      variant={form.wageSource === key ? "default" : "outline"}
                      disabled={readOnly || (!gross && form.wageSource !== key)}
                      onClick={() => set({ wageSource: key, ...(gross ? { monthlyGross: formatAmount(gross) } : {}) })}
                    >
                      {label}
                      {gross ? ` · brüt ${formatAmount(gross)}` : ""}
                    </Button>
                  ))}
                </div>
                {form.wageSource === "DEMO" && (
                  <span className="text-xs text-muted-foreground">
                    Kıdem ve ihbar gerçek ücret üzerinden hesaplanır; tutarın tamamı bu fişte resmi olarak gösterilir, gelir ve damga vergisi kesilir.
                    {wages?.demo?.method === "NET" ? ` Demo maaş net (${formatAmount(wages.demo.salary)}); brüt karşılığı çıkış ayının vergi dilimine göre bulundu.` : ""}
                  </span>
                )}
              </div>
            </div>
          )}
          <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-1 md:grid-cols-[10rem_1fr_auto_1fr_auto_1fr_auto_1fr]">
            <span className="text-sm md:text-right">Aylık Brüt Ücret</span>
            {amountField("monthlyGross", "Aylık Brüt Ücret")}
            <span className="text-sm md:text-right">Diğer Ödemeler</span>
            {amountField("otherPayments", "Diğer Ödemeler")}
            <span className="text-sm md:text-right">Kümülatif G.V. Matrahı</span>
            {amountField("cumulativeTaxBase", "Kümülatif G.V. Matrahı")}
            <span className="text-sm md:text-right">Ücretsiz İzin Gün</span>
            {dayField("unpaidLeaveDays", "Ücretsiz İzin Gün")}

            <span className="text-sm md:text-right">Aylık Brüt Ücret (Yerel)</span>
            {out(show(preview?.localGross), "Aylık Brüt Ücret (Yerel)")}
            <span className="text-sm md:text-right">Döviz Türü</span>
            <select
              className={cn(selectClass, "h-8 min-w-0")}
              value={form.currency}
              onChange={(e) => {
                const currency = e.target.value as SeveranceCurrency;
                set({ currency, ...(currency === "TL" ? { exchangeRate: "1,00" } : {}) });
              }}
              aria-label="Döviz Türü"
            >
              {SEVERANCE_CURRENCIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <span className="text-sm md:text-right">Döviz Kuru</span>
            {amountField("exchangeRate", "Döviz Kuru", form.currency === "TL")}
            <span className="text-sm md:text-right">+ Gün Sayısı</span>
            {dayField("extraDays", "Gün Sayısı")}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">Cari Fiş Tarihi ve Muhasebeleştirme Tarihi</span>
            {hint && !readOnly && <span className="ml-3 text-xs text-muted-foreground">{hint}</span>}
            <Button type="button" size="sm" className="ml-auto" disabled={!form.userId || readOnly} onClick={() => form.userId && void loadDefaults(form.userId, form.endDate)}>
              <Zap aria-hidden />
              Bilgileri Al
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-border px-2 py-1.5 text-sm">
            <span>Cari Fiş Tarihi :</span>
            <Input type="date" className="h-8 w-40" value={form.ledgerDate} onChange={(e) => set({ ledgerDate: e.target.value })} aria-label="Cari Fiş Tarihi" />
            <span className="ml-1">Muhasebeleştirme Tarihi :</span>
            <Input type="date" className="h-8 w-40" value={form.accountingDate} onChange={(e) => set({ accountingDate: e.target.value })} aria-label="Muhasebeleştirme Tarihi" />
            <span className="ml-1">MUHSGK Beyan Dönemi :</span>
            <select className={cn(selectClass, "h-8 w-48")} value={form.muhsgkPeriod} onChange={(e) => set({ muhsgkPeriod: e.target.value as MuhsgkPeriod })} aria-label="MUHSGK Beyan Dönemi">
              {(Object.keys(MUHSGK_PERIODS) as MuhsgkPeriod[]).map((key) => (
                <option key={key} value={key}>{MUHSGK_PERIODS[key]}</option>
              ))}
            </select>
            <label className="ml-1 flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-teal-600" checked={form.includeInMuhsgk} onChange={(e) => set({ includeInMuhsgk: e.target.checked })} />
              MUHSGK Dahil Edilsin
            </label>
          </div>
        </fieldset>

        <div className="grid gap-2 md:grid-cols-2">
          {/* Kutu yok: ödenecek olan çıkış kodundan (yoksa hizmet süresinden) gelir; diğeri bilgi olarak kilitli */}
          <fieldset className={cn("flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 px-3 pt-1 pb-3", !form.includeNotice && "opacity-60")}>
            <legend className="flex items-center gap-2 px-1 text-sm">
              İhbar tazminatı
              {preview && <span className="text-xs text-muted-foreground">({preview.entitledNoticeDays} gün)</span>}
              {payBadge(form.includeNotice)}
            </legend>
            <div className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto_auto] items-center gap-1 md:grid-cols-[9rem_1fr_auto_auto]">
              <span className="text-sm md:text-right">İhbar tazminatı</span>
              {out(show(notice.gross), "İhbar tazminatı tutarı")}
              <span />
              <span />
              <span className="text-sm md:text-right">Gelir Vergisi</span>
              {out(show(notice.tax), "İhbar gelir vergisi")}
              <span />
              <span />
              <span className="text-sm md:text-right">Asgari Ücret GV İst.</span>
              {out(show(notice.taxEx), "İhbar asgari ücret GV istisnası")}
              <span />
              <span />
              <span className="text-sm md:text-right">Damga Vergisi</span>
              {out(show(notice.stamp), "İhbar damga vergisi")}
              {percent("İhbar damga vergisi")}
              <span className="text-sm md:text-right">Asgari Ücret DV İst.</span>
              {out(show(notice.stampEx), "İhbar asgari ücret DV istisnası")}
              <span />
              <span />
              <span className="text-sm md:text-right font-semibold">{form.includeNotice ? "Net Ödenen" : "Net (bilgi)"}</span>
              {out(show(notice.net), "İhbar net", true)}
              <span />
              <span />
            </div>
          </fieldset>

          <fieldset className={cn("flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 px-3 pt-1 pb-3", !form.includeSeverance && "opacity-60")}>
            <legend className="flex items-center gap-2 px-1 text-sm">
              Kıdem tazminatı
              {preview && !preview.entitledSeverance && <span className="text-xs text-destructive">(1 yıl dolmadı)</span>}
              {payBadge(form.includeSeverance)}
            </legend>
            <div className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto_auto] items-center gap-1 md:grid-cols-[9rem_1fr_auto_auto]">
              <span className="text-sm md:text-right">Hesaplanacak Ücret</span>
              {out(show(severance.base), "Kıdem hesaplanacak ücret")}
              <span className="col-span-2 text-xs text-muted-foreground">
                {preview && Number(preview.dressedWage) > Number(preview.ceiling) ? `tavan ${formatAmount(preview.ceiling)}` : ""}
              </span>
              <span className="text-sm md:text-right">Kıdem tazminatı</span>
              {out(show(severance.gross), "Kıdem tazminatı tutarı")}
              <span />
              <span />
              <span className="text-sm md:text-right">Damga Vergisi</span>
              {out(show(severance.stamp), "Kıdem damga vergisi")}
              {percent("Kıdem damga vergisi")}
              <span className="text-sm md:text-right">Asgari Ücret DV İst.</span>
              {out(show(severance.stampEx), "Kıdem asgari ücret DV istisnası")}
              <span />
              <span />
              <span className="text-sm md:text-right font-semibold">{form.includeSeverance ? "Net Ödenen" : "Net (bilgi)"}</span>
              {out(show(severance.net), "Kıdem net", true)}
              <span />
              <span />
            </div>
          </fieldset>
        </div>

        {preview && altPreview && altInput && wages?.demo && (
          <section className="flex flex-col gap-2 rounded-md border border-border p-3 text-sm">
            <div className="font-semibold">Ücret kartı / demo maaş karşılaştırması</div>
            <p className="text-xs text-muted-foreground">
              İki hesap da resmidir: vergi ve damga kesilmiş tutarlar. Demo maaşa göre hesap, maaş farkının her ay bordroya ek ödeme olarak
              girdiği durumu gösterir. Fişe yalnız seçili sütun yazılır; fark ayrıca bir yere yazılmaz.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[32rem] text-right tabular-nums">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="py-1 text-left font-medium" />
                    {(["CARD", "DEMO"] as const).map((key) => (
                      <th key={key} className={cn("px-2 py-1 font-medium", form.wageSource === key && "text-foreground")}>
                        {key === "CARD" ? "Ücret kartına göre" : "Demo maaşa göre (net + ek ödeme)"}
                        {form.wageSource === key && <span className="ml-1 rounded bg-primary/10 px-1 text-[10px] text-primary">Fişe yazılan</span>}
                      </th>
                    ))}
                    <th className="px-2 py-1 font-medium">Fark</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const card = form.wageSource === "CARD" ? preview : altPreview;
                    const demo = form.wageSource === "DEMO" ? preview : altPreview;
                    const taxes = (p: SeverancePreview) => Number(p.noticeIncomeTax) + Number(p.noticeStampTax) + Number(p.severanceStampTax);
                    const rows: [string, (p: SeverancePreview) => number, boolean?][] = [
                      ["Aylık brüt", (p) => Number(p.localGross)],
                      ["İhbar net", (p) => Number(p.noticeNet)],
                      ["Kıdem net", (p) => Number(p.severanceNet)],
                      ["Kesilen vergi (GV + DV)", taxes],
                      ["Toplam net", (p) => Number(p.totalNet), true],
                    ];
                    return rows.map(([label, value, bold]) => (
                      <tr key={label} className={cn("border-b border-border/60 last:border-0", bold && "font-semibold")}>
                        <td className="py-1 text-left">{label}</td>
                        <td className="px-2 py-1">{formatAmount(value(card).toFixed(2))}</td>
                        <td className="px-2 py-1">{formatAmount(value(demo).toFixed(2))}</td>
                        <td className="px-2 py-1">{formatAmount((value(demo) - value(card)).toFixed(2))}</td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {others.length > 0 && !readOnly && (
          <Notice tone="info">
            Bu kişiye daha önce kıdem-ihbar fişi açılmış:{" "}
            {others.map((e, i) => (
              <span key={e.id}>
                {i > 0 && ", "}
                <Link href={`/bordrolama/kidem-ihbar/${e.id}?incele=1`} className="underline">
                  {e.endDate.split("-").reverse().join(".")} çıkışlı, net {formatAmount(e.totalNet)} TL
                </Link>
              </span>
            ))}
            . Aynı çıkış için ikinci fiş açılamaz; düzeltme gerekiyorsa o fişi değiştirin.
          </Notice>
        )}
        {taxWarn && !readOnly && <Notice tone="error">{taxWarn}</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        {row && (
          <p className="text-xs text-muted-foreground">
            Ekleyen: {row.createdBy ?? "—"} · Son değiştiren: {row.updatedBy ?? "—"}
          </p>
        )}
      </div>

      <PayrollActionBar>
        {!readOnly && (
          <>
            <Button type="submit" disabled={busy}>
              <Save aria-hidden />
              Kaydet
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void save(true)}>
              <Printer aria-hidden />
              Kaydet &amp; Yazdır
            </Button>
          </>
        )}
        <Button type="button" variant="secondary" onClick={() => router.push("/bordrolama/kidem-ihbar")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>
      {confirmDialog}
    </form>
  );
}

/**
 * İhbarın gelir vergisi kümülatif matraha göre dilimlenir. Matrah çıkış ayının bordrosundan
 * gelmediyse o ayın maaşı dahil değildir; ihbar düşük dilimden vergilenip eksik vergi kesilebilir.
 */
function taxBaseWarning(d: { taxBaseMonth: number | null; exitMonth: number }): string | null {
  if (d.taxBaseMonth === d.exitMonth) return null;
  const exit = MONTH_NAMES[d.exitMonth - 1];
  const from = d.taxBaseMonth
    ? `${MONTH_NAMES[d.taxBaseMonth - 1]} bordrosundan geldi`
    : "bu yıl bordro olmadığı için ücret kartındaki devirden geldi";
  return `Çıkış ayının (${exit}) bordrosu henüz hesaplanmamış. Kümülatif G.V. matrahı ${from}; ${exit} maaşı dahil değil, ihbarın gelir vergisi eksik çıkabilir. Önce ${exit} bordrosunu hesaplayıp bu fişi yeniden açın ya da "Bilgileri Al"a basın; matrahı elle de düzeltebilirsiniz.`;
}
