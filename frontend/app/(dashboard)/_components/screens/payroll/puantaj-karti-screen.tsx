"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Calculator, CopyPlus, FileDown, Plus, Save, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  fetchTimesheetCard,
  formatAmount,
  formatMinutes,
  MISSING_DAY_REASONS,
  PAYMENT_METHOD_LABELS,
  parseAmount,
  periodLabel,
  personName,
  previewTimesheet,
  setTimesheetsApproved,
  updateTimesheet,
  type AdjustmentKind,
  type PaymentMethod,
  type SlipPreview,
  type TimesheetCard,
  type TimesheetInput,
  FIS_CATEGORY_LABELS,
  fetchSlipDetails,
} from "@/lib/payroll";
import { bordroGaps } from "./workplace-panel";
import { cn } from "@/lib/utils";

import { errorText, Notice, PayrollActionBar, PayrollHeader, selectClass } from "./payroll-shared";
import { useConfirm } from "../../use-confirm";

/* ------------------------------------------------------------------------ */
/* Form durumu                                                                */
/* ------------------------------------------------------------------------ */

type DayKey =
  | "workedDays"
  | "weekendDays"
  | "holidayDays"
  | "annualLeaveDays"
  | "paidLeaveDays"
  | "childCareLeaveDays"
  | "unpaidLeaveDays"
  | "sickDays"
  | "absentDays"
  | "employerPaidSickDays"
  | "outOfEmploymentDays"
  | "holidayWorkDays"
  | "shortWorkDays"
  | "remoteWorkDays";

/** Ekranda saat olarak girilen, veritabanında dakika tutulan alanlar */
type HourKey = "weekendWorkMinutes" | "nightWorkMinutes" | "overtimeMinutes" | "overtime2Minutes";

type AdjustmentDraft = { key: string; id?: number | null; kind: AdjustmentKind; title: string; amount: string; note: string; recurringId?: number | null };

type Form = {
  wage: string;
  method: PaymentMethod;
  days: Record<DayKey, string>;
  hours: Record<HourKey, string>;
  lateDeductionMinutes: string;
  premiumOverride: string;
  missingDayReason: string;
  healthInsurance: string;
  costCenter: string;
  projectCode: string;
  authCode: string;
  note: string;
  adjustments: AdjustmentDraft[];
};

const text = (value: number) => String(value).replace(".", ",");
const num = (raw: string) => {
  const trimmed = raw.trim();
  // "1.234,5" ya da "6,5" → virgül ondalık; "6.5" → nokta ondalık
  const normalized = trimmed.includes(",") ? trimmed.replace(/\./g, "").replace(",", ".") : trimmed;
  const value = Number(normalized || "0");
  return Number.isFinite(value) && value >= 0 ? value : NaN;
};
const hoursText = (minutes: number) => text(Math.round((minutes / 60) * 100) / 100);
let draftKey = 0;

function formFrom(card: TimesheetCard): Form {
  const t = card.timesheet;
  const method = t.paymentMethod ?? card.wageCard?.paymentMethod ?? "GROSS";
  const wage =
    t.wageAmount ??
    (method === "NET" ? card.wageCard?.monthlyNet : card.wageCard?.monthlyGross) ??
    "0";
  return {
    wage: formatAmount(wage),
    method,
    days: {
      workedDays: text(t.workedDays),
      weekendDays: text(t.weekendDays),
      holidayDays: text(t.holidayDays),
      annualLeaveDays: text(t.annualLeaveDays),
      paidLeaveDays: text(t.paidLeaveDays),
      childCareLeaveDays: text(t.childCareLeaveDays ?? 0),
      unpaidLeaveDays: text(t.unpaidLeaveDays),
      sickDays: text(t.sickDays),
      absentDays: text(t.absentDays),
      employerPaidSickDays: text(t.employerPaidSickDays),
      outOfEmploymentDays: text(t.outOfEmploymentDays),
      holidayWorkDays: text(t.holidayWorkDays),
      shortWorkDays: text(t.shortWorkDays),
      remoteWorkDays: text(t.remoteWorkDays),
    },
    hours: {
      weekendWorkMinutes: hoursText(t.weekendWorkMinutes),
      nightWorkMinutes: hoursText(t.nightWorkMinutes),
      overtimeMinutes: hoursText(t.overtimeMinutes),
      overtime2Minutes: hoursText(t.overtime2Minutes),
    },
    lateDeductionMinutes: String(t.lateDeductionMinutes),
    premiumOverride: "",
    missingDayReason: t.missingDayReason ?? "",
    healthInsurance: Number(t.employerHealthInsurance) ? formatAmount(t.employerHealthInsurance) : "",
    costCenter: t.costCenter ?? "",
    projectCode: t.projectCode ?? "",
    authCode: t.authCode ?? "",
    note: t.note ?? "",
    adjustments: card.adjustments.map((item) => ({
      key: `a${draftKey++}`,
      id: item.id,
      kind: item.kind,
      title: item.title,
      amount: formatAmount(item.amount),
      note: item.note ?? "",
      recurringId: item.recurringId,
    })),
  };
}

/** Prim (sigorta) günü önerisi: backend'deki kuralın aynısı */
function suggestedPremiumDays(form: Form, monthDays: number) {
  const out = num(form.days.outOfEmploymentDays);
  const employed = monthDays - out;
  const base = employed >= monthDays ? 30 : Math.min(30, employed);
  const missing = Math.round(num(form.days.sickDays) + num(form.days.unpaidLeaveDays) + num(form.days.absentDays));
  return Math.max(0, base - missing);
}

/** Formu API gövdesine çevirir; hatalıysa mesaj döner */
function toInput(form: Form): TimesheetInput | string {
  const wageAmount = parseAmount(form.wage);
  if (!wageAmount || Number(wageAmount) <= 0) return "Maaş geçerli bir tutar olmalı.";
  const days = Object.fromEntries(Object.entries(form.days).map(([key, raw]) => [key, num(raw)])) as Record<DayKey, number>;
  const hours = Object.fromEntries(
    Object.entries(form.hours).map(([key, raw]) => [key, Math.round(num(raw) * 60)]),
  ) as Record<HourKey, number>;
  if ([...Object.values(days), ...Object.values(hours)].some((value) => Number.isNaN(value))) {
    return "Gün ve saatlerden biri geçersiz. 0 ya da daha büyük sayı yazın.";
  }
  if (days.childCareLeaveDays > days.paidLeaveDays) return "Engelli çocuk izni, diğer ücretli izin gününden fazla olamaz (onun içinden sayılır).";
  const late = Number(form.lateDeductionMinutes || "0");
  if (!Number.isInteger(late) || late < 0) return "Geç kalma kesintisi dakika olarak tam sayı olmalı.";
  const premium = form.premiumOverride.trim() ? Number(form.premiumOverride) : undefined;
  if (premium !== undefined && (!Number.isInteger(premium) || premium < 0 || premium > 30)) {
    return "Sigorta günü 0 ile 30 arasında tam sayı olmalı.";
  }
  const employerHealthInsurance = form.healthInsurance.trim() ? parseAmount(form.healthInsurance) : "0";
  if (!employerHealthInsurance) return "İşveren sağlık sigortası geçerli bir tutar olmalı.";
  const adjustments = [];
  for (const line of form.adjustments) {
    if (!line.title.trim() && !line.amount.trim()) continue;
    const amount = parseAmount(line.amount);
    if (!line.title.trim()) return "Ek kazanç / kesinti satırlarında kalem adı boş olamaz.";
    if (!amount || Number(amount) <= 0) return `"${line.title}" için tutar geçerli değil.`;
    adjustments.push({ id: line.id ?? null, kind: line.kind, title: line.title.trim(), amount, note: line.note.trim() || null, recurringId: line.recurringId ?? null });
  }
  return {
    wageAmount,
    paymentMethod: form.method,
    ...days,
    ...hours,
    lateDeductionMinutes: late,
    premiumDays: premium,
    missingDayReason: form.missingDayReason || null,
    employerHealthInsurance,
    costCenter: form.costCenter.trim() || null,
    projectCode: form.projectCode.trim() || null,
    authCode: form.authCode.trim() || null,
    note: form.note.trim() || null,
    adjustments,
  };
}

/* ------------------------------------------------------------------------ */
/* Küçük parçalar                                                             */
/* ------------------------------------------------------------------------ */

function Box({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card p-4", className)}>
      {title && <h2 className="mb-3 text-sm font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1 text-xs text-muted-foreground", className)}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function ReadOnly({ value, className }: { value: ReactNode; className?: string }) {
  return (
    <div className={cn("flex h-8 items-center truncate rounded-lg border border-input bg-muted/50 px-2.5 text-sm text-foreground", className)}>
      {value || <span className="text-muted-foreground">—</span>}
    </div>
  );
}

function NumberInput({
  value,
  onChange,
  disabled,
  className,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  label: string;
}) {
  return (
    <Input
      inputMode="decimal"
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={cn("h-8 text-right tabular-nums", className)}
    />
  );
}

const money = (value: number | null) => (value === null ? "—" : formatAmount(String(Math.round(value * 100) / 100)));

/* ------------------------------------------------------------------------ */
/* Ekran                                                                      */
/* ------------------------------------------------------------------------ */

type Tab = "A" | "B" | "C" | "D" | "E";

const TABS: { key: Tab; label: string }[] = [
  { key: "A", label: "Çalışma Bilgileri" },
  { key: "B", label: "Diğer Ek Kazançlar" },
  { key: "C", label: "Diğer Kesintiler" },
  { key: "D", label: "Sosyal Yardımlar" },
  { key: "E", label: "Diğer" },
];

/** Puantaj Kartı: Personel Puantaj Listesi'nde satıra çift tıklayınca açılır */

/** Katsayı yazısı: 1.5 → "1,5" */
const factorText = (value: number) => String(Math.round(value * 100) / 100).replace(".", ",");

export function PuantajKartiScreen() {
  const [confirmDialog, ask] = useConfirm();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = Number(params.id);
  const [card, setCard] = useState<TimesheetCard | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [tab, setTab] = useState<Tab>("A");
  const [preview, setPreview] = useState<SlipPreview | null>(null);
  const [previewStale, setPreviewStale] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [inspect, setInspect] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchTimesheetCard(id);
      setCard(data);
      setForm(formFrom(data));
      setPreview(null);
      setDirty(false);
      setError(null);
    } catch (err) {
      setError(errorText(err, "Puantaj kartı açılamadı."));
    }
  }, [id]);

  useEffect(() => {
    // "İncele" ile açıldıysa yalnız görüntüleme
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInspect(new URLSearchParams(window.location.search).get("incele") === "1");
    void load();
  }, [load]);

  const update = (change: (form: Form) => Form) => {
    setForm((current) => (current ? change(current) : current));
    setDirty(true);
    setPreviewStale(true);
  };

  const readOnly = inspect || card?.timesheet.periodStatus === "CLOSED";
  const t = card?.timesheet;

  // Tutar sütunları için aylık brüt karşılığı
  const shown = preview ?? card?.slip ?? null;
  const monthlyGross = useMemo(() => {
    if (!form) return null;
    if (form.method === "GROSS") {
      const value = Number(parseAmount(form.wage) ?? NaN);
      return Number.isFinite(value) ? value : null;
    }
    return shown && shown.paymentMethod === "NET" ? Number(shown.monthlyGross) : null;
  }, [form, shown]);
  const rates = card?.rates ?? { monthDays: 30, overtime1: 1.5, overtime2: 1.25, night: 1.5, weekend: 2.5, holiday: 2 };
  const daily = monthlyGross === null ? null : monthlyGross / rates.monthDays;
  const hourly = monthlyGross === null || !card ? null : monthlyGross / card.monthlyHours;

  if (error && !card) {
    return (
      <div className="flex flex-col gap-3">
        <Notice tone="error">{error}</Notice>
        <Link href="/bordrolama/puantaj" className="text-sm underline">Personel Puantaj Listesi&apos;ne dön</Link>
      </div>
    );
  }
  if (!card || !form || !t) return <p className="p-6 text-sm text-muted-foreground">Yükleniyor…</p>;

  const dailyHours = card.dailyHours;
  const dayValue = (key: DayKey) => num(form.days[key]);
  const hourValue = (key: HourKey) => num(form.hours[key]);
  const suggested = suggestedPremiumDays(form, card.monthDays);
  const premiumDays = form.premiumOverride.trim() ? Number(form.premiumOverride) : suggested;
  const setDay = (key: DayKey) => (value: string) => update((f) => ({ ...f, days: { ...f.days, [key]: value } }));
  const setHour = (key: HourKey) => (value: string) => update((f) => ({ ...f, hours: { ...f.hours, [key]: value } }));
  const pay = (count: number, perUnit: number | null, rate = 1) =>
    perUnit === null || Number.isNaN(count) ? null : count * perUnit * rate;

  const normalRows: { key: DayKey; label: string; paid: boolean }[] = [
    { key: "workedDays", label: "Normal Çalışma", paid: true },
    { key: "weekendDays", label: "Hafta Sonu", paid: true },
    { key: "holidayDays", label: "Resmi Tatil", paid: true },
    { key: "annualLeaveDays", label: "Ücretli İzin (Yıllık)", paid: true },
    { key: "unpaidLeaveDays", label: "Ücretsiz İzin", paid: false },
    { key: "sickDays", label: "Doktor Raporu", paid: false },
  ];
  const normalTotal = normalRows.reduce((sum, row) => sum + (row.paid ? (pay(dayValue(row.key), daily) ?? 0) : 0), 0);

  const extraRows: { label: string; dayKey?: DayKey; hourKey?: HourKey; rate: number; rateText: string; amount: number | null; dayText?: string; hourText?: string }[] = [
    {
      label: "Resmi Tatil Mesaisi",
      dayKey: "holidayWorkDays",
      rate: rates.holiday - 1,
      rateText: `×${factorText(rates.holiday)}`,
      hourText: text(Math.round(dayValue("holidayWorkDays") * dailyHours * 100) / 100),
      amount: pay(dayValue("holidayWorkDays"), daily, rates.holiday - 1),
    },
    {
      label: "Hafta Sonu Mesaisi",
      hourKey: "weekendWorkMinutes",
      rate: rates.weekend - 1,
      rateText: `×${factorText(rates.weekend)}`,
      dayText: text(Math.round((hourValue("weekendWorkMinutes") / dailyHours) * 100) / 100),
      amount: pay(hourValue("weekendWorkMinutes"), hourly, rates.weekend - 1),
    },
    { label: "Gece Mesaisi", hourKey: "nightWorkMinutes", rate: rates.night, rateText: `×${factorText(rates.night)}`, amount: pay(hourValue("nightWorkMinutes"), hourly, rates.night) },
    { label: "Fazla Mesai 1", hourKey: "overtimeMinutes", rate: rates.overtime1, rateText: `×${factorText(rates.overtime1)}`, amount: pay(hourValue("overtimeMinutes"), hourly, rates.overtime1) },
    { label: "Fazla Mesai 2", hourKey: "overtime2Minutes", rate: rates.overtime2, rateText: `×${factorText(rates.overtime2)}`, amount: pay(hourValue("overtime2Minutes"), hourly, rates.overtime2) },
  ];
  const extraTotal = extraRows.reduce((sum, row) => sum + (row.amount ?? 0), 0);
  const overtimeHours = (hourValue("overtimeMinutes") || 0) + (hourValue("overtime2Minutes") || 0);

  async function calculate() {
    if (!form) return;
    const input = toInput(form);
    if (typeof input === "string") return setError(input);
    setBusy("calc");
    setError(null);
    try {
      const result = await previewTimesheet(id, input);
      setPreview(result.result);
      setPreviewStale(false);
      setNotice(result.warnings.length ? result.warnings.join(" ") : null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function save(next: "list" | "next" | "stay") {
    if (!form) return;
    const input = toInput(form);
    if (typeof input === "string") return setError(input);
    setBusy("save");
    setError(null);
    try {
      const saved = await updateTimesheet(id, input);
      if (next === "list") router.push("/bordrolama/puantaj");
      else if (next === "next" && saved.nextId) router.push(`/bordrolama/puantaj/${saved.nextId}`);
      else if (next === "next") router.push("/bordrolama/puantaj");
      else {
        setCard(saved);
        setForm(formFrom(saved));
        setPreview(null);
        setDirty(false);
        setNotice("Kaydedildi ve hesaplandı.");
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function approve(approved: boolean) {
    if (dirty) return setError("Önce değişiklikleri kaydedin.");
    setBusy("approve");
    try {
      await setTimesheetsApproved([id], approved);
      await load();
      setNotice(approved ? "Fiş onaylandı." : "Fişin onayı kaldırıldı.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  const cancel = async () => {
    if (dirty && !(await ask({ title: "Kaydedilmemiş değişiklikler silinsin mi?", confirmLabel: "Değişiklikleri sil", tone: "danger" }))) return;
    router.push("/bordrolama/puantaj");
  };

  const reasonSuggestion =
    num(form.days.sickDays) + num(form.days.unpaidLeaveDays) + num(form.days.absentDays) > 0 && !form.missingDayReason;

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        back={{ href: "/bordrolama/puantaj", label: "Personel Puantaj Listesi" }}
        title={
          <span className="flex items-center gap-2">
            <span className="truncate">Puantaj Kartı · {personName(t.person)}</span>
            <span
              className={cn(
                "shrink-0 rounded-md border px-2 py-0.5 text-xs font-medium",
                t.periodStatus === "CLOSED"
                  ? "border-zinc-400/40 bg-zinc-500/10"
                  : t.status === "APPROVED"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200",
              )}
            >
              {t.periodStatus === "CLOSED" ? "Dönem kapalı" : t.status === "APPROVED" ? "Onaylı" : "Taslak"}
            </span>
            {inspect && <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-xs">İnceleme</span>}
          </span>
        }
        description={`${t.generatedAt ? `ÇSYS'den ${new Date(t.generatedAt).toLocaleString("tr-TR")}` : "Elle oluşturuldu"}${t.isManual ? " · elle düzeltildi" : ""} · son değişiklik ${new Date(t.updatedAt).toLocaleString("tr-TR")}`}
      />

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}
      {card.disabled &&
        (Object.values(form.hours).some((value) => num(value) > 0) || num(form.days.holidayWorkDays) > 0) && (
          <Notice tone="error">
            Engelli çalışan: bu ay fazla mesai, gece, hafta sonu ya da resmi tatil çalışması girildi. Engelli çalışana sağlığına uygun
            olmayan fazla çalışma yaptırılmamalı; çalışmanın kişinin onayıyla ve sağlık durumuna uygun yapıldığını kontrol edin.
          </Notice>
        )}
      {t.noAttendanceData && (
        <Notice tone="info">Bu kişinin ÇSYS kaydı yok; iş günleri çalışılmış kabul edildi. İzin ve raporlar yine de işlendi.</Notice>
      )}

      <fieldset disabled={readOnly || busy !== null} className="flex min-w-0 flex-col gap-3">
        {/* Firma */}
        <Box>
          <Field label="Firma" className="max-w-sm">
            <ReadOnly value={t.person.company ?? "Genel"} />
          </Field>
        </Box>

        {/* Puantaj bilgileri */}
        <Box title="Puantaj Bilgileri">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Puantaj Düzenleme Ayı">
              <ReadOnly value={periodLabel(t.year, t.month)} className="font-semibold" />
            </Field>
            <Field label="Şube">
              <ReadOnly value={t.person.branch ?? "Merkez"} />
            </Field>
            <Field label="Yetki Kodu">
              <Input value={form.authCode} maxLength={60} onChange={(e) => update((f) => ({ ...f, authCode: e.target.value }))} className="h-8" />
            </Field>
          </div>
        </Box>

        {/* Sigortalı bilgileri */}
        <Box title="Sigortalı Bilgileri">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <Field label="Sicil No"><ReadOnly value={t.person.sicilNo} /></Field>
            <Field label="Adı Soyadı" className="lg:col-span-2"><ReadOnly value={personName(t.person)} /></Field>
            <Field label="Sigorta Grubu"><ReadOnly value={card.insuranceGroup ?? "Sigortalı"} /></Field>
            <Field label="İşe Başlama Tarihi">
              <ReadOnly value={t.person.startDate ? new Date(t.person.startDate).toLocaleDateString("tr-TR") : ""} />
            </Field>
            <Field label="İşten Ayrılış Tarihi">
              <ReadOnly value={t.person.leaveDate ? new Date(t.person.leaveDate).toLocaleDateString("tr-TR") : ""} />
            </Field>

            <Field label="Maaş">
              <NumberInput label="Maaş" value={form.wage} onChange={(value) => update((f) => ({ ...f, wage: value }))} />
            </Field>
            <Field label="Para Birimi"><ReadOnly value="TL" /></Field>
            <Field label="Kur"><ReadOnly value="1,00" className="justify-end" /></Field>
            <Field label="Ödeme Türü"><ReadOnly value="Ay" /></Field>
            <Field label="Yöntem">
              <select
                className={selectClass}
                value={form.method}
                onChange={(e) => update((f) => ({ ...f, method: e.target.value as PaymentMethod }))}
              >
                <option value="GROSS">{PAYMENT_METHOD_LABELS.GROSS}</option>
                <option value="NET">{PAYMENT_METHOD_LABELS.NET}</option>
              </select>
            </Field>
            <Field label="Hesaplama Türü"><ReadOnly value="Sigorta Günü" /></Field>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Tutar: {form.wage || "0"} TL ({form.method === "NET" ? "aylık net, BES öncesi" : "aylık brüt"}). Ücret kartından kopyalandı; burada değiştirmek yalnız bu fişi etkiler.
          </p>
        </Box>

        {/* Sekmeler */}
        <div className="rounded-2xl border border-border bg-card">
          <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-border px-2 pt-2">
            {TABS.map((item) => {
              const count =
                item.key === "B" ? form.adjustments.filter((a) => a.kind === "GROSS_EARNING").length
                : item.key === "C" ? form.adjustments.filter((a) => a.kind === "NET_DEDUCTION").length
                : item.key === "D" ? form.adjustments.filter((a) => a.kind === "NET_EARNING").length
                : 0;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  onClick={() => setTab(item.key)}
                  className={cn(
                    "-mb-px shrink-0 rounded-t-lg border border-b-0 px-3 py-2 text-sm",
                    tab === item.key ? "border-border bg-card font-semibold" : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="underline underline-offset-2">{item.key}</span> {item.label}
                  {count > 0 && <span className="ml-1.5 rounded-full bg-teal-500/15 px-1.5 text-xs">{count}</span>}
                </button>
              );
            })}
          </div>

          <div className="p-4">
            {tab === "A" && (
              <div className="flex flex-col gap-4">
                <div className="grid gap-4 xl:grid-cols-2">
                  {/* Normal kazanç */}
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Normal Kazanç</h3>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-xs text-muted-foreground">
                          <th className="py-1 text-left font-medium">Kalem</th>
                          <th className="w-20 py-1 text-right font-medium">Gün</th>
                          <th className="w-20 py-1 text-right font-medium">Saat</th>
                          <th className="w-28 py-1 text-right font-medium">Tutar</th>
                          <th className="w-12 py-1 pl-2 text-left font-medium">Tür</th>
                        </tr>
                      </thead>
                      <tbody>
                        {normalRows.map((row) => (
                          <tr key={row.key} className="border-t border-border/50">
                            <td className="py-1.5 pr-2">{row.label}</td>
                            <td className="py-1"><NumberInput label={`${row.label} gün`} value={form.days[row.key]} onChange={setDay(row.key)} /></td>
                            <td className="py-1 text-right tabular-nums text-muted-foreground">
                              {text(Math.round(dayValue(row.key) * dailyHours * 100) / 100)}
                            </td>
                            <td className="py-1 text-right tabular-nums">{row.paid ? money(pay(dayValue(row.key), daily)) : "0,00"}</td>
                            <td className="py-1 pl-2 text-xs italic text-muted-foreground">Brüt</td>
                          </tr>
                        ))}
                        <tr className="border-t border-border/50">
                          <td className="py-1.5 pr-2">İşv. Ödeyeceği Rapor Gün</td>
                          <td className="py-1"><NumberInput label="İşverenin ödeyeceği rapor günü" value={form.days.employerPaidSickDays} onChange={setDay("employerPaidSickDays")} /></td>
                          <td />
                          <td className="py-1 text-right tabular-nums">{money(pay(dayValue("employerPaidSickDays"), daily))}</td>
                          <td className="py-1 pl-2 text-xs italic text-muted-foreground">Brüt</td>
                        </tr>
                        <tr className="border-t border-border bg-muted/40 font-semibold">
                          <td className="px-2 py-1.5" colSpan={3}>Normal kazanç toplamı</td>
                          <td className="py-1.5 text-right tabular-nums">{daily === null ? "—" : money(normalTotal)}</td>
                          <td />
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Ek çalışma */}
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Ek Çalışma</h3>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-xs text-muted-foreground">
                          <th className="py-1 text-left font-medium">Kalem</th>
                          <th className="w-20 py-1 text-right font-medium">Gün</th>
                          <th className="w-20 py-1 text-right font-medium">Saat</th>
                          <th className="w-28 py-1 text-right font-medium">Tutar</th>
                          <th className="w-16 py-1 pl-2 text-left font-medium">Tür</th>
                        </tr>
                      </thead>
                      <tbody>
                        {extraRows.map((row) => (
                          <tr key={row.label} className="border-t border-border/50">
                            <td className="py-1.5 pr-2">
                              {row.label}
                              <span className="ml-1 text-xs text-muted-foreground">{row.rateText}</span>
                            </td>
                            <td className={cn("py-1 text-right tabular-nums text-muted-foreground", !row.dayKey && "pr-3")}>
                              {row.dayKey ? (
                                <NumberInput label={`${row.label} gün`} value={form.days[row.dayKey]} onChange={setDay(row.dayKey)} />
                              ) : (
                                row.dayText ?? "—"
                              )}
                            </td>
                            <td className={cn("py-1 text-right tabular-nums text-muted-foreground", !row.hourKey && "pr-3")}>
                              {row.hourKey ? (
                                <NumberInput label={`${row.label} saat`} value={form.hours[row.hourKey]} onChange={setHour(row.hourKey)} />
                              ) : (
                                row.hourText
                              )}
                            </td>
                            <td className="py-1 text-right tabular-nums">{money(row.amount)}</td>
                            <td className="py-1 pl-2 text-xs italic text-muted-foreground">Brüt</td>
                          </tr>
                        ))}
                        <tr className="border-t border-border bg-muted/40 font-semibold">
                          <td className="px-2 py-1.5" colSpan={3}>
                            Ek çalışma toplamı
                            <span className="ml-1 text-xs font-normal text-muted-foreground">
                              · saat ücreti {money(hourly)}
                            </span>
                          </td>
                          <td className="py-1.5 text-right tabular-nums">{hourly === null ? "—" : money(extraTotal)}</td>
                          <td />
                        </tr>
                      </tbody>
                    </table>
                    {monthlyGross === null && (
                      <p className="mt-2 text-xs text-muted-foreground">Net&apos;ten brüte fişte tutarlar Hesapla&apos;dan sonra görünür.</p>
                    )}
                  </div>
                </div>

                <Field label="Eksik Gün Nedeni">
                  <select
                    className={selectClass}
                    value={form.missingDayReason}
                    onChange={(e) => update((f) => ({ ...f, missingDayReason: e.target.value }))}
                  >
                    <option value="">— Eksik gün yok</option>
                    {MISSING_DAY_REASONS.map(([code, label]) => (
                      <option key={code} value={code}>{code} · {label}</option>
                    ))}
                  </select>
                  {reasonSuggestion && (
                    <span className="text-amber-700 dark:text-amber-300">Eksik gün var; SGK bildirimi için neden seçin.</span>
                  )}
                </Field>

                <div className="grid grid-cols-2 gap-3 rounded-xl bg-muted/50 p-3 sm:grid-cols-3 lg:grid-cols-6">
                  <Field label="Sigorta Gün">
                    <NumberInput
                      label="Sigorta günü"
                      value={form.premiumOverride || String(suggested)}
                      onChange={(value) => update((f) => ({ ...f, premiumOverride: value === String(suggested) ? "" : value }))}
                      className={form.premiumOverride ? "border-amber-500" : ""}
                    />
                    {form.premiumOverride && (
                      <button type="button" className="text-left underline" onClick={() => update((f) => ({ ...f, premiumOverride: "" }))}>
                        otomatiğe dön ({suggested})
                      </button>
                    )}
                  </Field>
                  <Field label="Sigorta Saat"><ReadOnly value={text(Math.round((premiumDays || 0) * dailyHours * 100) / 100)} className="justify-end" /></Field>
                  <Field label="Bordro Gün"><ReadOnly value={card.monthDays - (num(form.days.outOfEmploymentDays) || 0)} className="justify-end" /></Field>
                  <Field label="Fazla Mesai (Saat)"><ReadOnly value={text(Math.round(overtimeHours * 100) / 100)} className="justify-end" /></Field>
                  <Field label="Kısa Çalışma Gün Sayısı">
                    <NumberInput label="Kısa çalışma gün sayısı" value={form.days.shortWorkDays} onChange={setDay("shortWorkDays")} />
                  </Field>
                  <Field label="Uzaktan Çalışma Gün Sayısı">
                    <NumberInput label="Uzaktan çalışma gün sayısı" value={form.days.remoteWorkDays} onChange={setDay("remoteWorkDays")} />
                  </Field>
                </div>
              </div>
            )}

            {tab === "B" && (
              <AdjustmentTable
                kind="GROSS_EARNING"
                hint="Brüte eklenir; SGK, gelir ve damga vergisine tabidir."
                presets={["Prim", "İkramiye", "Satış primi", "Fazla mesai farkı", "Kasa tazminatı"]}
                form={form}
                update={update}
              />
            )}
            {tab === "C" && (
              <AdjustmentTable
                kind="NET_DEDUCTION"
                hint="Netten düşülür. İcra kesintisi netin dörtte birini geçemez (nafaka hariç)."
                presets={["Avans", "İcra", "Nafaka", "Özel sağlık sigortası", "Sendika aidatı"]}
                form={form}
                update={update}
              />
            )}
            {tab === "D" && (
              <AdjustmentTable
                kind="NET_EARNING"
                hint="Vergisiz olarak nete eklenir. Yemek ve yol yardımında istisna sınırını aşan kısmı B sekmesine yazın."
                presets={["Yemek yardımı", "Yol yardımı", "Çocuk yardımı", "Aile yardımı", "Yakacak yardımı"]}
                form={form}
                update={update}
              />
            )}

            {(tab === "B" || tab === "C" || tab === "D") && (card.otherAdjustments?.length ?? 0) > 0 && (
              <div className="mt-4 rounded-xl border border-dashed border-border p-3 text-sm">
                <p className="mb-2 font-medium">Ek Ödeme ve Kesinti Fişleri&apos;nden gelen diğer kalemler</p>
                <ul className="flex flex-col gap-1 text-muted-foreground">
                  {card.otherAdjustments!.map((item) => (
                    <li key={item.id} className="flex flex-wrap gap-x-3">
                      <span>{FIS_CATEGORY_LABELS[item.category]} · {item.isNet ? "Net" : "Brüt"}</span>
                      <span className="text-foreground">{item.title}</span>
                      <span className="tabular-nums">{formatAmount(item.amount)}</span>
                      {!item.includeInPayroll && <span className="text-amber-700 dark:text-amber-300">bordroya aktarılmıyor</span>}
                    </li>
                  ))}
                </ul>
                <Link href="/bordrolama/ek-odeme" className="mt-2 inline-block text-xs text-teal-700 underline dark:text-teal-300">
                  Ek Ödeme ve Kesinti Fişleri&apos;nde düzenle
                </Link>
              </div>
            )}

            {tab === "E" && (
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Devamsızlık (gün)">
                    <NumberInput label="Devamsızlık" value={form.days.absentDays} onChange={setDay("absentDays")} />
                  </Field>
                  <Field label="Diğer ücretli izin (gün)">
                    <NumberInput label="Diğer ücretli izin" value={form.days.paidLeaveDays} onChange={setDay("paidLeaveDays")} />
                  </Field>
                  <Field label="Bunun engelli / süreğen hastalıklı çocuk izni (gün)">
                    <NumberInput label="Engelli çocuk izni" value={form.days.childCareLeaveDays} onChange={setDay("childCareLeaveDays")} />
                    <span>
                      Ücretli, yılda en çok {card.childCare?.limit ?? 10} gün (İş K. ek md. 2). İzinlerde bu türle girilen günlerden kendiliğinden dolar.
                      {card.childCare && (
                        <>
                          <br />
                          {t.year} yılında puantajlara giren: {card.childCare.used.toLocaleString("tr-TR")} gün · kalan {card.childCare.remaining.toLocaleString("tr-TR")} gün
                        </>
                      )}
                      {card.childCare?.warnings.map((w) => (
                        <span key={w} className="block text-amber-700 dark:text-amber-300">{w}</span>
                      ))}
                    </span>
                  </Field>
                  <Field label="Kapsam dışı gün (giriş öncesi / çıkış sonrası)">
                    <NumberInput label="Kapsam dışı gün" value={form.days.outOfEmploymentDays} onChange={setDay("outOfEmploymentDays")} />
                  </Field>
                  <Field label="Geç kalma kesintisi (dakika)">
                    <NumberInput label="Geç kalma kesintisi" value={form.lateDeductionMinutes} onChange={(value) => update((f) => ({ ...f, lateDeductionMinutes: value }))} />
                    <span>
                      Puantajda kendiliğinden dolar: geç kalınan günlerde 8 sa 40 dk tamamlanmadıysa eksik kalan süre (en fazla geç kalınan kadar).
                      <br />
                      ÇSYS toplam geç kalma: {formatMinutes(t.lateMinutes)}
                      {t.lateMinutes > 0 && (
                        <button
                          type="button"
                          className="ml-2 underline"
                          onClick={() => update((f) => ({ ...f, lateDeductionMinutes: String(t.lateMinutes) }))}
                        >
                          tamamını kes
                        </button>
                      )}
                    </span>
                  </Field>
                  <Field label="İşveren sağlık sigortası primi (TL)" className="col-span-2">
                    <NumberInput
                      label="İşveren sağlık sigortası primi"
                      value={form.healthInsurance}
                      onChange={(value) => update((f) => ({ ...f, healthInsurance: value }))}
                    />
                    <span>Listede tutar ve istisna (ücretin %15&apos;i) olarak görünür; bordro hesabına katılmaz.</span>
                  </Field>
                  <Field label="Masraf Merkezi">
                    <Input value={form.costCenter} maxLength={60} onChange={(e) => update((f) => ({ ...f, costCenter: e.target.value }))} className="h-8" />
                  </Field>
                  <Field label="Proje">
                    <Input value={form.projectCode} maxLength={60} onChange={(e) => update((f) => ({ ...f, projectCode: e.target.value }))} className="h-8" />
                  </Field>
                  <Field label="Not" className="col-span-2">
                    <Input value={form.note} maxLength={500} onChange={(e) => update((f) => ({ ...f, note: e.target.value }))} />
                  </Field>
                </div>
                <div className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3 text-sm">
                  <div className="font-semibold">Onay</div>
                  <p className="text-muted-foreground">
                    {t.status === "APPROVED"
                      ? `${t.approvedBy ?? ""} onayladı · ${t.approvedAt ? new Date(t.approvedAt).toLocaleString("tr-TR") : ""}`
                      : "Fiş taslak. Kaydedince onay kalkar, yeniden onaylanması gerekir."}
                  </p>
                  {!readOnly && (
                    <div>
                      {t.status === "APPROVED" ? (
                        <Button type="button" variant="outline" onClick={() => approve(false)}>Onayı kaldır</Button>
                      ) : (
                        <Button type="button" variant="outline" onClick={() => approve(true)}>Fişi onayla</Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </fieldset>

      {/* Toplamlar */}
      <section className="rounded-2xl bg-[#0b3f4c] p-4 text-white">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
          Toplamlar
          <span className="text-xs font-normal text-white/70">
            {preview
              ? previewStale ? "· değişiklik var, yeniden Hesapla" : "· Hesapla sonucu (kaydedilmedi)"
              : card.slip ? `· son hesap ${new Date(card.slip.calculatedAt).toLocaleString("tr-TR")}` : "· henüz hesaplanmadı"}
          </span>
        </div>
        <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
          {[
            ["Toplam Mesai Kazancı (Brüt)", shown ? sumOf(shown.overtimePay, shown.overtime2Pay, shown.nightWorkPay, shown.weekendPay, shown.holidayPay) : null],
            ["Toplam Brüt", shown?.grossEarnings ?? null],
            ["NET", shown?.netPay ?? null],
            ["BES", shown?.besDeduction ?? null],
            ["BES+Net", shown?.netBeforeBes ?? null],
            ["Ödenecek", shown?.payable ?? null],
          ].map(([label, value]) => (
            <div key={label as string} className={cn(previewStale && preview && "opacity-60")}>
              <div className="text-xs text-white/70">{label}</div>
              <div className={cn("font-mono tabular-nums", label === "NET" ? "text-2xl font-semibold" : "text-lg")}>
                {value === null ? "—" : formatAmount(value as string)}
              </div>
            </div>
          ))}
          {!readOnly && (
            <Button
              type="button"
              onClick={calculate}
              disabled={busy !== null}
              className="ml-auto bg-[#6ad6f0] text-[#0b3f4c] hover:bg-[#6ad6f0]/85"
            >
              <Calculator aria-hidden />
              {busy === "calc" ? "Hesaplanıyor…" : "Hesapla"}
            </Button>
          )}
        </div>
        {shown && (
          <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 border-t border-white/15 pt-3 text-xs text-white/80 sm:grid-cols-4">
            <span>SGK işçi: {formatAmount(shown.employeeSgk)}</span>
            <span>İşsizlik işçi: {formatAmount(shown.employeeUnemployment)}</span>
            <span>Gelir vergisi: {formatAmount(shown.incomeTaxPayable)}</span>
            <span>Damga vergisi: {formatAmount(shown.stampTaxPayable)}</span>
            <span>Kümülatif matrah: {formatAmount(shown.cumulativeTaxBaseAfter)}</span>
            <span>AÜ GV istisnası: {formatAmount(shown.minimumWageIncomeTaxExemption)}</span>
            <span>Sigorta günü: {shown.premiumDays}</span>
            <span>İşveren maliyeti: {formatAmount(shown.employerCost)}</span>
          </div>
        )}
      </section>

      {!readOnly && (
        <p className="text-center text-xs text-muted-foreground">
          Kaydet fişi yazar ve hesaplar; aynı yılın sonraki ayları da kümülatif matraha göre yeniden hesaplanır. &quot;Kaydet &amp; Yeni&quot; listedeki bir sonraki kişinin kartını açar.
        </p>
      )}

      <PayrollActionBar>
        {!readOnly && (
          <>
            <Button onClick={() => save("list")} disabled={busy !== null}>
              <Save aria-hidden />
              {busy === "save" ? "Kaydediliyor…" : "Kaydet"}
            </Button>
            <Button variant="outline" onClick={() => save("next")} disabled={busy !== null}>
              <CopyPlus aria-hidden />
              Kaydet &amp; Yeni
            </Button>
          </>
        )}
        {card.slip && (
          <Button
            variant="outline"
            disabled={busy !== null}
            title="Son hesaplanan bordroya göre; kaydedilmemiş değişiklikler pusulada yok"
            onClick={async () => {
              setBusy("pdf");
              try {
                const [details, pdfs] = await Promise.all([fetchSlipDetails([card.slip!.id]), import("./payroll-pdf")]);
                await pdfs.downloadPayslipsPdf(details);
                const gaps = bordroGaps(details);
                if (gaps) setNotice(`Pusula indirildi. Eksik bilgi: ${gaps}`);
              } catch (err) {
                setError(errorText(err, "PDF oluşturulamadı."));
              } finally {
                setBusy(null);
              }
            }}
          >
            <FileDown aria-hidden />
            Ücret pusulası (PDF)
          </Button>
        )}
        <Button variant="ghost" onClick={cancel}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>
      {confirmDialog}
    </div>
  );
}

function sumOf(...values: string[]) {
  return String(values.reduce((sum, value) => sum + Math.round(Number(value) * 100), 0) / 100);
}

/* ------------------------------------------------------------------------ */
/* B / C / D sekmeleri                                                         */
/* ------------------------------------------------------------------------ */

function AdjustmentTable({
  kind,
  hint,
  presets,
  form,
  update,
}: {
  kind: AdjustmentKind;
  hint: string;
  presets: string[];
  form: Form;
  update: (change: (form: Form) => Form) => void;
}) {
  const rows = form.adjustments.filter((row) => row.kind === kind);
  const add = (title = "") =>
    update((f) => ({ ...f, adjustments: [...f.adjustments, { key: `a${draftKey++}`, kind, title, amount: "", note: "" }] }));
  const change = (key: string, patch: Partial<AdjustmentDraft>) =>
    update((f) => ({ ...f, adjustments: f.adjustments.map((row) => (row.key === key ? { ...row, ...patch } : row)) }));
  const remove = (key: string) =>
    update((f) => ({ ...f, adjustments: f.adjustments.filter((row) => row.key !== key) }));
  const total = rows.reduce((sum, row) => sum + (Number(parseAmount(row.amount) ?? 0) || 0), 0);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{hint}</p>
      <div className="flex flex-wrap gap-1.5">
        {presets.map((title) => (
          <button
            key={title}
            type="button"
            onClick={() => add(title)}
            className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted"
          >
            + {title}
          </button>
        ))}
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="py-1 text-left font-medium">Kalem</th>
            <th className="w-40 py-1 text-right font-medium">Tutar</th>
            <th className="py-1 pl-3 text-left font-medium">Açıklama</th>
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={4} className="py-6 text-center text-muted-foreground">Kalem yok.</td></tr>
          ) : (
            rows.map((row) => (
              <tr key={row.key} className="border-t border-border/50">
                <td className="py-1 pr-2">
                  <Input aria-label="Kalem adı" value={row.title} maxLength={80} onChange={(e) => change(row.key, { title: e.target.value })} />
                </td>
                <td className="py-1">
                  <NumberInput label="Tutar" value={row.amount} onChange={(value) => change(row.key, { amount: value })} />
                </td>
                <td className="py-1 pl-3">
                  <Input aria-label="Açıklama" value={row.note} maxLength={500} onChange={(e) => change(row.key, { note: e.target.value })} />
                </td>
                <td className="py-1 text-right">
                  <Button type="button" variant="ghost" size="icon" aria-label="Satırı sil" onClick={() => remove(row.key)}>
                    <Trash2 className="size-4" />
                  </Button>
                </td>
              </tr>
            ))
          )}
          <tr className="border-t border-border bg-muted/40 font-semibold">
            <td className="px-2 py-1.5">Toplam</td>
            <td className="py-1.5 text-right tabular-nums">{formatAmount(String(Math.round(total * 100) / 100))}</td>
            <td colSpan={2} />
          </tr>
        </tbody>
      </table>
      <div>
        <Button type="button" variant="outline" onClick={() => add()}>
          <Plus aria-hidden />
          Satır ekle
        </Button>
      </div>
    </div>
  );
}
