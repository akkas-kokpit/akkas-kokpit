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

import { PayrollTileIcon, type PayrollTileKind } from "./payroll-tile-icon";
import { errorText, Notice, PayrollTabs, PeriodPicker, PeriodStatusBadge, usePayrollPeriod } from "./payroll-shared";

type Tile = {
  title: string;
  kind: PayrollTileKind;
  href?: string;
  status?: string;
  /** Halkanın doluluğu (0–1); null: ilerlemesi olmayan bölüm */
  progress?: number | null;
  /** Halkanın neyi gösterdiği (fareyle üzerine gelince) */
  progressLabel?: string;
};

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

function TileLink({ tile }: { tile: Tile }) {
  const body = (
    <>
      <PayrollTileIcon kind={tile.kind} progress={tile.progress ?? null} muted={!tile.href} />
      <span className="text-center text-[13px] leading-tight font-medium">{tile.title}</span>
      <span className="text-center text-xs text-muted-foreground">{tile.href ? tile.status : "sırada"}</span>
    </>
  );
  const base = "group flex h-full flex-col items-center gap-1.5 rounded-xl p-3 text-foreground";
  return tile.href ? (
    <Link href={tile.href} title={tile.progressLabel} className={cn(base, "transition hover:bg-muted")}>{body}</Link>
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
      kind: "puantaj",
      href: "/bordrolama/puantaj",
      status: c ? `${c.timesheets} fiş · ${c.approvedTimesheets} onaylı` : undefined,
      progress: c ? ratio(c.approvedTimesheets, c.timesheets) : null,
      progressLabel: "Halka: onaylanan puantaj oranı",
    },
    {
      title: "Toplu Puantaj Hazırlama",
      kind: "toplu",
      href: "/bordrolama/toplu-puantaj",
      status: c ? `${c.timesheets}/${c.wageCards} puantaj hazır` : undefined,
      progress: c ? ratio(c.timesheets, c.wageCards) : null,
      progressLabel: "Halka: ücret kartı olanlardan puantajı hazırlanan oranı",
    },
    {
      title: "Banka Maaş Ödeme Listesi",
      kind: "banka",
      href: "/bordrolama/banka-maas",
      status: c ? `${c.bankExportedSlips}/${c.slips} bordro dosyada` : undefined,
      progress: c ? ratio(c.bankExportedSlips, c.slips) : null,
      progressLabel: "Halka: banka dosyasına giren bordro oranı",
    },
    {
      title: "Ek Ödeme ve Kesinti Fişleri",
      kind: "ekodeme",
      href: "/bordrolama/ek-odeme",
      status: c ? `${c.adjustments} kalem` : undefined,
    },
    { title: "Kıdem-İhbar Listesi", kind: "kidem" },
    {
      title: "Personel İcra/Nafaka Takibi",
      kind: "icra",
      href: "/bordrolama/icra-nafaka",
      status: c ? `${c.activeGarnishments} aktif dosya` : undefined,
    },
    {
      title: "E-Bildirge Hazırlama",
      kind: "ebildirge",
      href: "/bordrolama/e-bildirge",
      status: c ? (c.sgkDocuments > 0 ? "Asıl belge kaydedildi" : "Belge kaydedilmedi") : undefined,
      progress: c ? (c.sgkDocuments > 0 ? 1 : 0) : null,
      progressLabel: "Halka: bu ayın asıl belgesi kaydedildiyse dolu",
    },
    {
      title: "Personel Rapor Sorgulama",
      kind: "rapor",
      href: "/bordrolama/rapor-sorgulama",
      status: c ? (c.pendingReports > 0 ? `${c.pendingReports} rapor onay bekliyor` : "Bekleyen rapor yok") : undefined,
    },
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
