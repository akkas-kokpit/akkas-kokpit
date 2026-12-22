"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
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
  MUHSGK_PERIODS,
  parseAmount,
  personName,
  previewSeverance,
  updateSeverance,
  type MuhsgkPeriod,
  type PayrollPerson,
  type Severance,
  type SeveranceCalcInput,
  type SeverancePreview,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { openPrintWindow, printSeveranceSlip } from "./kidem-ihbar-print";
import { FormRow, Lookup } from "./lookup-field";
import { errorText, Notice, PayrollActionBar, PayrollHeader, selectClass } from "./payroll-shared";

type Form = {
  userId: number | null;
  startDate: string;
  endDate: string;
  monthlyGross: string;
  otherPayments: string;
  cumulativeTaxBase: string;
  unpaidLeaveDays: string;
  extraDays: string;
  includeNotice: boolean;
  includeSeverance: boolean;
  ledgerDate: string;
  accountingDate: string;
  muhsgkPeriod: MuhsgkPeriod;
  includeInMuhsgk: boolean;
};

const DAYS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
const weekday = (iso: string) => (iso ? DAYS[new Date(`${iso}T12:00:00`).getDay()] : "");
const show = (value: string | undefined, on = true) => formatAmount(on && value ? value : "0");

function empty(): Form {
  return {
    userId: null,
    startDate: today(),
    endDate: today(),
    monthlyGross: "0,00",
    otherPayments: "0,00",
    cumulativeTaxBase: "0,00",
    unpaidLeaveDays: "0",
    extraDays: "0",
    includeNotice: false,
    includeSeverance: false,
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
    otherPayments: formatAmount(row.otherPayments),
    cumulativeTaxBase: formatAmount(row.cumulativeTaxBase),
    unpaidLeaveDays: String(row.unpaidLeaveDays),
    extraDays: String(row.extraDays),
    includeNotice: row.includeNotice,
    includeSeverance: row.includeSeverance,
    ledgerDate: row.ledgerDate ?? "",
    accountingDate: row.accountingDate ?? "",
    muhsgkPeriod: row.muhsgkPeriod,
    includeInMuhsgk: row.includeInMuhsgk,
  };
}

/** Formdan hesap girdisi; tutar ya da gün geçersizse null */
function calcInput(form: Form): SeveranceCalcInput | null {
  const gross = parseAmount(form.monthlyGross || "0");
  const other = parseAmount(form.otherPayments || "0");
  const base = parseAmount(form.cumulativeTaxBase || "0");
  const unpaid = Number(form.unpaidLeaveDays || "0");
  const extra = Number(form.extraDays || "0");
  if (gross === null || other === null || base === null || !form.startDate || !form.endDate) return null;
  if (!Number.isInteger(unpaid) || !Number.isInteger(extra) || unpaid < 0 || extra < 0) return null;
  return {
    startDate: form.startDate,
    endDate: form.endDate,
    monthlyGross: gross,
    otherPayments: other,
    cumulativeTaxBase: base,
    unpaidLeaveDays: unpaid,
    extraDays: extra,
    includeNotice: form.includeNotice,
    includeSeverance: form.includeSeverance,
  };
}

/** Kıdem-İhbar Hesapla (DİA PER1031): Ekle / Değiştir / İncele */
export function KidemIhbarFisiScreen() {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const search = useSearchParams();
  const id = params.id && params.id !== "yeni" ? Number(params.id) : null;
  const readOnly = search.get("incele") === "1";

  const [form, setForm] = useState<Form | null>(id ? null : empty());
  const [row, setRow] = useState<Severance | null>(null);
  const [people, setPeople] = useState<PayrollPerson[]>([]);
  const [companyId, setCompanyId] = useState("all");
  const [preview, setPreview] = useState<SeverancePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchWageCards()
      .then((cards) => setPeople(cards.map((card) => card.person)))
      .catch((err) => setError(errorText(err)));
    if (id) {
      fetchSeverance(id)
        .then((data) => {
          setRow(data);
          setForm(fromRow(data));
        })
        .catch((err) => setError(errorText(err, "Fiş bulunamadı.")));
    }
  }, [id]);

  // Alanlar değiştikçe hesap (kaydetmez)
  const input = form ? calcInput(form) : null;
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

  /** Bilgileri Al: kişinin kartlarından tarih, ücret, matrah ve ücretsiz izin */
  async function loadDefaults(userId: number, useEndDate: boolean) {
    try {
      const d = await fetchSeveranceDefaults(userId, useEndDate ? form?.endDate : undefined);
      set({
        userId,
        startDate: d.startDate ?? form?.startDate ?? today(),
        endDate: d.endDate,
        monthlyGross: formatAmount(d.monthlyGross ?? "0"),
        otherPayments: formatAmount(d.otherPayments),
        cumulativeTaxBase: formatAmount(d.cumulativeTaxBase),
        unpaidLeaveDays: String(d.unpaidLeaveDays),
        ...(d.rights ? { includeSeverance: d.rights.severance, includeNotice: d.rights.notice } : {}),
      });
      setHint(
        [
          d.exitCode ? `SGK çıkış kodu ${d.exitCode}${d.rights ? "; kıdem/ihbar hakkı buna göre işaretlendi" : ""}.` : "Personel Kartı'nda çıkış kodu yok; kıdem ve ihbar hakkını siz işaretleyin.",
          !d.person.leaveDate ? "Kişinin işten ayrılış tarihi girilmemiş." : null,
          !d.monthlyGross ? "Ücret kartı yok; aylık brüt ücreti girin." : null,
          d.otherPaymentTitles.length ? `Diğer ödemeler: ${d.otherPaymentTitles.join(", ")}.` : null,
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
    if (!calc) return setError("Tutar ve günleri kontrol edin (ör. 36.000,00).");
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
        if (!printSeveranceSlip(slip, win)) window.alert("Fiş kaydedildi ama yazdırma penceresi açılamadı; listeden Yazdır ile yazdırın.");
      }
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

  const amountField = (key: "monthlyGross" | "otherPayments" | "cumulativeTaxBase", label: string) => (
    <Input
      className="h-8 w-36 text-right tabular-nums"
      inputMode="decimal"
      aria-label={label}
      value={form[key]}
      onChange={(e) => set({ [key]: e.target.value } as Partial<Form>)}
      onBlur={() => {
        const parsed = parseAmount(form[key] || "0");
        if (parsed) set({ [key]: formatAmount(parsed) } as Partial<Form>);
      }}
    />
  );
  const dayField = (key: "unpaidLeaveDays" | "extraDays", label: string) => (
    <Input
      className="h-8 w-24 text-right tabular-nums"
      inputMode="numeric"
      aria-label={label}
      value={form[key]}
      onChange={(e) => set({ [key]: e.target.value.replace(/\D/g, "") } as Partial<Form>)}
    />
  );
  const readonlyAmount = (value: string, label: string, strong = false) => (
    <Input className={cn("h-8 w-44 bg-muted/50 text-right tabular-nums", strong && "font-semibold")} readOnly tabIndex={-1} value={value} aria-label={label} />
  );
  const label = "md:w-40";

  return (
    <form onSubmit={submit} className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        back={{ href: "/bordrolama/kidem-ihbar", label: "Kıdem, İhbar Tazminatı Fişleri" }}
        title="Kıdem-İhbar Hesapla"
        description={readOnly ? "İnceleme: fiş değiştirilemez." : "Sicil no seçince bilgiler kartlardan gelir; değerler değiştirilebilir. Hesap Bordro Hesaplama ile aynı."}
      />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 pt-2">
        <div className="flex items-center gap-2 text-sm">
          <span className="font-medium">Firma</span>
          <select className={cn(selectClass, "h-8 w-56")} value={companyId} onChange={(e) => setCompanyId(e.target.value)} disabled={readOnly}>
            <option value="all">GENEL</option>
            <option value="0">Firmasız</option>
            {companies.map(([cid, name]) => (
              <option key={cid} value={cid}>{name}</option>
            ))}
          </select>
        </div>

        <fieldset className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-4" disabled={readOnly}>
          <legend className="px-1 text-sm">
            Personel Kart Bilgileri
            {readOnly && <span className="ml-2 text-xs text-muted-foreground">(inceleme)</span>}
          </legend>

          <FormRow label="Sicil No" labelClass={label}>
            <Lookup
              label="Personel"
              code={person?.sicilNo ?? ""}
              name={person ? personName(person) : ""}
              items={choices.map((p) => ({ key: p.id, code: p.sicilNo, name: personName(p), hint: p.leaveDate ? `çıkış ${p.leaveDate.split("-").reverse().join(".")}` : (p.company ?? "") }))}
              onPick={(key) => void loadDefaults(Number(key), false)}
              disabled={readOnly}
            />
          </FormRow>
          <FormRow label="Görevi" labelClass={label}>
            <Input className="h-8 flex-1 bg-muted/50" readOnly tabIndex={-1} value={person?.jobTitle ?? ""} aria-label="Görevi" />
          </FormRow>
          <FormRow label="İşe Başlama Tarihi" labelClass={label}>
            <Input type="date" className="h-8 w-40" value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} aria-label="İşe Başlama Tarihi" required />
            <span className="w-8 text-xs text-muted-foreground">{weekday(form.startDate)}</span>
            <span className="ml-auto text-sm">İşten Ayrılış Tarihi</span>
            <Input type="date" className="h-8 w-40" value={form.endDate} onChange={(e) => set({ endDate: e.target.value })} aria-label="İşten Ayrılış Tarihi" required />
            <span className="w-8 text-xs text-muted-foreground">{weekday(form.endDate)}</span>
          </FormRow>
          <FormRow label="Çalışma Süresi" labelClass={label}>
            <div className={cn("min-h-8 flex-1 rounded-md border border-border bg-muted/50 px-2 py-1.5 text-sm font-semibold", previewError && "text-destructive")}>
              {previewError ?? preview?.summary ?? ""}
            </div>
          </FormRow>
          <FormRow label="Aylık Brüt Ücret" labelClass={label}>
            {amountField("monthlyGross", "Aylık Brüt Ücret")}
            <span className="ml-2 text-sm">Diğer Ödemeler</span>
            {amountField("otherPayments", "Diğer Ödemeler")}
            <span className="ml-2 text-sm">Kümülatif G.V. Matrahı</span>
            {amountField("cumulativeTaxBase", "Kümülatif G.V. Matrahı")}
          </FormRow>
          <FormRow label="Ücretsiz İzin Gün" labelClass={label}>
            {dayField("unpaidLeaveDays", "Ücretsiz İzin Gün")}
            <span className="ml-2 text-sm">+ Gün Sayısı</span>
            {dayField("extraDays", "Gün Sayısı")}
            <Button type="button" size="sm" className="ml-auto" disabled={!form.userId || readOnly} onClick={() => form.userId && void loadDefaults(form.userId, true)}>
              <Zap aria-hidden />
              Bilgileri Al
            </Button>
          </FormRow>
          {hint && !readOnly && <p className="text-xs text-muted-foreground md:pl-40">{hint}</p>}

          <div className="mt-1 flex flex-col gap-2 rounded-md border border-border p-3">
            <span className="text-sm">Cari Fiş Tarihi ve Muhasebeleştirme Tarihi</span>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>Cari Fiş Tarihi</span>
              <Input type="date" className="h-8 w-40" value={form.ledgerDate} onChange={(e) => set({ ledgerDate: e.target.value })} aria-label="Cari Fiş Tarihi" />
              <span className="ml-2">Muhasebeleştirme Tarihi</span>
              <Input type="date" className="h-8 w-40" value={form.accountingDate} onChange={(e) => set({ accountingDate: e.target.value })} aria-label="Muhasebeleştirme Tarihi" />
              <span className="ml-2">MUHSGK Beyan Dönemi</span>
              <select className={cn(selectClass, "h-8 w-48")} value={form.muhsgkPeriod} onChange={(e) => set({ muhsgkPeriod: e.target.value as MuhsgkPeriod })} aria-label="MUHSGK Beyan Dönemi">
                {(Object.keys(MUHSGK_PERIODS) as MuhsgkPeriod[]).map((key) => (
                  <option key={key} value={key}>{MUHSGK_PERIODS[key]}</option>
                ))}
              </select>
              <label className="ml-2 flex items-center gap-2">
                <input type="checkbox" className="size-4 accent-teal-600" checked={form.includeInMuhsgk} onChange={(e) => set({ includeInMuhsgk: e.target.checked })} />
                MUHSGK Dahil Edilsin
              </label>
            </div>
          </div>
        </fieldset>

        <div className="grid gap-3 md:grid-cols-2">
          <fieldset className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-4" disabled={readOnly}>
            <legend className="flex items-center gap-2 px-1 text-sm">
              <input type="checkbox" className="size-4 accent-teal-600" checked={form.includeNotice} onChange={(e) => set({ includeNotice: e.target.checked })} aria-label="İhbar tazminatı" />
              İhbar tazminatı
              {preview && <span className="text-xs text-muted-foreground">({preview.noticeDays || preview.noticeWeeks * 7 || 0} gün)</span>}
            </legend>
            <FormRow label="İhbar tazminatı" labelClass="md:w-32">{readonlyAmount(show(preview?.noticeGross, form.includeNotice), "İhbar tazminatı")}</FormRow>
            <FormRow label="Gelir Vergisi" labelClass="md:w-32">{readonlyAmount(show(preview?.noticeIncomeTax, form.includeNotice), "İhbar gelir vergisi")}</FormRow>
            <FormRow label="Damga Vergisi" labelClass="md:w-32">
              {readonlyAmount(show(preview?.noticeStampTax, form.includeNotice), "İhbar damga vergisi")}
              <span className="text-xs text-muted-foreground">% 0,7590</span>
            </FormRow>
            <FormRow label="Net Ödenen" labelClass="md:w-32">{readonlyAmount(show(preview?.noticeNet, form.includeNotice), "İhbar net ödenen", true)}</FormRow>
          </fieldset>

          <fieldset className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-4" disabled={readOnly}>
            <legend className="flex items-center gap-2 px-1 text-sm">
              <input type="checkbox" className="size-4 accent-teal-600" checked={form.includeSeverance} onChange={(e) => set({ includeSeverance: e.target.checked })} aria-label="Kıdem tazminatı" />
              Kıdem tazminatı
              {preview && !preview.severanceEligible && <span className="text-xs text-destructive">(1 yıl dolmadı)</span>}
            </legend>
            <FormRow label="Hesaplanacak Ücret" labelClass="md:w-32">
              {readonlyAmount(show(preview?.severanceBase, form.includeSeverance), "Kıdem hesaplanacak ücret")}
              {preview && form.includeSeverance && Number(preview.dressedWage) > Number(preview.ceiling) && (
                <span className="text-xs text-muted-foreground">tavan {formatAmount(preview.ceiling)}</span>
              )}
            </FormRow>
            <FormRow label="Kıdem tazminatı" labelClass="md:w-32">{readonlyAmount(show(preview?.severanceGross, form.includeSeverance), "Kıdem tazminatı")}</FormRow>
            <FormRow label="Damga Vergisi" labelClass="md:w-32">
              {readonlyAmount(show(preview?.severanceStampTax, form.includeSeverance), "Kıdem damga vergisi")}
              <span className="text-xs text-muted-foreground">% 0,7590</span>
            </FormRow>
            <FormRow label="Net Ödenen" labelClass="md:w-32">{readonlyAmount(show(preview?.severanceNet, form.includeSeverance), "Kıdem net ödenen", true)}</FormRow>
          </fieldset>
        </div>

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
    </form>
  );
}
