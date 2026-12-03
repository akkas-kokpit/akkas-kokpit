"use client";

import { useEffect, useMemo, useState } from "react";
import { History, Upload, Wallet } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { EmptyRow, Th } from "@/components/data-table";
import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import {
  fetchPaymentCalendars,
  fetchReceivableImports,
  fetchReceivables,
  formatDateTime,
  formatMoney,
  formatMoneyShort,
  updateReceivableRules,
  type PaymentCalendars,
  type ReceivableImportSummary,
  type ReceivableList,
  type RuleSettings,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../_lib/permissions";
import { useTrainingTab } from "../training/training-context";
import { ErrorNote } from "./offers/offer-ui";
import { FirmPanel } from "./receivables/firm-dialog";
import { RiskView } from "./receivables/risk-view";
import { groupByFirm, rowUnits, unitKey, type DisplayRow } from "./receivables/rows";
import { SendDialog, sendTargets } from "./receivables/send-dialog";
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
type View = "today" | "table" | "risk";

const VIEWS: { key: View; label: string }[] = [
  { key: "today", label: "Bugün" },
  { key: "table", label: "Tüm firmalar" },
  { key: "risk", label: "Genel durum" },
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
  const [sending, setSending] = useState(false);
  /** Seçili grup şirketleri; boşsa "Tümü" (Tüm firmalar ve Genel durum) */
  const [unitSel, setUnitSel] = useState<string[]>([]);
  const [opened, setOpened] = useState<DisplayRow | null>(null);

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

  /** İşlem sonrası "yükleniyor" göstermeden yenile */
  async function refreshQuietly() {
    const key = loadKey;
    try {
      const [list, cal] = await Promise.all([fetchReceivables(importId ?? undefined), fetchPaymentCalendars().catch(() => null)]);
      setLoaded((l) => (l?.key === key ? { key, data: list, calendars: cal ?? l.calendars, error: null } : l));
    } catch {
      /* bir sonraki yenilemede düzelir */
    }
  }

  const rawRows = useMemo(() => data?.rows ?? [], [data]);
  /** Bugün: firma bütün grup şirketleriyle */
  const allFirms = useMemo(() => groupByFirm(rawRows, null), [rawRows]);
  /** Tüm firmalar / Genel durum: seçili grup şirketleri */
  const selectedFirms = useMemo(
    () => (unitSel.length ? groupByFirm(rawRows, new Set(unitSel.map(unitKey))) : allFirms),
    [rawRows, unitSel, allFirms],
  );
  const unitStats = useMemo(() => {
    const map = new Map<string, { name: string; firms: Set<string>; total: number; unsplit: boolean }>();
    const entry = (name: string) => {
      const key = unitKey(name);
      const u = map.get(key) ?? { name, firms: new Set<string>(), total: 0, unsplit: false };
      map.set(key, u);
      return u;
    };
    for (const name of data?.groupCompanies ?? []) entry(name);
    for (const r of rawRows) {
      if (r.balance <= 0) continue;
      for (const name of rowUnits(r)) {
        const u = entry(name);
        u.firms.add(r.firmRef);
        u.total += r.balance;
      }
    }
    return [...map.values()]
      .map((u) => ({ name: u.name, firms: u.firms.size, total: u.total, unsplit: u.unsplit }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  }, [rawRows, data?.groupCompanies]);
  const unknownGroup = new Set(rawRows.filter((r) => !r.unit && r.balance > 0).map((r) => r.firmRef)).size;
  const debtTotal = allFirms.reduce((s, r) => s + (r.balance > 0 ? r.balance : 0), 0);
  const debtors = allFirms.filter((r) => r.balance > 0).length;

  if (mode === "upload") {
    return (
      <ReceivableUploadView
        groupCompanies={data?.groupCompanies ?? []}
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
    <div className="flex flex-col gap-3 xl:[@media(min-height:820px)]:h-[calc(100dvh-146px)]">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border bg-card px-4 py-2.5">
        <div className="flex min-w-0 flex-col">
          <span className="text-[11px] text-muted-foreground">Tahsilat Yönetimi</span>
          <h1 className="text-lg font-semibold leading-tight tracking-tight">
            Cari Borçlar{data && current ? ` · ${formatMoneyShort(debtTotal)}` : ""}
          </h1>
        {current && (
          <span className="text-[11px] text-muted-foreground" title={current.fileName}>
            {importId ? "Eski yükleme" : "Son yükleme"} {formatDateTime(current.createdAt)} · {debtors.toLocaleString("tr-TR")} borçlu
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
            {VIEWS.map((v) => (
              <button
                key={v.key}
                type="button"
                aria-current={view === v.key ? "page" : undefined}
                onClick={() => setView(v.key)}
                className={cn(
                  "rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors",
                  view === v.key ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {v.label}
              </button>
            ))}
          </nav>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {data && !data.kapso.canSend && current && (
            <span
              className="rounded-md bg-amber-100 px-2 py-1 text-[11px] font-medium text-amber-900"
              title="Kapso bağlanınca WhatsApp gönderimi açılır. Arama sonuçları ve ödeme sözleri şimdi de girilebilir."
            >
              WhatsApp kapalı
            </span>
          )}
          {data && <RulePopover settings={data.settings} canManage={canManage} onSaved={() => void refreshQuietly()} />}
          <IconButton label="Yükleme geçmişi" onClick={() => setMode("imports")}>
            <History className="size-4" aria-hidden />
          </IconButton>
          {canImport && (
            <Button variant="outline" className="h-8 px-3 text-xs" onClick={() => setMode("upload")}>
              <Upload aria-hidden />
              Excel yükle
            </Button>
          )}
        </div>
      </header>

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

      {data && current && view === "today" && (
        <TodayView
          rows={allFirms}
          calendars={calendars}
          today={data.today}
          kapsoReady={data.kapso.canSend}
          canSend={canSend && !importId}
          canManage={canManage}
          onOpen={setOpened}
          onChanged={refreshQuietly}
          onSendAll={() => setSending(true)}
        />
      )}

      {data && current && view !== "today" && unitStats.length > 0 && (
        <UnitBar stats={unitStats} unknown={unknownGroup} selected={unitSel} onChange={setUnitSel} />
      )}

      {data && current && view === "table" && (
        <TableView
          rows={selectedFirms}
          calendars={calendars}
          onOpen={setOpened}
          openedRef={opened?.firmRef ?? null}
          fileDay={current.createdAt.slice(0, 10)}
        />
      )}

      {data && current && view === "risk" && <RiskView rows={selectedFirms} calendars={calendars} onOpen={setOpened} />}

      {data && opened && (
        <SidePanel label={`${opened.title} · firma detayı`} onClose={() => setOpened(null)} size="lg" showClose={false}>
          <FirmPanel
            key={opened.firmRef}
            row={opened}
            canManage={canManage}
            canSend={canSend}
            kapsoReady={data.kapso.canSend}
            today={data.today}
            onClose={() => setOpened(null)}
            onChanged={() => void refreshQuietly()}
          />
        </SidePanel>
      )}

      {data && (
        <SendDialog
          open={sending}
          targets={sendTargets(allFirms)}
          kapso={data.kapso}
          today={data.today}
          onClose={() => setSending(false)}
          onSent={() => void refreshQuietly()}
        />
      )}
    </div>
  );
}

/** Grup şirketi (birim: AKER, OSGB…) seçici: Excel'deki filtre gibi. Hiçbiri seçili değilse "Tümü". */
function UnitBar({
  stats,
  unknown,
  selected,
  onChange,
}: {
  stats: { name: string; firms: number; total: number; unsplit: boolean }[];
  /** Grup şirketi belirtilmemiş borçlu firma sayısı (yalnız "Tümü"nde görünür) */
  unknown: number;
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const all = selected.length === 0;
  const toggle = (name: string) =>
    onChange(selected.includes(name) ? selected.filter((u) => u !== name) : [...selected, name]);
  const chip = (active: boolean) =>
    cn(
      "flex items-baseline gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] transition-colors",
      active ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/60",
    );
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto border-b border-border px-3 py-1.5">
      <span className="shrink-0 text-[11px] font-medium text-muted-foreground">Grup şirketleri:</span>
      <button type="button" className={chip(all)} onClick={() => onChange([])}>
        <span className="font-semibold">Tümü</span>
        <span className="opacity-80">firma bazında toplam</span>
      </button>
      {stats.map((u) => (
        <button key={u.name} type="button" className={chip(selected.includes(u.name))} onClick={() => toggle(u.name)}>
          <span className="font-semibold">{u.name}</span>
          <span className="tabular-nums opacity-80">
            {u.firms}
            {u.firms > 0 && !u.unsplit && ` · ${formatMoneyShort(u.total)}`}
          </span>
        </button>
      ))}
      {unknown > 0 && (
        <span
          className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900"
          title="Bu firmaların borcu grup şirketi belirtilmeden yüklendi; yalnız Tümü'nde görünür. Excel yüklerken 'Bu dosya hangi grup şirketine ait?' seçimini yapın."
        >
          {unknown} firmanın grup şirketi belirtilmemiş
        </span>
      )}
    </div>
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
            Borç en az tutarı geçen <b>ya da</b> en az bu kadar aylık faturası biriken (aylık tutarı girilen) firmalara
            mesaj gider. &quot;Mesaj gönderme&quot; ayarlı, hatırlatma bekleyen ve cevap vermiş firmalara gitmez.
          </p>
          <RuleInput label="En az borç (TL)" value={amount} onChange={setAmount} disabled={!canManage} decimal />
          <RuleInput label="En az birikmiş ay" value={months} onChange={setMonths} disabled={!canManage} />
          <RuleInput label="Aynı firmaya tekrar (gün)" value={resend} onChange={setResend} disabled={!canManage} />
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
