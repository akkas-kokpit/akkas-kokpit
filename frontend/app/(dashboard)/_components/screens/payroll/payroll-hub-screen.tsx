"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Factory, FileDown, FileSpreadsheet, HandCoins, Lock, LockOpen, ReceiptText, RefreshCw, Wallet } from "lucide-react";

import { useLiveSessionUser } from "@/components/auth/live-session-user";
import { Button } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import {
  fetchPeriodSummary,
  fetchSlipDetails,
  fetchSlips,
  formatAmount,
  generateTimesheets,
  MONTH_NAMES,
  runPayroll,
  setPaymentDate,
  setPeriodClosed,
  type PeriodSummary,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../../_lib/permissions";
import { bordroGaps, WorkplacePanel } from "./workplace-panel";
import { Input } from "@/components/ui/input";
import { PayrollTileIcon, type PayrollTileKind } from "./payroll-tile-icon";
import { errorText, Notice, PayrollActionBar, PayrollHeader, PeriodPicker, PeriodStatusBadge, usePayrollPeriod } from "./payroll-shared";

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
  const canCalculate = hasPermission(useLiveSessionUser(), "payroll:view");
  const [summary, setSummary] = useState<PeriodSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [workplaceOpen, setWorkplaceOpen] = useState(false);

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

  /** Ayın bordroları PDF olarak: ücret pusulaları ya da bordro listesi */
  function downloadMonth(kind: "slips" | "register" | "carsaf") {
    void act(kind, async () => {
      const { slips } = await fetchSlips(year, month);
      if (slips.length === 0) return { tone: "info", text: "Bu ay için hesaplanmış bordro yok. Önce bordroyu hesaplayın." };
      const details = await fetchSlipDetails(slips.map((slip) => slip.id));
      if (kind === "carsaf") await (await import("./carsaf-bordro")).downloadCarsafExcel(details);
      else {
        const pdfs = await import("./payroll-pdf");
        if (kind === "slips") await pdfs.downloadPayslipsPdf(details);
        else await pdfs.downloadPayrollRegisterPdf(details);
      }
      const done =
        kind === "slips"
          ? `${details.length} kişinin ücret pusulası indirildi.`
          : `${MONTH_NAMES[month - 1]} ${year} çarşaf bordrosu indirildi.`;
      const gaps = bordroGaps(details);
      return gaps ? { tone: "info", text: `${done} Eksik bilgi: ${gaps}` } : { tone: "success", text: done };
    });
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
      status: c
        ? c.returnedPayments
          ? `${c.returnedPayments} ödeme bankadan döndü`
          : `${c.bankExportedSlips}/${c.slips} bordro dosyada`
        : undefined,
      progress: c ? ratio(c.bankExportedSlips, c.slips) : null,
      progressLabel: "Halka: banka dosyasına giren bordro oranı",
    },
    {
      title: "Ek Ödeme ve Kesinti Fişleri",
      kind: "ekodeme",
      href: "/bordrolama/ek-odeme",
      status: c ? `${c.adjustments} kalem` : undefined,
    },
    {
      title: "Muhasebe Fişi",
      kind: "muhasebe",
      href: "/bordrolama/muhasebe",
      status: c ? (c.slips ? "Maaş tahakkuk fişi" : "Önce bordroyu hesaplayın") : undefined,
    },
    { title: "Kıdem-İhbar Listesi", kind: "kidem", href: "/bordrolama/kidem-ihbar", status: "Tazminat fişleri" },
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
    {
      title: "Ücret Kartları",
      kind: "ucret",
      href: "/bordrolama/ucret-kartlari",
      status: c ? `${c.wageCards} ücret kartı` : undefined,
    },
    { title: "Personel Parametreleri", kind: "parametre", href: "/bordrolama/parametreler", status: "Yasal rakam ve oranlar" },
    // Ayrı izin: yetkisi olmayan kartı görmez
    ...(canCalculate
      ? [{ title: "Bordro Hesaplama", kind: "hesap" as const, href: "/bordro-hesaplama", status: "Tek kişilik deneme hesabı" }]
      : []),
  ];

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        back={false}
        title="Bordrolama İşlemleri"
        description="Seçili dönemin puantajı, ek ödemeleri ve bordrosu."
        actions={<PeriodPicker year={year} month={month} onChange={setPeriod} />}
      />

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
            <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
              Maaş ödeme tarihi
              <Input
                type="date"
                className="h-8 w-40"
                value={summary.period.paymentDate ?? ""}
                disabled={busy !== null}
                onChange={(e) => {
                  const value = e.target.value || null;
                  void act("payment", async () => {
                    await setPaymentDate(year, month, value);
                    return { tone: "success", text: value ? "Maaş ödeme tarihi kaydedildi." : "Maaş ödeme tarihi silindi." };
                  });
                }}
              />
            </label>
            <Button variant="outline" size="sm" onClick={() => setWorkplaceOpen(true)}>
              <Factory aria-hidden />
              İşyeri bilgileri
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3">
            <StatCard icon={Wallet} tone="teal" label="Toplam brüt" value={formatAmount(summary.totals.gross)} />
            <StatCard icon={HandCoins} tone="emerald" label="Bankaya ödenecek" value={formatAmount(summary.totals.payable)} />
            <StatCard icon={Building2} tone="violet" label="İşveren maliyeti" value={formatAmount(summary.totals.employerCost)} />
          </div>

          <section className="rounded-2xl border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">Bordrolama İşlemleri</h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {tiles.map((tile) => (
                <li key={tile.title}>
                  <TileLink tile={tile} />
                </li>
              ))}
            </ul>
          </section>

          <PayrollActionBar>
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
              <span className="mx-1 h-6 w-px bg-border" />
              <Button variant="outline" disabled={!c?.slips || busy !== null} onClick={() => downloadMonth("carsaf")}>
                <FileSpreadsheet aria-hidden />
                Çarşaf bordro (Excel)
              </Button>
              <Button variant="outline" disabled={!c?.slips || busy !== null} onClick={() => downloadMonth("register")}>
                <FileDown aria-hidden />
                Çarşaf bordro (PDF)
              </Button>
              <Button variant="outline" disabled={!c?.slips || busy !== null} onClick={() => downloadMonth("slips")}>
                <FileDown aria-hidden />
                Ücret pusulaları (PDF)
              </Button>
          </PayrollActionBar>
        </>
      )}
      {workplaceOpen && <WorkplacePanel onClose={() => setWorkplaceOpen(false)} />}
    </div>
  );
}
