"use client";

import { useCallback, useEffect, useState, type ComponentType } from "react";
import Link from "next/link";
import {
  Building2,
  CalendarDays,
  CheckCircle2,
  HandCoins,
  IdCard,
  Lock,
  LockOpen,
  ReceiptText,
  RefreshCw,
  Wallet,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import {
  fetchPeriodSummary,
  formatAmount,
  generateTimesheets,
  MONTH_NAMES,
  runPayroll,
  setPeriodClosed,
  type PeriodSummary,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { errorText, Notice, PayrollTabs, PeriodPicker, PeriodStatusBadge, usePayrollPeriod } from "./payroll-shared";

type Step = {
  icon: ComponentType<{ className?: string }>;
  title: string;
  text: string;
  href: string;
  done: boolean;
  status: string;
};

/** Bordrolama ana sayfası: seçili dönemin durumu ve adımlar */
export function PayrollHubScreen() {
  const { year, month, setPeriod } = usePayrollPeriod();
  const [summary, setSummary] = useState<PeriodSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSummary(await fetchPeriodSummary(year, month));
      setError(null);
    } catch (err) {
      setError(errorText(err, "Dönem bilgisi alınamadı."));
    }
  }, [year, month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMessage(null);
    void load();
  }, [load]);

  async function act(key: string, action: () => Promise<{ tone: "success" | "info"; text: string }>) {
    setBusy(key);
    setError(null);
    setMessage(null);
    try {
      setMessage(await action());
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  const closed = summary?.period.status === "CLOSED";
  const c = summary?.counts;
  const steps: Step[] = c
    ? [
        {
          icon: IdCard,
          title: "Ücret kartları",
          text: "Kimin bordrosu yapılacak, aylık brüt ücreti ve ayarları.",
          href: "/bordrolama/ucret-kartlari",
          done: c.wageCards > 0,
          status: `${c.wageCards} kişi`,
        },
        {
          icon: CalendarDays,
          title: "Puantaj",
          text: "ÇSYS giriş-çıkışları ve izinlerden üretilir, kontrol edip onaylayın.",
          href: "/bordrolama/puantaj",
          done: c.timesheets > 0 && c.approvedTimesheets === c.timesheets,
          status: c.timesheets ? `${c.approvedTimesheets}/${c.timesheets} onaylı` : "Oluşturulmadı",
        },
        {
          icon: HandCoins,
          title: "Ek ödeme ve kesinti",
          text: "Prim, ikramiye, yol-yemek, avans, icra gibi dönemlik kalemler.",
          href: "/bordrolama/ek-odeme",
          done: c.adjustments > 0,
          status: c.adjustments ? `${c.adjustments} kalem` : "Kalem yok",
        },
        {
          icon: ReceiptText,
          title: "Bordrolar",
          text: "Hesaplanan bordrolar, kişi bazında detay ve pusula.",
          href: "/bordrolama/bordrolar",
          done: c.slips > 0,
          status: c.slips ? `${c.slips} bordro` : "Hesaplanmadı",
        },
      ]
    : [];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Bordrolama"
        description="Seçili dönemin puantajı, ek ödemeleri ve bordrosu. Yuvarlamalar DİA ile aynıdır."
        actions={<PeriodPicker year={year} month={month} onChange={setPeriod} />}
      >
        <PayrollTabs />
      </PageHeader>

      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      {summary?.period.status === "OPEN" && summary.counts.slips > 0 && (
        <Notice tone="info">Bordro hesaplandıktan sonra puantaj ya da ek ödeme değişti. Güncel rakamlar için bordroyu yeniden hesaplayın.</Notice>
      )}

      {summary && (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3">
            <span className="text-sm font-semibold">
              {MONTH_NAMES[month - 1]} {year} dönemi
            </span>
            <PeriodStatusBadge status={summary.period.status} />
            {summary.period.calculatedAt && (
              <span className="text-xs text-muted-foreground">
                Son hesap: {new Date(summary.period.calculatedAt).toLocaleString("tr-TR")}
              </span>
            )}
            <div className="ml-auto flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={closed || busy !== null}
                onClick={() =>
                  act("generate", async () => {
                    const result = await generateTimesheets(year, month, false);
                    return {
                      tone: "success",
                      text: `${result.generated} kişinin puantajı ÇSYS'den oluşturuldu.${result.kept ? ` Elle düzeltilmiş ya da onaylanmış ${result.kept} puantaj korundu.` : ""}`,
                    };
                  })
                }
              >
                <RefreshCw className={cn(busy === "generate" && "animate-spin")} aria-hidden />
                Puantajı oluştur
              </Button>
              <Button
                disabled={closed || busy !== null}
                onClick={() =>
                  act("run", async () => {
                    const result = await runPayroll(year, month);
                    return result.warnings.length
                      ? { tone: "info", text: `${result.calculated} bordro hesaplandı. Dikkat: ${result.warnings.join(" ")}` }
                      : { tone: "success", text: `${result.calculated} bordro hesaplandı.` };
                  })
                }
              >
                <ReceiptText aria-hidden />
                Bordroyu hesapla
              </Button>
              {closed ? (
                <Button
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() =>
                    act("open", async () => {
                      await setPeriodClosed(year, month, false);
                      return { tone: "info", text: "Dönem yeniden açıldı." };
                    })
                  }
                >
                  <LockOpen aria-hidden />
                  Dönemi aç
                </Button>
              ) : (
                <Button
                  variant="outline"
                  disabled={summary.period.status !== "CALCULATED" || busy !== null}
                  onClick={() =>
                    act("close", async () => {
                      await setPeriodClosed(year, month, true);
                      return { tone: "success", text: "Dönem kapatıldı. Puantaj, ek ödeme ve bordro artık değiştirilemez." };
                    })
                  }
                >
                  <Lock aria-hidden />
                  Dönemi kapat
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3">
            <StatCard icon={Wallet} tone="teal" label="Toplam brüt" value={formatAmount(summary.totals.gross)} />
            <StatCard icon={HandCoins} tone="emerald" label="Bankaya ödenecek" value={formatAmount(summary.totals.payable)} />
            <StatCard icon={Building2} tone="violet" label="İşveren maliyeti" value={formatAmount(summary.totals.employerCost)} />
          </div>

          <ol className="grid gap-3 md:grid-cols-2">
            {steps.map((step, index) => (
              <li key={step.href}>
                <Link
                  href={step.href}
                  className="flex h-full items-start gap-3 rounded-2xl border border-border bg-card p-4 transition hover:-translate-y-0.5 hover:shadow-md"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/10 text-teal-700 dark:text-teal-300">
                    <step.icon className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      {index + 1}. {step.title}
                      {step.done && <CheckCircle2 className="size-4 text-emerald-600" aria-label="Tamam" />}
                    </span>
                    <span className="text-sm text-muted-foreground">{step.text}</span>
                    <span className="text-xs font-medium tabular-nums">{step.status}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
