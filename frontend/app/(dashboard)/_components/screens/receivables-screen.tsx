"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { History, TriangleAlert, Upload, Wallet } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { EmptyRow, Th } from "@/components/data-table";
import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import {
  clearSendBlock,
  fetchPaymentCalendars,
  fetchSendJob,
  RECEIVABLES_CHANGED_EVENT,
  fetchReceivableImports,
  fetchReceivables,
  daysSince,
  formatDateTime,
  formatDay,
  formatMoney,
  formatMoneyShort,
  collectorOf,
  updateReceivableRules,
  type PaymentCalendars,
  type ReceivableImportSummary,
  type ReceivableList,
  type RuleSettings,
  type SendBlock,
  type SendJob,
  STALE_DAYS,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../_lib/permissions";
import { useTrainingTab } from "../training/training-context";
import { ErrorNote } from "./offers/offer-ui";
import { FirmPanel } from "./receivables/firm-dialog";
import { InboxView } from "./receivables/inbox-view";
import { MessageStatsCard } from "./receivables/message-stats";
import { playMessageSound, useReceivablesLive } from "./receivables/live";
import { RiskView } from "./receivables/risk-view";
import { groupByFirm, rowUnits, unitKey, type DisplayRow } from "./receivables/rows";
import { SendDialog, sendTargets } from "./receivables/send-dialog";
import {
  AssignmentBar,
  applyAssignmentFilter,
  assignmentFilterLabels,
  type AssignmentFilter,
} from "./receivables/assignment-bar";
import { SendProgress } from "./receivables/send-progress";
import { TableView } from "./receivables/table-view";
import { TodayView } from "./receivables/today-view";
import { ReceivableUploadView } from "./receivables/upload-view";

/**
 * Tahsilat Yönetimi · Cari Borçlar. Üç görünüm:
 * - Bugün: günün iş sırası (cevap verenler, aranacaklar, mesaj gidecekler) ve
 *   sıradaki firmanın sonucu tek tıkla girilir.
 * - Tüm firmalar: son 12 ayın ödeme tablosu (kim hangi ay ödedi).
 * - Genel durum: alacağın risk dağılımı ve firma kartları.
 * Firmaya tıklayınca sağdan firma paneli açılır (WhatsApp, ayar, geçmiş).
 * Kurallar: backend/src/services/receivable-collection.service.ts
 */

type Mode = "list" | "upload" | "imports";
type View = "today" | "table" | "risk" | "whatsapp";

const VIEWS: { key: View; label: string }[] = [
  { key: "today", label: "Bugün" },
  { key: "table", label: "Tüm firmalar" },
  { key: "risk", label: "Genel durum" },
  // WhatsApp Web gibi gelen kutusu: yalnız "WhatsApp mesajı gönder" yetkisiyle
  { key: "whatsapp", label: "WhatsApp" },
];

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

export function ReceivablesScreen() {
  const user = useSessionUser();
  const canImport = hasPermission(user, "receivables:import");
  const canManage = hasPermission(user, "receivables:manage");
  const canSend = hasPermission(user, "receivables:send");

  const [mode, setMode] = useState<Mode>("list");
  const [view, setView] = useState<View>("today");
  // "Nasıl kullanılır?" açık sekmenin videosunu açsın
  useTrainingTab(VIEWS.find((item) => item.key === view)?.label);
  /** Geçmişten açılan eski yükleme; boşsa en son yükleme */
  const [importId, setImportId] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const loadKey = `${importId ?? "son"}:${reload}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    data: ReceivableList | null;
    calendars: PaymentCalendars | null;
    error: string | null;
  } | null>(null);
  const data = loaded?.key === loadKey ? loaded.data : null;
  const calendars = loaded?.key === loadKey ? loaded.calendars : null;
  const error = loaded?.key === loadKey ? loaded.error : null;
  /** Toplu gönderim penceresi: hangi sekmeden (Mesaj gidecek / Hatırlatma günü) */
  const [sending, setSending] = useState<"send" | "promise" | false>(false);
  /** Toplu gönderim işi (sunucuda arka planda) */
  const [job, setJob] = useState<SendJob | null>(null);
  const [dismissedJob, setDismissedJob] = useState<number | null>(null);
  /** Şirket sayfası: seçili grup şirketi; boşsa "Tümü" (bütün şirketler firma bazında toplam) */
  const [unitSel, setUnitSel] = useState<string | null>(null);
  const unitList = useMemo(() => (unitSel ? [unitSel] : null), [unitSel]);
  const [opened, setOpened] = useState<DisplayRow | null>(null);
  /** Firma panelinde kaydedilmemiş not varsa kapatma / başka firma açma önce sorulur */
  const leaveGuard = useRef<((proceed: () => void) => void) | null>(null);
  const withGuard = (proceed: () => void) => (leaveGuard.current ? leaveGuard.current(proceed) : proceed());
  const openFirm = (row: DisplayRow | null) => {
    if (opened && row?.firmRef === opened.firmRef) return;
    withGuard(() => setOpened(row));
  };
  /** Tahsilat takibi / sorumlu süzgeci: bütün sekmelerde geçerli */
  const [assignFilter, setAssignFilter] = useState<AssignmentFilter>({ collector: "", assignee: "" });

  useEffect(() => {
    if (mode !== "list") return;
    let cancelled = false;
    Promise.all([fetchReceivables(importId ?? undefined), fetchPaymentCalendars().catch(() => null)])
      .then(([list, cal]) => !cancelled && setLoaded({ key: loadKey, data: list, calendars: cal, error: null }))
      .catch(
        (err) =>
          !cancelled &&
          setLoaded({ key: loadKey, data: null, calendars: null, error: errorText(err, "Cari borçlar yüklenemedi.") }),
      );
    return () => {
      cancelled = true;
    };
  }, [mode, importId, loadKey]);

  // Toplu gönderim: açılışta son iş okunur; sürüyorsa 3 sn'de bir yenilenir, bitince liste tazelenir
  const jobRunning = job?.status === "RUNNING";
  useEffect(() => {
    let cancelled = false;
    fetchSendJob()
      .then((j) => !cancelled && setJob(j))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (!jobRunning) return;
    let ticks = 0;
    const timer = setInterval(() => {
      ticks++;
      fetchSendJob()
        .then((j) => {
          setJob(j);
          // Sürerken 15 sn'de bir, bitince hemen liste yenilensin (gönderilenler "Gönderildi" olur)
          if (j?.status !== "RUNNING" || ticks % 5 === 0) void refreshQuietly();
        })
        .catch(() => undefined);
    }, 3000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobRunning]);
  const showJob =
    job &&
    (job.status === "RUNNING" ||
      (job.id !== dismissedJob && Date.now() - Date.parse(job.finishedAt ?? job.createdAt) < 12 * 3_600_000));

  /** İşlem sonrası "yükleniyor" göstermeden yenile */
  async function refreshQuietly() {
    const key = loadKey;
    try {
      const [list, cal] = await Promise.all([fetchReceivables(importId ?? undefined), fetchPaymentCalendars().catch(() => null)]);
      setLoaded((l) => (l?.key === key ? { key, data: list, calendars: cal ?? l.calendars, error: null } : l));
      // Menüdeki bekleyen cevap sayısı hemen yenilensin
      window.dispatchEvent(new Event(RECEIVABLES_CHANGED_EVENT));
    } catch {
      /* bir sonraki yenilemede düzelir */
    }
  }

  // Canlı: müşteri yazınca ya da cevap görülünce / işlenince liste sayfa yenilenmeden güncellenir.
  // Yeni mesajda kısa bir ses çalar (gelen kutusundaki zil düğmesiyle kapatılır).
  useReceivablesLive(canSend && mode === "list" && !importId, (change) => {
    if (change.newReply) playMessageSound();
    if (change.newReply || change.work) void refreshQuietly();
  });

  const rawRows = useMemo(() => data?.rows ?? [], [data]);
  /** Firma bütün grup şirketleriyle (gönderim penceresi, sayılar) */
  const allFirms = useMemo(() => groupByFirm(rawRows, null), [rawRows]);
  /** Şirket sayfası: yalnız o grup şirketinin bakiyeleri */
  const selectedFirms = useMemo(
    () => (unitSel ? groupByFirm(rawRows, new Set([unitKey(unitSel)])) : allFirms),
    [rawRows, unitSel, allFirms],
  );
  const unitStats = useMemo(() => {
    const map = new Map<string, UnitStat>();
    const dates = new Map(Object.entries(data?.unitDates ?? {}).map(([k, v]) => [unitKey(k), v]));
    const entry = (name: string) => {
      const key = unitKey(name);
      const u = map.get(key) ?? { name, firms: 0, total: 0, unchecked: 0, seenAt: dates.get(key) ?? null, refs: new Set<string>() };
      map.set(key, u);
      return u;
    };
    for (const name of data?.groupCompanies ?? []) entry(name);
    for (const r of rawRows) {
      if (r.balance <= 0) continue;
      for (const name of rowUnits(r)) {
        const u = entry(name);
        u.refs.add(r.firmRef);
        u.total += r.balance;
        if (r.missing && !r.confirmedAt) u.unchecked++;
      }
    }
    return [...map.values()]
      .map((u) => ({ ...u, firms: u.refs.size }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  }, [rawRows, data?.groupCompanies, data?.unitDates]);
  /** Tahsilat takibi / sorumlu süzgecinden geçen firmalar (Bugün, Tüm firmalar, Genel durum) */
  const waPending = useMemo(() => allFirms.filter((r) => r.firm.reply).length, [allFirms]);
  const visibleFirms = useMemo(() => applyAssignmentFilter(selectedFirms, assignFilter), [selectedFirms, assignFilter]);
  /** Var olan Tahsilat Takibi değerleri (taşırken öneri) */
  const knownCollectors = useMemo(
    () =>
      [...new Set(rawRows.map((r) => collectorOf(r)).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "tr", { numeric: true }),
      ),
    [rawRows],
  );
  const bulkTargets = useMemo(() => sendTargets(visibleFirms).filter((t) => !t.reminder), [visibleFirms]);
  /** Açık firma paneli: liste yenilenince satırın güncel hâli */
  const openedRow = opened ? (selectedFirms.find((r) => r.firmRef === opened.firmRef) ?? opened) : null;
  const selectedStat = unitSel ? unitStats.find((u) => unitKey(u.name) === unitKey(unitSel)) : null;
  const unknownGroup = new Set(rawRows.filter((r) => !r.unit && r.balance > 0).map((r) => r.firmRef)).size;
  const debtTotal = visibleFirms.reduce((s, r) => s + (r.balance > 0 ? r.balance : 0), 0);
  const debtors = visibleFirms.filter((r) => r.balance > 0).length;

  if (mode === "upload") {
    return (
      <ReceivableUploadView
        groupCompanies={data?.groupCompanies ?? []}
        initialUnit={unitSel}
        collectors={knownCollectors}
        onBack={() => setMode("list")}
        onDone={() => {
          setImportId(null);
          setReload((n) => n + 1);
          setMode("list");
        }}
      />
    );
  }

  if (mode === "imports") {
    return (
      <ImportsView
        onBack={() => setMode("list")}
        onOpen={(id, isLatest) => {
          setImportId(isLatest ? null : id);
          setMode("list");
        }}
      />
    );
  }

  const current = data?.import;

  return (
    // Masaüstünde tek ekran: sayfa kaymaz; listeler kendi içinde kayar
    // Büyük ekranda (genişlik ≥1280, yükseklik ≥820) sayfa ekrana sığar; küçük ekranda sayfa normal kayar
    <div className="flex flex-col gap-2 xl:[@media(min-height:820px)]:h-[calc(100dvh-146px)]">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-xl border border-border bg-card px-4 py-1.5">
        <div className="flex min-w-0 flex-col">
          <h1 className="text-lg font-semibold leading-tight tracking-tight">
            Cari Borçlar{unitSel ? ` · ${unitSel}` : ""}
            {data && current ? ` · ${formatMoneyShort(debtTotal)}` : ""}
          </h1>
        {current && (
          <span className="text-[11px] text-muted-foreground" title={current.fileName}>
            {selectedStat?.seenAt
              ? `${unitSel} bakiyesi ${formatDateTime(selectedStat.seenAt)}`
              : `${importId ? "Eski yükleme" : "Son yükleme"} ${formatDateTime(current.createdAt)}`}{" "}
            · {debtors.toLocaleString("tr-TR")} borçlu
            {importId && (
              <button type="button" onClick={() => setImportId(null)} className="ml-1 font-medium text-primary hover:underline">
                Son yüklemeye dön
              </button>
            )}
          </span>
        )}
        </div>

        {data && current && (
          <nav className="flex rounded-lg border border-border bg-muted/40 p-0.5" aria-label="Görünüm">
            {VIEWS.filter((v) => v.key !== "whatsapp" || canSend).map((v) => (
              <button
                key={v.key}
                type="button"
                aria-current={view === v.key ? "page" : undefined}
                onClick={() => setView(v.key)}
                className={cn(
                  "rounded-md px-3 py-1 text-sm font-medium transition-colors",
                  view === v.key ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {v.label}
                {v.key === "whatsapp" && waPending > 0 && (
                  <span
                    className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-semibold text-white tabular-nums"
                    title={`${waPending} firmanın işlenmemiş WhatsApp cevabı var`}
                  >
                    {waPending}
                  </span>
                )}
              </button>
            ))}
          </nav>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {data && !data.kapso.canSend && current && (
            <span
              className="rounded-md bg-amber-100 px-2 py-1 text-[11px] font-medium text-amber-900"
              title="Kapso bağlanınca WhatsApp gönderimi açılır. Arama sonuçları ve hatırlatmalar şimdi de girilebilir."
            >
              WhatsApp kapalı
            </span>
          )}
          {data?.kapso.canSend && data.kapso.testTo && (
            <span
              className="rounded-md bg-sky-100 px-2 py-1 text-[11px] font-medium text-sky-900"
              title="KAPSO_TEST_TO dolu: hangi firmaya gönderilirse gönderilsin mesaj yalnız bu numaraya gider. Toplu gönderim kapalı."
            >
              Test modu · yalnız +{data.kapso.testTo}
            </span>
          )}
          {data && <RulePopover settings={data.settings} canManage={canManage} onSaved={() => void refreshQuietly()} />}
          <IconButton label="Yükleme geçmişi" onClick={() => setMode("imports")}>
            <History className="size-4" aria-hidden />
          </IconButton>
          {canImport && (
            <Button variant="outline" className="h-8 px-3 text-xs" onClick={() => setMode("upload")}>
              <Upload aria-hidden />
              {unitSel ? `${unitSel} Excel yükle` : "Excel yükle"}
            </Button>
          )}
        </div>
      </header>

      {data?.sendBlocks?.length ? (
        <SendBlocks
          blocks={data.sendBlocks}
          templates={data.kapso.templates}
          canManage={canManage}
          onCleared={() => void refreshQuietly()}
        />
      ) : null}

      {showJob && (
        <SendProgress job={job} canSend={canSend} onChanged={setJob} onDismiss={() => setDismissedJob(job.id)} />
      )}

      {error && <ErrorNote>{error}</ErrorNote>}
      {!data && !error && <p className="py-12 text-center text-sm text-muted-foreground">Yükleniyor…</p>}

      {data && !current && (
        <section className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card px-6 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Wallet className="size-6" aria-hidden />
          </span>
          <h2 className="text-base font-semibold">Henüz bakiye listesi yüklenmedi</h2>
          <p className="max-w-md text-sm text-muted-foreground">
            DİA&apos;dan cari bakiye listesini Excel olarak alıp yükleyin. Firmaların borçları ve günün işleri burada
            görünür.
          </p>
          {canImport && (
            <Button className="mt-2 h-10 px-4 font-semibold" onClick={() => setMode("upload")}>
              <Upload aria-hidden />
              Excel yükle
            </Button>
          )}
        </section>
      )}

      {/* Gelen kutusunda grup şirketi ve tahsilat süzgeçleri işlemez: sohbete yer kalsın diye gizlenir */}
      {data && current && unitStats.length > 0 && view !== "whatsapp" && (
        <CompanyTabs
          stats={unitStats}
          unknown={unknownGroup}
          selected={unitSel}
          today={data.today}
          onChange={setUnitSel}
        />
      )}

      {data && current && view !== "whatsapp" && (
        <AssignmentBar
          rows={selectedFirms}
          visibleRows={visibleFirms}
          filter={assignFilter}
          onFilter={setAssignFilter}
          viewAll={data.viewAll !== false}
          sendable={bulkTargets.length}
          showBulk={canSend}
          canBulkSend={canSend && !importId && data.kapso.canSend}
          bulkHint={
            !canSend
              ? null
              : importId
                ? "Eski yükleme açık"
                : !data.kapso.canSend
                  ? "WhatsApp kapalı"
                  : data.kapso.testTo
                    ? "Test modu: en fazla 3 firma, yalnız test numarasına"
                    : null
          }
          onBulkSend={() => setSending("send")}
          onAssignmentsChanged={() => void refreshQuietly()}
        />
      )}

      {data && current && data.viewAll === false && rawRows.length === 0 && (
        <p className="rounded-xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
          Size henüz firma atanmadı. Tahsilat sorumlunuz atama yapınca firmalarınız burada görünür.
        </p>
      )}

      {data && current && view === "today" && (
        <TodayView
          rows={visibleFirms}
          units={unitList}
          calendars={calendars}
          today={data.today}
          kapsoReady={data.kapso.canSend}
          canSend={canSend && !importId}
          canManage={canManage}
          onOpen={openFirm}
          onChanged={refreshQuietly}
          onSendAll={(kind) => setSending(kind)}
        />
      )}

      {data && current && view === "table" && (
        <TableView
          rows={visibleFirms}
          today={data.today}
          calendars={calendars}
          onOpen={openFirm}
          openedRef={opened?.firmRef ?? null}
          fileDay={current.createdAt.slice(0, 10)}
          outerFilters={{
            labels: assignmentFilterLabels(selectedFirms, assignFilter),
            onClear: () => setAssignFilter({ collector: "", assignee: "" }),
          }}
        />
      )}

      {data && current && view === "risk" && <MessageStatsCard live={canSend && !importId} />}
      {data && current && view === "risk" && <RiskView rows={visibleFirms} calendars={calendars} onOpen={openFirm} />}

      {data && current && view === "whatsapp" && canSend && (
        <InboxView
          rows={allFirms}
          canManage={canManage}
          canSend={canSend}
          kapsoReady={data.kapso.canSend}
          today={data.today}
          viewAll={data.viewAll !== false}
          collectors={knownCollectors}
          guardRef={leaveGuard}
          onChanged={() => void refreshQuietly()}
        />
      )}

      {data && openedRow && (
        <SidePanel
          label={`${openedRow.title} · firma detayı`}
          onClose={() => withGuard(() => setOpened(null))}
          size="lg"
          showClose={false}
        >
          <FirmPanel
            key={openedRow.firmRef}
            row={openedRow}
            canManage={canManage}
            canSend={canSend}
            kapsoReady={data.kapso.canSend}
            today={data.today}
            viewAll={data.viewAll !== false}
            collectors={knownCollectors}
            guardRef={leaveGuard}
            onClose={() => setOpened(null)}
            onChanged={() => void refreshQuietly()}
          />
        </SidePanel>
      )}

      {data && (
        <SendDialog
          open={!!sending}
          targets={sendTargets(visibleFirms).filter((t) => (sending === "promise" ? t.reminder : !t.reminder))}
          units={unitList}
          today={data.today}
          dailyLimit={data.settings.dailyLimit}
          kapso={data.kapso}
          onClose={() => setSending(false)}
          onStarted={(j) => {
            setJob(j);
            setDismissedJob(null);
          }}
        />
      )}
    </div>
  );
}

type UnitStat = {
  name: string;
  firms: number;
  total: number;
  /** Son yüklemede olmayan, kontrol edilmemiş bakiye sayısı */
  unchecked: number;
  /** Bakiyelerin en son okunduğu an */
  seenAt: string | null;
  refs: Set<string>;
};

/**
 * Şirket sayfaları: Tümü + her grup şirketi. Her sekmede borçlu sayısı, toplam,
 * bakiyenin hangi tarihli dosyadan olduğu (7 günden eskiyse sarı) ve kontrol
 * bekleyen eski bakiye sayısı görünür.
 */
function CompanyTabs({
  stats,
  unknown,
  selected,
  today,
  onChange,
}: {
  stats: UnitStat[];
  /** Grup şirketi belirtilmemiş borçlu firma sayısı (yalnız "Tümü"nde görünür) */
  unknown: number;
  selected: string | null;
  today: string;
  onChange: (next: string | null) => void;
}) {
  const tab = (active: boolean) =>
    cn(
      "flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1 text-left transition-colors",
      active ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border bg-card hover:bg-muted/50",
    );
  const totalUnchecked = stats.reduce((t, u) => t + u.unchecked, 0);
  return (
    <nav className="flex items-stretch gap-1.5 overflow-x-auto" aria-label="Grup şirketleri">
      <button type="button" className={tab(!selected)} onClick={() => onChange(null)} aria-current={!selected ? "page" : undefined}>
        <span className="text-sm font-semibold">Tümü</span>
        {(totalUnchecked > 0 || unknown > 0) && (
          <span className="text-[10px] font-medium text-amber-800">
            {[totalUnchecked > 0 && `${totalUnchecked} listede yok`, unknown > 0 && `${unknown} şirketsiz`].filter(Boolean).join(" · ")}
          </span>
        )}
      </button>
      {stats.map((u) => {
        const age = u.seenAt ? daysSince(u.seenAt, today) : null;
        const stale = age !== null && age >= STALE_DAYS;
        const active = !!selected && unitKey(selected) === unitKey(u.name);
        return (
          <button
            key={u.name}
            type="button"
            className={tab(active)}
            onClick={() => onChange(u.name)}
            aria-current={active ? "page" : undefined}
            title={u.seenAt ? `${u.name} bakiyesi ${formatDateTime(u.seenAt)} tarihli dosyadan` : `${u.name} için bakiye yüklenmedi`}
          >
            <span className="flex items-baseline gap-2">
              <span className="text-sm font-semibold">{u.name}</span>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {u.firms}
                {u.firms > 0 && ` · ${formatMoneyShort(u.total)}`}
              </span>
            </span>
            <span
              className={cn(
                "flex items-center gap-1 text-[10px]",
                !u.seenAt ? "text-muted-foreground" : stale ? "font-medium text-amber-800" : "text-muted-foreground",
              )}
            >
              {stale && <TriangleAlert className="size-3" aria-hidden />}
              {u.seenAt ? `Güncel: ${formatDay(u.seenAt).slice(0, 5)}${stale ? ` · ${age} gün önce` : ""}` : "Yüklenmedi"}
              {u.unchecked > 0 && <span className="rounded bg-amber-100 px-1 font-medium text-amber-900">{u.unchecked} listede yok</span>}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="flex size-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
    >
      {children}
    </button>
  );
}



function RulePopover({
  settings,
  canManage,
  onSaved,
}: {
  settings: RuleSettings;
  canManage: boolean;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(settings.minAmount));
  const [months, setMonths] = useState(String(settings.minMonths));
  const [resend, setResend] = useState(String(settings.resendDays));
  const [unanswered, setUnanswered] = useState(String(settings.maxUnanswered));
  const [daily, setDaily] = useState(String(settings.dailyLimit));
  const [maxAge, setMaxAge] = useState(String(settings.maxBalanceAge));
  const [minBalance, setMinBalance] = useState(String(settings.minBalance ?? 1000));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await updateReceivableRules({
        minAmount: Number(amount.replace(/\./g, "").replace(",", ".")),
        minMonths: Number(months),
        resendDays: Number(resend),
        maxUnanswered: Number(unanswered),
        dailyLimit: Number(daily),
        maxBalanceAge: Number(maxAge),
        minBalance: Number(minBalance.replace(/\./g, "").replace(",", ".")),
      });
      setOpen(false);
      onSaved();
    } catch (err) {
      setError(errorText(err, "Kaydedilemedi."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          setAmount(String(settings.minAmount));
          setMonths(String(settings.minMonths));
          setResend(String(settings.resendDays));
          setUnanswered(String(settings.maxUnanswered));
          setDaily(String(settings.dailyLimit));
          setMaxAge(String(settings.maxBalanceAge));
          setMinBalance(String(settings.minBalance ?? 1000));
          setOpen((o) => !o);
        }}
        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        title="Mesaj kuralı"
      >
        Kural: {formatMoneyShort(settings.minAmount)} · {settings.minMonths} ay
      </button>
      {open && (
        <div className="absolute right-0 top-9 z-30 flex w-80 flex-col gap-3 rounded-xl border border-border bg-popover p-4 text-xs shadow-lg">
          <p className="text-muted-foreground">
            Kural her grup şirketine ayrı bakar: o şirketteki borç en az tutarı geçiyorsa <b>ya da</b> en az bu kadar
            aylık fatura birikmişse (aylık tutarı girilen firmada) o şirketin mesajı gider; küçük bakiyeye gitmez. &quot;Mesaj gönderme&quot; ayarlı, hatırlatma bekleyen ve cevap vermiş firmalara gitmez.
          </p>
          <RuleInput label="En az borç (TL)" value={amount} onChange={setAmount} disabled={!canManage} decimal />
          <RuleInput label="En az birikmiş ay" value={months} onChange={setMonths} disabled={!canManage} />
          <RuleInput
            label="Küçük bakiye sınırı (TL)"
            value={minBalance}
            onChange={setMinBalance}
            disabled={!canManage}
            decimal
          />
          <p className="-mt-2 text-[11px] text-muted-foreground">
            Bunun altındaki borca (kuruş farkı, küçük artık) kaç aylık olursa olsun mesaj gitmez; firma &quot;Küçük
            bakiye&quot; olarak görünür.
          </p>
          <RuleInput label="Aynı firmaya tekrar (gün)" value={resend} onChange={setResend} disabled={!canManage} />
          <RuleInput
            label="Bakiye en fazla kaç günlük olsun (gün)"
            value={maxAge}
            onChange={setMaxAge}
            disabled={!canManage}
          />
          <p className="-mt-2 text-[11px] text-muted-foreground">
            Bir grup şirketinin bakiyesi bundan eski Excel&apos;den geliyorsa o şirkete mesaj gitmez; firma &quot;Excel
            bekleniyor&quot;da görünür.
          </p>
          <RuleInput
            label="Günlük WhatsApp sınırı (kişi)"
            value={daily}
            onChange={setDaily}
            disabled={!canManage}
          />
          <p className="-mt-2 text-[11px] text-muted-foreground">
            Son 24 saatte en fazla bu kadar farklı numaraya mesaj gider (WhatsApp numaranızın sınırı; Kapso panelinde
            görünür).
          </p>
          <RuleInput
            label="Kaç mesaja dönüş yoksa aransın"
            value={unanswered}
            onChange={setUnanswered}
            disabled={!canManage}
          />
          {error && <span className="text-destructive">{error}</span>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" className="h-8 px-3 text-xs" onClick={() => setOpen(false)} disabled={busy}>
              {canManage ? "Vazgeç" : "Kapat"}
            </Button>
            {canManage && (
              <Button className="h-8 px-3 text-xs" onClick={() => void save()} disabled={busy}>
                Kaydet
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function RuleInput({
  label,
  value,
  onChange,
  disabled,
  decimal,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  decimal?: boolean;
}) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <input
        inputMode={decimal ? "decimal" : "numeric"}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.replace(decimal ? /[^\d.,]/g : /\D/g, ""))}
        className="h-8 w-28 rounded-lg border border-input bg-background px-2 text-right tabular-nums disabled:opacity-70"
      />
    </label>
  );
}

/* =================================================================
 * Yükleme geçmişi
 * ================================================================= */

function ImportsView({ onBack, onOpen }: { onBack: () => void; onOpen: (id: number, isLatest: boolean) => void }) {
  const [imports, setImports] = useState<ReceivableImportSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchReceivableImports()
      .then(setImports)
      .catch((err) => setError(errorText(err, "Geçmiş yüklenemedi.")));
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          ← Cari Borçlar
        </button>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Yükleme geçmişi</h1>
        <p className="text-sm text-muted-foreground">
          Her yükleme o günün bakiye listesidir. Birine tıklayınca o günkü liste açılır.
        </p>
      </header>
      {error && <ErrorNote>{error}</ErrorNote>}
      <section className="overflow-hidden rounded-2xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <Th>Tarih</Th>
              <Th>Dosya</Th>
              <Th>Yükleyen</Th>
              <Th className="text-right">Borçlu</Th>
              <Th className="text-right">Toplam borç</Th>
              <Th className="text-right">Cep no olan</Th>
            </tr>
          </thead>
          <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:px-[18px] [&_td]:py-2.5">
            {!imports ? (
              <EmptyRow colSpan={6}>{error ? "–" : "Yükleniyor…"}</EmptyRow>
            ) : imports.length === 0 ? (
              <EmptyRow colSpan={6}>Henüz yükleme yok.</EmptyRow>
            ) : (
              imports.map((i, index) => (
                <tr key={i.id} onClick={() => onOpen(i.id, index === 0)} className="cursor-pointer hover:bg-muted/40">
                  <td className="whitespace-nowrap">
                    {formatDateTime(i.createdAt)}
                    {index === 0 && (
                      <span className="ml-2 rounded-md bg-accent px-1.5 py-0.5 text-xs text-accent-foreground">Güncel</span>
                    )}
                  </td>
                  <td>{i.fileName}</td>
                  <td>{i.createdBy ?? "Terminal"}</td>
                  <td className="text-right tabular-nums">{i.debtorCount}</td>
                  <td className="text-right font-medium tabular-nums">{formatMoney(i.totalDebt)}</td>
                  <td className="text-right tabular-nums">{i.withMobile}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/** Meta gönderimi durdurduysa (Kapso ayrı bildirim göndermez; gönderim hatasından anlaşılır) */
function SendBlocks({
  blocks,
  templates,
  canManage,
  onCleared,
}: {
  blocks: SendBlock[];
  templates: Record<string, string>;
  canManage: boolean;
  onCleared: () => void;
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unitOf = (template: string) => Object.entries(templates).find(([, t]) => t === template)?.[0] ?? template;
  const time = (iso: string) =>
    new Date(iso).toLocaleString("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
      {blocks.map((b) => (
        <div key={b.id} className="flex flex-wrap items-start gap-2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">
            <b>{b.template ? `${unitOf(b.template)} WhatsApp şablonu durduruldu` : "WhatsApp gönderimi durduruldu"}:</b>{" "}
            {b.reason} (Meta kodu {b.code}). {time(b.until)}&apos;a kadar{" "}
            {b.template ? "bu şablonla mesaj gitmez; diğer şirketlerin mesajları gider." : "hiç mesaj gitmez."} Kapso / WhatsApp
            Manager&apos;da şablonun ve numaranın kalite durumuna bakın; çok engelleme ya da şikâyet varsa mesaj metnini
            yumuşatın.
          </p>
          {canManage && (
            <Button
              variant="outline"
              className="h-7 border-red-300 bg-white px-2 text-xs"
              disabled={busy !== null}
              title="Meta engeli kaldırdıysa erken açın (kalkmadıysa ilk mesajda yine durur)"
              onClick={async () => {
                setBusy(b.id);
                setError(null);
                try {
                  await clearSendBlock(b.id);
                  onCleared();
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Kaldırılamadı.");
                } finally {
                  setBusy(null);
                }
              }}
            >
              Engeli kaldır
            </Button>
          )}
        </div>
      ))}
      {error && <p className="text-xs">{error}</p>}
    </section>
  );
}
