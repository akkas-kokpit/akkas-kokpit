"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Building2, HandCoins, Lock, LockOpen, ReceiptText, RefreshCw, Wallet } from "lucide-react";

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

type Tile = { title: string; href?: string; status?: string };

/** DİA'daki pencere simgesi */
function WindowIcon({ muted }: { muted?: boolean }) {
  return (
    <svg viewBox="0 0 48 40" className={cn("h-10 w-12", muted && "opacity-40")} aria-hidden>
      <rect x="1.5" y="1.5" width="45" height="37" rx="4" fill="var(--card)" stroke="currentColor" strokeWidth="3" />
      <rect x="1.5" y="1.5" width="45" height="9" rx="4" fill="#0b3f4c" />
      <circle cx="7" cy="6" r="1.3" fill="#fff" /><circle cx="11" cy="6" r="1.3" fill="#fff" /><circle cx="15" cy="6" r="1.3" fill="#fff" />
      <rect x="8" y="15" width="14" height="5" rx="1" fill="#c9d6da" />
      <rect x="26" y="15" width="14" height="5" rx="1" fill="#c9d6da" />
      <rect x="8" y="25" width="7" height="7" rx="1" fill="#1fa3b0" />
      <rect x="19" y="27" width="21" height="3" rx="1" fill="#c9d6da" />
    </svg>
  );
}

function TileLink({ tile }: { tile: Tile }) {
  const body = (
    <>
      <WindowIcon muted={!tile.href} />
      <span className="text-center text-[13px] leading-tight font-medium">{tile.title}</span>
      <span className="text-center text-[11px] text-muted-foreground">{tile.href ? tile.status : "sırada"}</span>
    </>
  );
  const base = "flex h-full flex-col items-center gap-1.5 rounded-xl p-3 text-slate-700 dark:text-slate-200";
  return tile.href ? (
    <Link href={tile.href} className={cn(base, "transition hover:bg-teal-500/10")}>{body}</Link>
  ) : (
    <div className={cn(base, "cursor-not-allowed")} title="Bu bölüm sırada">{body}</div>
  );
}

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

  const tiles: Tile[] = [
    {
      title: "Personel Puantaj Listesi",
      href: "/bordrolama/puantaj",
      status: c ? `${c.timesheets} fiş · ${c.approvedTimesheets} onaylı` : undefined,
    },
    {
      title: "Toplu Puantaj Hazırlama",
      href: "/bordrolama/toplu-puantaj",
      status: c ? `${c.wageCards} ücret kartı` : undefined,
    },
    {
      title: "Banka Maaş Ödeme Listesi",
      href: "/bordrolama/banka-maas",
      status: c ? `${c.slips} bordro` : undefined,
    },
    {
      title: "Ek Ödeme ve Kesinti Fişleri",
      href: "/bordrolama/ek-odeme",
      status: c ? `${c.adjustments} kalem` : undefined,
    },
    { title: "Kıdem-İhbar Listesi" },
    { title: "Personel İcra/Nafaka Takibi", href: "/bordrolama/icra-nafaka" },
    { title: "E-Bildirge Hazırlama", href: "/bordrolama/e-bildirge" },
    { title: "Personel Rapor Sorgulama", href: "/bordrolama/rapor-sorgulama" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Bordrolama İşlemleri"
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
                Toplu puantaj hazırla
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

          <section className="rounded-2xl border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">Bordrolama İşlemleri</h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
              {tiles.map((tile) => (
                <li key={tile.title}>
                  <TileLink tile={tile} />
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              Bordroya esas ücretler <Link href="/bordrolama/ucret-kartlari" className="underline">Ücret Kartları</Link>&apos;ndan girilir.
              Tek kişilik deneme hesabı için <Link href="/bordro-hesaplama" className="underline">Bordro Hesaplama</Link>.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
