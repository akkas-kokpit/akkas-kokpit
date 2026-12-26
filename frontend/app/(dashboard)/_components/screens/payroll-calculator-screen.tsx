"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Building2, Calculator, HandCoins, Landmark, Wallet } from "lucide-react";

import { useLiveSessionUser } from "@/components/auth/live-session-user";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatCard } from "@/components/ui/stat-card";
import { ApiError } from "@/lib/api";
import {
  calculateMonthlyPayroll,
  calculateSeverance,
  formatAmount,
  parseAmount,
  type MonthlyPayrollResult,
  type SeveranceResult,
  type TreasuryDiscount,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../_lib/permissions";
import { PayrollHeader } from "./payroll/payroll-shared";

type Tab = "monthly" | "severance";

const MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30";

function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    return error.fieldErrors[0]?.message ?? error.message;
  }
  return error instanceof Error ? error.message : "Hesaplanamadı.";
}

/** Bordro Hesaplama: brütten nete / netten brüte ve kıdem-ihbar */
export function PayrollCalculatorScreen() {
  const [tab, setTab] = useState<Tab>("monthly");
  // Bordrolama izni yoksa "Geri" gidilemeyecek bir sayfaya götürmesin
  const canManage = hasPermission(useLiveSessionUser(), "payroll:manage");

  return (
    <div className="flex flex-col gap-4">
      <PayrollHeader
        title="Bordro Hesaplama"
        description="2026 parametreleriyle aylık bordro ve kıdem-ihbar hesabı. Sonuç kaydedilmez."
        back={canManage ? undefined : false}
        actions={
          <div className="flex gap-1 rounded-xl bg-muted p-1 sm:self-start">
            {(
              [
                ["monthly", "Aylık bordro"],
                ["severance", "Kıdem / ihbar"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-pressed={tab === key}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium transition",
                  tab === key ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />

      {tab === "monthly" ? <MonthlyCalculator /> : <SeveranceCalculator />}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Ortak parçalar                                                            */
/* ------------------------------------------------------------------------ */

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

function Panel({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card p-4 sm:p-5", className)}>
      <h2 className="mb-4 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

type Row = { label: string; value: string; tone?: "minus" | "plus" | "total"; hidden?: boolean };

function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl className="flex flex-col text-sm">
      {rows
        .filter((row) => !row.hidden)
        .map((row) => (
          <div
            key={row.label}
            className={cn(
              "flex items-center justify-between gap-4 border-b border-border/60 py-2 last:border-0",
              row.tone === "total" && "font-semibold",
            )}
          >
            <dt className={cn(row.tone !== "total" && "text-muted-foreground")}>{row.label}</dt>
            <dd
              className={cn(
                "tabular-nums",
                row.tone === "minus" && "text-rose-700 dark:text-rose-300",
                row.tone === "plus" && "text-emerald-700 dark:text-emerald-300",
              )}
            >
              {row.tone === "minus" ? "−" : row.tone === "plus" ? "+" : ""}
              {formatAmount(row.value)}
            </dd>
          </div>
        ))}
    </dl>
  );
}

function isZero(value: string) {
  return Number(value) === 0;
}

/* ------------------------------------------------------------------------ */
/* Aylık bordro                                                              */
/* ------------------------------------------------------------------------ */

function MonthlyCalculator() {
  const [mode, setMode] = useState<"gross" | "net">("gross");
  const [amount, setAmount] = useState("");
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [premiumDays, setPremiumDays] = useState("30");
  const [cumulative, setCumulative] = useState("");
  const [bes, setBes] = useState(false);
  const [disability, setDisability] = useState<0 | 1 | 2 | 3>(0);
  const [discount, setDiscount] = useState<TreasuryDiscount>("standard");
  const [result, setResult] = useState<MonthlyPayrollResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsedAmount = parseAmount(amount);
    const parsedCumulative = cumulative.trim() ? parseAmount(cumulative) : "0";
    const days = Number(premiumDays);
    if (!parsedAmount) return setError("Tutarı yazın (ör. 45.000,00).");
    if (!parsedCumulative) return setError("Önceki kümülatif matrah geçerli bir tutar olmalı.");
    if (!Number.isInteger(days) || days < 0 || days > 30) return setError("Prim günü 0 ile 30 arasında olmalı.");

    setBusy(true);
    setError(null);
    try {
      setResult(
        await calculateMonthlyPayroll({
          mode,
          amount: parsedAmount,
          year: 2026,
          month,
          premiumDays: days,
          cumulativeTaxBaseBefore: parsedCumulative,
          besEnrolled: bes,
          disabilityDegree: disability,
          treasuryDiscount: discount,
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
      <Panel title="Bilgiler" className="lg:self-start">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
            {(
              [
                ["gross", "Brütten nete"],
                ["net", "Netten brüte"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMode(key)}
                aria-pressed={mode === key}
                className={cn(
                  "rounded-md py-1.5 text-sm font-medium transition",
                  mode === key ? "bg-card shadow-sm" : "text-muted-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <Field
            label={mode === "gross" ? "Brüt ücret (TL)" : "İstenen net ücret (TL)"}
            hint={mode === "net" ? "BES kesintisi öncesi net." : undefined}
          >
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="45.000,00" />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Ay (2026)">
              <select className={selectClass} value={month} onChange={(e) => setMonth(Number(e.target.value))}>
                {MONTHS.map((name, index) => (
                  <option key={name} value={index + 1}>{name}</option>
                ))}
              </select>
            </Field>
            <Field label="Prim günü">
              <Input inputMode="numeric" value={premiumDays} onChange={(e) => setPremiumDays(e.target.value)} />
            </Field>
          </div>

          <Field
            label="Önceki aylar kümülatif GV matrahı (TL)"
            hint="Yıl başından geçen aya kadar. Ocak için boş bırakın."
          >
            <Input inputMode="decimal" value={cumulative} onChange={(e) => setCumulative(e.target.value)} placeholder="0,00" />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Engellilik">
              <select className={selectClass} value={disability} onChange={(e) => setDisability(Number(e.target.value) as 0 | 1 | 2 | 3)}>
                <option value={0}>Yok</option>
                <option value={1}>1. derece</option>
                <option value={2}>2. derece</option>
                <option value={3}>3. derece</option>
              </select>
            </Field>
            <Field label="Hazine indirimi">
              <select className={selectClass} value={discount} onChange={(e) => setDiscount(e.target.value as TreasuryDiscount)}>
                <option value="standard">2 puan</option>
                <option value="manufacturing">5 puan (imalat)</option>
                <option value="none">Yok</option>
              </select>
            </Field>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={bes} onChange={(e) => setBes(e.target.checked)} className="size-4 accent-teal-600" />
            BES’e dahil (%3)
          </label>

          {error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>}

          <Button type="submit" size="lg" disabled={busy}>
            <Calculator aria-hidden />
            {busy ? "Hesaplanıyor…" : "Hesapla"}
          </Button>
        </form>
      </Panel>

      {result ? (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
            <StatCard icon={Wallet} tone="teal" label="Brüt" value={formatAmount(result.grossEarnings)} />
            <StatCard icon={HandCoins} tone="emerald" label="Net ödenecek" value={formatAmount(result.netPay)} />
            <StatCard icon={Landmark} tone="amber" label="Kesintiler" value={formatAmount(String(Number(result.grossEarnings) - Number(result.netPay)))} />
            <StatCard icon={Building2} tone="violet" label="İşveren maliyeti" value={formatAmount(result.employerCost)} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Çalışan">
              <Rows
                rows={[
                  { label: "Brüt kazanç", value: result.grossEarnings },
                  { label: `SGK matrahı (${result.premiumDays} gün)`, value: result.sgkBase },
                  { label: "SGK işçi payı (%14)", value: result.employeeSgk, tone: "minus" },
                  { label: "İşsizlik işçi payı (%1)", value: result.employeeUnemployment, tone: "minus" },
                  { label: "Engellilik indirimi", value: result.disabilityDeduction, hidden: isZero(result.disabilityDeduction) },
                  { label: "GV matrahı", value: result.incomeTaxBase },
                  { label: "Hesaplanan GV", value: result.incomeTaxCalculated },
                  { label: "Asgari ücret GV istisnası", value: result.minimumWageIncomeTaxExemption },
                  { label: "Ödenecek GV", value: result.incomeTaxPayable, tone: "minus" },
                  { label: "Hesaplanan damga vergisi", value: result.stampTaxCalculated },
                  { label: "Asgari ücret DV istisnası", value: result.minimumWageStampExemption },
                  { label: "Ödenecek damga vergisi", value: result.stampTaxPayable, tone: "minus" },
                  { label: "BES öncesi net", value: result.netBeforeBes, hidden: isZero(result.besDeduction) },
                  { label: "BES kesintisi", value: result.besDeduction, tone: "minus", hidden: isZero(result.besDeduction) },
                  { label: "Net ödenecek", value: result.netPay, tone: "total" },
                ]}
              />
            </Panel>
            <div className="flex flex-col gap-4">
              <Panel title="İşveren">
                <Rows
                  rows={[
                    { label: "Brüt kazanç", value: result.grossEarnings },
                    { label: "SGK işveren payı (%21,75)", value: result.employerSgk, tone: "plus" },
                    { label: "İşsizlik işveren payı (%2)", value: result.employerUnemployment, tone: "plus" },
                    { label: "Hazine indirimi", value: result.treasuryDiscount, tone: "minus", hidden: isZero(result.treasuryDiscount) },
                    { label: "Toplam maliyet", value: result.employerCost, tone: "total" },
                  ]}
                />
              </Panel>
              <Panel title="Gelecek ay için">
                <Rows rows={[{ label: "Kümülatif GV matrahı", value: result.cumulativeTaxBaseAfter, tone: "total" }]} />
                <p className="mt-2 text-xs text-muted-foreground">
                  Sonraki ayın hesabında “Önceki aylar kümülatif GV matrahı” alanına bunu yazın.
                </p>
              </Panel>
            </div>
          </div>
        </div>
      ) : (
        <EmptyResult />
      )}
    </div>
  );
}

function EmptyResult() {
  return (
    <div className="flex min-h-60 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
      <Calculator className="size-8 opacity-40" aria-hidden />
      Bilgileri girip Hesapla’ya basın.
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Kıdem / ihbar                                                             */
/* ------------------------------------------------------------------------ */

function SeveranceCalculator() {
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [gross, setGross] = useState("");
  const [other, setOther] = useState("");
  const [cumulative, setCumulative] = useState("");
  const [unpaid, setUnpaid] = useState("0");
  const [includeSeverance, setIncludeSeverance] = useState(true);
  const [includeNotice, setIncludeNotice] = useState(true);
  const [result, setResult] = useState<SeveranceResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsedGross = parseAmount(gross);
    const parsedOther = other.trim() ? parseAmount(other) : "0";
    const parsedCumulative = cumulative.trim() ? parseAmount(cumulative) : "0";
    const unpaidDays = Number(unpaid || 0);
    if (!startDate || !endDate) return setError("Giriş ve çıkış tarihini seçin.");
    if (!parsedGross) return setError("Aylık brüt ücreti yazın.");
    if (!parsedOther || !parsedCumulative) return setError("Tutarlardan biri geçersiz.");
    if (!Number.isInteger(unpaidDays) || unpaidDays < 0) return setError("Ücretsiz izin günü geçersiz.");

    setBusy(true);
    setError(null);
    try {
      setResult(
        await calculateSeverance({
          startDate,
          endDate,
          monthlyGross: parsedGross,
          otherPayments: parsedOther,
          cumulativeTaxBase: parsedCumulative,
          unpaidLeaveDays: unpaidDays,
          includeSeverance,
          includeNotice,
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
      <Panel title="Bilgiler" className="lg:self-start">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Giriş tarihi">
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
            <Field label="Çıkış tarihi">
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </Field>
          </div>
          <Field label="Aylık brüt ücret (TL)">
            <Input inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} placeholder="45.000,00" />
          </Field>
          <Field label="Diğer düzenli ödemeler (TL)" hint="Yemek, yol gibi giydirilmiş ücrete girenler. Aylık toplam.">
            <Input inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value)} placeholder="0,00" />
          </Field>
          <Field label="Çıkış ayı kümülatif GV matrahı (TL)" hint="İhbarın vergi dilimini belirler.">
            <Input inputMode="decimal" value={cumulative} onChange={(e) => setCumulative(e.target.value)} placeholder="0,00" />
          </Field>
          <Field label="Ücretsiz izin günü" hint="Kıdem süresinden düşülür.">
            <Input inputMode="numeric" value={unpaid} onChange={(e) => setUnpaid(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={includeSeverance} onChange={(e) => setIncludeSeverance(e.target.checked)} className="size-4 accent-teal-600" />
              Kıdem
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={includeNotice} onChange={(e) => setIncludeNotice(e.target.checked)} className="size-4 accent-teal-600" />
              İhbar
            </label>
          </div>

          {error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>}

          <Button type="submit" size="lg" disabled={busy}>
            <Calculator aria-hidden />
            {busy ? "Hesaplanıyor…" : "Hesapla"}
          </Button>
        </form>
      </Panel>

      {result ? (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
            <StatCard icon={Calculator} tone="sky" label="Hizmet süresi" value={`${result.years} y ${result.months} a ${result.days} g`} hint={`${result.totalDays} gün`} />
            <StatCard icon={Wallet} tone="teal" label="Kıdem net" value={formatAmount(result.severanceNet)} />
            <StatCard icon={Landmark} tone="amber" label="İhbar net" value={formatAmount(result.noticeNet)} />
            <StatCard icon={HandCoins} tone="emerald" label="Toplam net" value={formatAmount(result.totalNet)} />
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Kıdem tazminatı">
              {result.severanceEligible ? (
                <Rows
                  rows={[
                    { label: "Giydirilmiş ücret", value: result.dressedWage },
                    { label: "Kıdem tavanı", value: result.ceiling },
                    { label: "Kıdeme esas ücret", value: result.severanceBase },
                    { label: "Brüt kıdem", value: result.severanceGross },
                    { label: "Damga vergisi", value: result.severanceStampTax, tone: "minus" },
                    { label: "Net kıdem", value: result.severanceNet, tone: "total" },
                  ]}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Hizmet süresi 1 yılı doldurmadığı için kıdem tazminatı yok.
                </p>
              )}
            </Panel>
            <Panel title={`İhbar tazminatı (${result.noticeWeeks} hafta · ${result.noticeDays} gün)`}>
              <Rows
                rows={[
                  { label: "Brüt ihbar", value: result.noticeGross },
                  { label: "Gelir vergisi", value: result.noticeIncomeTax, tone: "minus" },
                  { label: "Damga vergisi", value: result.noticeStampTax, tone: "minus" },
                  { label: "Net ihbar", value: result.noticeNet, tone: "total" },
                ]}
              />
            </Panel>
          </div>
        </div>
      ) : (
        <EmptyResult />
      )}
    </div>
  );
}
