"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  History,
  MessageCircle,
  Phone,
  Search,
  Upload,
  Wallet,
  X,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { EmptyRow, Pagination, paginate, Th } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import {
  downloadReceivablesExcel,
  fetchReceivableImports,
  fetchReceivables,
  formatDate,
  formatDateTime,
  formatMobile,
  formatMoney,
  formatMoneyShort,
  MODE_LABELS,
  paymentLabel,
  updateReceivableRules,
  type DecisionStatus,
  type ReceivableImportSummary,
  type ReceivableList,
  type ReceivableRow,
  type RuleSettings,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../_lib/permissions";
import { ErrorNote } from "./offers/offer-ui";
import { DecisionBadge, LastMessageLine } from "./receivables/decision-badge";
import { SendDialog, sendTargets } from "./receivables/send-dialog";
import { FirmPanel } from "./receivables/firm-dialog";
import { ReceivableUploadView } from "./receivables/upload-view";

/**
 * Cari Borçlar: DİA'dan yüklenen son bakiye listesi.
 * - Filtre ve sıralama ekranda yapılır (bütün satırlar bir kerede gelir).
 * - "Değişim": bir önceki yüklemeye göre bakiye farkı (ödeme yapıldı mı).
 * - Satıra tıklayınca firmanın yüklemeler boyunca bakiyesi açılır.
 * - "Mesaj" sütunu: firma bazında kural sonucu (gidecek / bekliyor / gönderilmez…).
 *   Kurallar: backend/src/services/receivable-collection.service.ts
 * - Excel yükleme ayrı izin: "receivables:import"; tahsilat ayarı ve hatırlatma "receivables:manage".
 * Sonraki adım: seçilen firmalara Kapso ile WhatsApp tahsilat mesajı ve mesaj durumu.
 */

const PAGE_SIZE = 100;

type Mode = "list" | "upload" | "imports";
type Overdue = "all" | "notdue" | "1-30" | "30+" | "60+" | "90+" | "unknown";
type PhoneFilter = "all" | "mobile" | "nomobile";
type MatchFilter = "all" | "unmatched";
type Change = "all" | "decreased" | "increased" | "new";
type SortKey = "balance" | "overdue" | "title" | "change";
type MessageFilter = "all" | "will_send" | DecisionStatus;
type Alert = "all" | "unpaid2" | "unpaid3" | "unpaid6" | "no_response" | "answered";

const ALERT_LABELS: Record<Alert, string> = {
  all: "Tüm uyarılar",
  unpaid2: "2+ aydır ödeme yok",
  unpaid3: "3+ aydır ödeme yok",
  unpaid6: "6+ aydır ödeme yok",
  no_response: "Mesaja hiç dönüş yok",
  answered: "Daha önce cevap vermiş",
};

/** Liste satırı: firma, seçili grup şirketlerinin toplamı */
type DisplayRow = ReceivableRow & {
  parts: { unit: string | null; balance: number }[];
  /** Bakiye grup şirketlerine bölünemedi (dosyada sütun yok): grup şirketi Kokpit kaydından */
  unsplit: boolean;
};

const unitKey = (u: string) => u.toLocaleUpperCase("tr-TR").trim();

/** Satırın grup şirketleri: dosyada varsa o, yoksa Kokpit firma kaydı */
const rowUnits = (r: ReceivableRow) => (r.unit ? [r.unit] : (r.customerUnits ?? []));

/**
 * Seçili birimlerin satırlarını firma başına tek satırda toplar ("Tümü" seçiliyse
 * bütün birimler). Bakiye ve önceki bakiye toplanır; vade en eski, gecikme en uzun.
 */
function groupByFirm(rows: ReceivableRow[], units: Set<string> | null, hasPrevious: boolean): DisplayRow[] {
  const map = new Map<string, DisplayRow>();
  for (const r of rows) {
    if (units && !rowUnits(r).some((u) => units.has(unitKey(u)))) continue;
    const g = map.get(r.firmRef);
    if (!g) {
      map.set(r.firmRef, { ...r, parts: [{ unit: r.unit, balance: r.balance }], unsplit: !r.unit });
      continue;
    }
    g.parts.push({ unit: r.unit, balance: r.balance });
    g.balance = Math.round((g.balance + r.balance) * 100) / 100;
    if (hasPrevious) {
      g.previousBalance =
        g.previousBalance === null && r.previousBalance === null
          ? null
          : Math.round(((g.previousBalance ?? 0) + (r.previousBalance ?? 0)) * 100) / 100;
    }
    if (r.overdueAmount !== null) g.overdueAmount = (g.overdueAmount ?? 0) + r.overdueAmount;
    if (r.dueDate && (!g.dueDate || r.dueDate < g.dueDate)) g.dueDate = r.dueDate;
    if (r.overdueDays !== null && (g.overdueDays === null || r.overdueDays > g.overdueDays)) g.overdueDays = r.overdueDays;
    g.mobile ??= r.mobile;
    g.phoneRaw ??= r.phoneRaw;
    if (r.code && g.code && !g.code.split(", ").includes(r.code)) g.code = `${g.code}, ${r.code}`;
    g.code ??= r.code;
  }
  for (const g of map.values()) {
    g.parts.sort((a, b) => b.balance - a.balance);
    g.unit = g.parts.map((p) => p.unit).filter(Boolean).join(", ") || null;
    g.unsplit = g.parts.every((p) => !p.unit);
  }
  return [...map.values()];
}

function matchesAlert(r: DisplayRow, alert: Alert) {
  const months = r.payment?.months ?? 0;
  switch (alert) {
    case "all":
      return true;
    case "unpaid2":
      return months >= 2;
    case "unpaid3":
      return months >= 3;
    case "unpaid6":
      return months >= 6;
    case "no_response":
      return r.firm.contact.sent > 0 && r.firm.contact.replies === 0;
    case "answered":
      return r.firm.contact.replies > 0;
  }
}

/** "3 mesaj · dönüş yok" */
function contactLabel(c: ReceivableRow["firm"]["contact"]): string | null {
  if (c.sent === 0) return null;
  if (c.replies === 0) return `${c.sent} mesaj · dönüş yok`;
  if (c.unanswered > 0) return `son ${c.unanswered} mesaja dönüş yok`;
  return null;
}

const MESSAGE_LABELS: Record<MessageFilter, string> = {
  all: "Tüm mesaj durumları",
  will_send: "Mesaj gidecek (hepsi)",
  replied: "Cevap verenler",
  recent: "Yakında gönderilen",
  send: "Kurala uyan",
  remind_today: "Bugün hatırlatılacak",
  waiting: "Hatırlatma / söz bekleyen",
  no_mobile: "Gidecekti, numara yok",
  call: "Aranacak",
  no_message: "Mesaj gönderilmez",
  below: "Kurala uymuyor",
  no_debt: "Borcu yok",
};

const willSend = (s: DecisionStatus) => s === "send" || s === "remind_today";

const OVERDUE_LABELS: Record<Overdue, string> = {
  all: "Tüm vadeler",
  notdue: "Vadesi gelmemiş",
  "1-30": "1–30 gün geçmiş",
  "30+": "30+ gün geçmiş",
  "60+": "60+ gün geçmiş",
  "90+": "90+ gün geçmiş",
  unknown: "Vadesi bilinmeyen",
};

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

const normalize = (value: string) =>
  value
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşü]/g, (ch) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" })[ch] ?? ch)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function matchesOverdue(days: number | null, filter: Overdue) {
  switch (filter) {
    case "all":
      return true;
    case "unknown":
      return days === null;
    case "notdue":
      return days !== null && days <= 0;
    case "1-30":
      return days !== null && days >= 1 && days <= 30;
    case "30+":
      return days !== null && days > 30;
    case "60+":
      return days !== null && days > 60;
    case "90+":
      return days !== null && days > 90;
  }
}

/** Önceki yüklemeye göre fark; önceki yükleme yoksa null */
const changeOf = (r: ReceivableRow, hasPrevious: boolean) =>
  !hasPrevious ? null : r.previousBalance === null ? "new" : Math.round((r.balance - r.previousBalance) * 100) / 100;

export function ReceivablesScreen() {
  const user = useSessionUser();
  const canImport = hasPermission(user, "receivables:import");
  const canManage = hasPermission(user, "receivables:manage");
  const canSend = hasPermission(user, "receivables:send");
  const [sending, setSending] = useState(false);

  const [mode, setMode] = useState<Mode>("list");
  /** Geçmişten açılan eski yükleme; boşsa en son yükleme */
  const [importId, setImportId] = useState<number | null>(null);
  /** Yüklemeden sonra listeyi yeniden çekmek için */
  const [reload, setReload] = useState(0);
  const loadKey = `${importId ?? "son"}:${reload}`;
  const [loaded, setLoaded] = useState<{ key: string; data: ReceivableList | null; error: string | null } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Başka bir yükleme seçilince eski liste gösterilmez
  const data = loaded?.key === loadKey ? loaded.data : null;
  const error = actionError ?? (loaded?.key === loadKey ? loaded.error : null);
  const [exporting, setExporting] = useState(false);

  const [query, setQuery] = useState("");
  /** Seçili birimler; boşsa "Tümü" */
  const [unitSel, setUnitSel] = useState<string[]>([]);
  const [alert, setAlert] = useState<Alert>("all");
  const [overdue, setOverdue] = useState<Overdue>("all");
  const [phone, setPhone] = useState<PhoneFilter>("all");
  const [match, setMatch] = useState<MatchFilter>("all");
  const [message, setMessage] = useState<MessageFilter>("all");
  const [change, setChange] = useState<Change>("all");
  const [minAmount, setMinAmount] = useState("");
  const [showCredit, setShowCredit] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "balance", desc: true });
  const [page, setPage] = useState(1);
  const [opened, setOpened] = useState<DisplayRow | null>(null);

  useEffect(() => {
    if (mode !== "list") return;
    let cancelled = false;
    fetchReceivables(importId ?? undefined)
      .then((list) => !cancelled && setLoaded({ key: loadKey, data: list, error: null }))
      .catch(
        (err) =>
          !cancelled && setLoaded({ key: loadKey, data: null, error: errorText(err, "Cari borçlar yüklenemedi.") }),
      );
    return () => {
      cancelled = true;
    };
  }, [mode, importId, loadKey]);

  /** Firma ayarı değişince listeyi "yükleniyor" göstermeden yenile */
  function refreshQuietly() {
    const key = loadKey;
    fetchReceivables(importId ?? undefined)
      .then((list) => setLoaded((l) => (l?.key === key ? { key, data: list, error: null } : l)))
      .catch(() => undefined);
  }

  const rawRows = useMemo(() => data?.rows ?? [], [data]);
  const hasPrevious = !!data?.previous;
  // Firma başına tek satır: "Tümü"nde bütün birimler toplanır, birim seçiliyse yalnız o birimler
  const rows = useMemo(
    () => groupByFirm(rawRows, unitSel.length ? new Set(unitSel.map(unitKey)) : null, hasPrevious),
    [rawRows, unitSel, hasPrevious],
  );
  const debtors = useMemo(() => rows.filter((r) => r.balance > 0), [rows]);
  /** Birimler: firma sayısı ve borç toplamı (seçimden bağımsız) */
  const unitStats = useMemo(() => {
    // Seçicide her zaman Kokpit'teki grup şirketleri; dosyada başka ad varsa o da eklenir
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
        u.unsplit ||= !r.unit;
      }
    }
    return [...map.values()]
      .map((u) => ({ name: u.name, firms: u.firms.size, total: u.total, unsplit: u.unsplit }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  }, [rawRows, data?.groupCompanies]);
  /** Bakiye dosyasında grup şirketi sütunu yok */
  const groupsFromKokpit = rawRows.length > 0 && rawRows.every((r) => !r.unit);
  const units = useMemo(() => [...new Set(rawRows.map((r) => r.unit).filter((u): u is string => !!u))], [rawRows]);

  const filtered = useMemo(() => {
    const q = normalize(query);
    const min = Number(minAmount.replace(/\./g, "").replace(",", "."));
    return rows.filter((r) => {
      if (!showCredit && r.balance <= 0) return false;
      if (!matchesAlert(r, alert)) return false;
      if (!matchesOverdue(r.overdueDays, overdue)) return false;
      if (phone === "mobile" && !r.mobile) return false;
      if (phone === "nomobile" && r.mobile) return false;
      if (match === "unmatched" && r.customerId) return false;
      if (message === "will_send" && !willSend(r.decision.status)) return false;
      if (message !== "all" && message !== "will_send" && r.decision.status !== message) return false;
      if (minAmount && Number.isFinite(min) && r.balance < min) return false;
      if (change !== "all") {
        const c = changeOf(r, hasPrevious);
        if (change === "new" && c !== "new") return false;
        if (change === "decreased" && !(typeof c === "number" && c < 0)) return false;
        if (change === "increased" && !(typeof c === "number" && c > 0)) return false;
      }
      if (q) {
        const text = normalize([r.title, r.customerName, r.code, r.taxNumber].filter(Boolean).join(" "));
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [rows, query, alert, overdue, phone, match, message, change, minAmount, showCredit, hasPrevious]);

  const sorted = useMemo(() => {
    const dir = sort.desc ? -1 : 1;
    const num = (v: number | null | "new") => (v === null ? -Infinity : v === "new" ? Infinity : v);
    return [...filtered].sort((a, b) => {
      switch (sort.key) {
        case "balance":
          return (a.balance - b.balance) * dir;
        case "overdue":
          return (num(a.overdueDays) - num(b.overdueDays)) * dir || b.balance - a.balance;
        case "change":
          return (num(changeOf(a, hasPrevious)) - num(changeOf(b, hasPrevious))) * dir;
        case "title":
          return a.title.localeCompare(b.title, "tr") * dir;
      }
    });
  }, [filtered, sort, hasPrevious]);

  const totals = useMemo(() => {
    const sum = (list: ReceivableRow[]) => list.reduce((s, r) => s + r.balance, 0);
    const over90 = debtors.filter((r) => (r.overdueDays ?? 0) > 90);
    const decreased = debtors.filter((r) => {
      const c = changeOf(r, hasPrevious);
      return typeof c === "number" && c < 0;
    });
    // Mesaj durumu firma bazında: aynı firmanın birim satırları bir kez sayılır
    const firms = new Map<string, DecisionStatus>();
    for (const r of debtors) firms.set(r.firmRef, r.decision.status);
    const countStatus = (...statuses: DecisionStatus[]) =>
      [...firms.values()].filter((st) => statuses.includes(st)).length;
    return {
      willSend: countStatus("send", "remind_today"),
      unpaid3: debtors.filter((r) => (r.payment?.months ?? 0) >= 3).length,
      replied: countStatus("replied"),
      remindToday: countStatus("remind_today"),
      waiting: countStatus("waiting"),
      noMobileWouldSend: countStatus("no_mobile"),
      toCall: countStatus("call"),
      debt: sum(debtors),
      over90: { count: over90.length, sum: sum(over90) },
      noMobile: debtors.filter((r) => !r.mobile).length,
      unmatched: debtors.filter((r) => !r.customerId).length,
      decreased: decreased.length,
      filteredSum: filtered.reduce((s, r) => s + r.balance, 0),
    };
  }, [debtors, filtered, hasPrevious]);

  const { pageRows, pageCount, currentPage, pageStart } = paginate(sorted, page, PAGE_SIZE);
  const anyFilter =
    !!query ||
    alert !== "all" ||
    overdue !== "all" ||
    phone !== "all" ||
    match !== "all" ||
    message !== "all" ||
    change !== "all" ||
    !!minAmount ||
    showCredit;

  function resetFilters() {
    setQuery("");
    setAlert("all");
    setOverdue("all");
    setPhone("all");
    setMatch("all");
    setMessage("all");
    setChange("all");
    setMinAmount("");
    setShowCredit(false);
    setPage(1);
  }

  /** Filtre değişince ilk sayfaya dön */
  const withReset =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== "title" }));
  }

  async function exportExcel() {
    setExporting(true);
    setActionError(null);
    try {
      const day = data?.import ? data.import.createdAt.slice(0, 10) : "liste";
      await downloadReceivablesExcel(sorted, `cari-borclar-${day}.xlsx`);
    } catch (err) {
      setActionError(errorText(err, "Excel oluşturulamadı."));
    } finally {
      setExporting(false);
    }
  }

  if (mode === "upload") {
    return (
      <ReceivableUploadView
        onBack={() => setMode("list")}
        onDone={() => {
          setImportId(null);
          setReload((n) => n + 1);
          resetFilters();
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
          setPage(1);
          setMode("list");
        }}
      />
    );
  }

  const current = data?.import;
  const sendCount = sendTargets(sorted).length;
  // Dosyada olmayan bilgilerin sütunu gösterilmez (yer kazanmak için)
  const showDue = rows.some((r) => r.dueDate || r.overdueDays !== null);
  const colCount = 3 + (showDue ? 1 : 0);
  const kpiFilter = (set: () => void) => () => {
    resetFilters();
    set();
  };

  return (
    // Masaüstünde tek ekran: sayfa kaymaz; liste ve firma paneli kendi içinde kayar
    <div className="flex flex-col gap-3 md:h-[calc(100dvh-146px)] md:min-h-[560px]">
      {/* Üst şerit: başlık, özet rakamlar, işlemler */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-card px-4 py-2.5">
        <div className="flex min-w-0 max-w-[260px] flex-col">
          <h1 className="text-lg font-semibold leading-tight tracking-tight">Cari Borçlar</h1>
          {current ? (
            <span className="truncate text-[11px] text-muted-foreground">
              {importId ? "Eski yükleme" : "Son yükleme"}: {formatDateTime(current.createdAt)} · {current.fileName} ·{" "}
              {current.createdBy ?? "Terminal"}
              {importId && (
                <button type="button" onClick={() => setImportId(null)} className="ml-1 font-medium text-primary hover:underline">
                  Son yüklemeye dön
                </button>
              )}
            </span>
          ) : (
            <span className="text-[11px] text-muted-foreground">DİA bakiye listesi</span>
          )}
        </div>

        {data && current && (
          <div className="flex flex-1 flex-wrap items-stretch gap-1">
            <Kpi label={`Toplam borç · ${debtors.length}`} value={formatMoneyShort(totals.debt)} active={!anyFilter} onClick={resetFilters} />
            <Kpi
              label="Mesaj gidecek"
              value={totals.willSend}
              tone="good"
              active={message === "will_send"}
              onClick={kpiFilter(() => setMessage("will_send"))}
            />
            <Kpi label="Cevap verdi" value={totals.replied} tone="danger" active={message === "replied"} onClick={kpiFilter(() => setMessage("replied"))} />
            <Kpi label="Söz / hatırlatma" value={totals.waiting} active={message === "waiting"} onClick={kpiFilter(() => setMessage("waiting"))} />
            <Kpi
              label="3+ ay ödemesiz"
              value={totals.unpaid3}
              tone="danger"
              active={alert === "unpaid3"}
              onClick={kpiFilter(() => setAlert("unpaid3"))}
            />
            <Kpi label="Numara yok" value={totals.noMobileWouldSend} tone="warn" active={message === "no_mobile"} onClick={kpiFilter(() => setMessage("no_mobile"))} />
            <Kpi label="Aranacak" value={totals.toCall} active={message === "call"} onClick={kpiFilter(() => setMessage("call"))} />
            <Kpi
              label="Borcu azalan"
              value={hasPrevious ? totals.decreased : "–"}
              active={change === "decreased"}
              disabled={!hasPrevious}
              onClick={kpiFilter(() => setChange("decreased"))}
            />
          </div>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <IconButton label="Yükleme geçmişi" onClick={() => setMode("imports")}>
            <History className="size-4" aria-hidden />
          </IconButton>
          {canImport && (
            <Button variant="outline" className="h-8 px-3 text-xs" onClick={() => setMode("upload")}>
              <Upload aria-hidden />
              Yükle
            </Button>
          )}
          {canSend && current && !importId && (
            <Button
              className="h-8 px-3 text-xs font-semibold"
              disabled={sendCount === 0}
              onClick={() => setSending(true)}
              title={data && !data.kapso.canSend ? "Kapso bağlantısı sunucuda ayarlanmadı" : undefined}
            >
              <MessageCircle aria-hidden />
              Gönder ({sendCount.toLocaleString("tr-TR")})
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
            DİA&apos;dan cari bakiye listesini Excel olarak alıp yükleyin. Firmaların borçları, vadeleri ve
            WhatsApp numaraları burada listelenir.
          </p>
          {canImport && (
            <Button className="mt-2 h-10 px-4 font-semibold" onClick={() => setMode("upload")}>
              <Upload aria-hidden />
              Excel yükle
            </Button>
          )}
        </section>
      )}

      {data && current && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
          {/* Liste */}
          <section className="flex min-h-[420px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card lg:min-h-0">
            {unitStats.length > 0 && (
              <UnitBar
                stats={unitStats}
                fromKokpit={groupsFromKokpit}
                selected={unitSel}
                onChange={(next) => {
                  setUnitSel(next);
                  setPage(1);
                }}
              />
            )}
            <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
              <label className="flex h-8 w-full items-center gap-2 rounded-lg border border-input bg-background px-2 focus-within:ring-2 focus-within:ring-ring sm:w-44">
                <Search className="size-3.5 text-muted-foreground" aria-hidden />
                <span className="sr-only">Firma ara</span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => withReset(setQuery)(e.target.value)}
                  placeholder="Ünvan, cari kodu, vergi no…"
                  className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                />
              </label>
              <Select label="Mesaj" value={message} onChange={(v) => withReset(setMessage)(v as MessageFilter)}>
                {(Object.keys(MESSAGE_LABELS) as MessageFilter[]).map((k) => (
                  <option key={k} value={k}>
                    {MESSAGE_LABELS[k]}
                  </option>
                ))}
              </Select>
              <Select label="Uyarı" value={alert} onChange={(v) => withReset(setAlert)(v as Alert)}>
                {(Object.keys(ALERT_LABELS) as Alert[]).map((k) => (
                  <option key={k} value={k}>
                    {ALERT_LABELS[k]}
                  </option>
                ))}
              </Select>
              {showDue && (
                <Select label="Vade" value={overdue} onChange={(v) => withReset(setOverdue)(v as Overdue)}>
                  {(Object.keys(OVERDUE_LABELS) as Overdue[]).map((k) => (
                    <option key={k} value={k}>
                      {OVERDUE_LABELS[k]}
                    </option>
                  ))}
                </Select>
              )}
              <Select label="Telefon" value={phone} onChange={(v) => withReset(setPhone)(v as PhoneFilter)}>
                <option value="all">Tüm telefonlar</option>
                <option value="mobile">Cep var</option>
                <option value="nomobile">Cep yok</option>
              </Select>
              <Select label="Kokpit kaydı" value={match} onChange={(v) => withReset(setMatch)(v as MatchFilter)}>
                <option value="all">Tüm firmalar</option>
                <option value="unmatched">Kokpit&apos;te yok</option>
              </Select>
              {hasPrevious && (
                <Select label="Değişim" value={change} onChange={(v) => withReset(setChange)(v as Change)}>
                  <option value="all">Tüm değişimler</option>
                  <option value="decreased">Borcu azalan</option>
                  <option value="increased">Borcu artan</option>
                  <option value="new">Yeni borçlu</option>
                </Select>
              )}
              <label className="flex h-8 items-center gap-1 rounded-lg border border-input bg-background px-2 text-[11px]">
                <span className="text-muted-foreground">En az</span>
                <input
                  inputMode="decimal"
                  value={minAmount}
                  onChange={(e) => withReset(setMinAmount)(e.target.value.replace(/[^\d.,]/g, ""))}
                  placeholder="0"
                  className="w-12 bg-transparent text-right text-xs tabular-nums outline-none"
                />
                <span className="text-muted-foreground">TL</span>
              </label>
              <label className="flex h-8 items-center gap-1.5 px-1 text-[11px]">
                <input type="checkbox" checked={showCredit} onChange={(e) => withReset(setShowCredit)(e.target.checked)} />
                Alacaklılar
              </label>
              {anyFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-8 items-center gap-1 px-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" aria-hidden />
                  Temizle
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-muted/30 px-3 py-1 text-[11px] text-muted-foreground">
              <span>
                <b className="text-foreground">{sorted.length.toLocaleString("tr-TR")}</b> kayıt · toplam{" "}
                <b className="text-foreground">{formatMoney(totals.filteredSum)}</b> ·{" "}
                {sorted.filter((r) => r.mobile).length.toLocaleString("tr-TR")} WhatsApp numaralı ·{" "}
                {sorted.filter((r) => willSend(r.decision.status)).length.toLocaleString("tr-TR")} mesaj gidecek
              </span>
              <div className="ml-auto flex items-center gap-1.5">
                <RulePopover settings={data.settings} canManage={canManage} onSaved={refreshQuietly} />
                <button
                  type="button"
                  onClick={() => void exportExcel()}
                  disabled={exporting || sorted.length === 0}
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-card px-2 hover:text-foreground disabled:opacity-40"
                >
                  <Download className="size-3" aria-hidden />
                  {exporting ? "Hazırlanıyor…" : "Excel"}
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="text-[11px] text-muted-foreground">
                  <tr className="[&>th]:px-3 [&>th]:py-2">
                    <Th>
                      <SortButton label="Firma" active={sort.key === "title"} desc={sort.desc} onClick={() => toggleSort("title")} />
                    </Th>
                    <Th className="text-right">
                      <span className="inline-flex gap-2">
                        <SortButton label="Bakiye" active={sort.key === "balance"} desc={sort.desc} onClick={() => toggleSort("balance")} />
                        {hasPrevious && (
                          <SortButton label="Değişim" active={sort.key === "change"} desc={sort.desc} onClick={() => toggleSort("change")} />
                        )}
                      </span>
                    </Th>
                    {showDue && (
                      <Th>
                        <SortButton label="Vade" active={sort.key === "overdue"} desc={sort.desc} onClick={() => toggleSort("overdue")} />
                      </Th>
                    )}
                    <Th>WhatsApp / mesaj</Th>
                  </tr>
                </thead>
                <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:px-3 [&_td]:py-1.5 [&_td]:align-middle">
                  {pageRows.length === 0 ? (
                    <EmptyRow colSpan={colCount}>Filtreye uyan kayıt yok.</EmptyRow>
                  ) : (
                    pageRows.map((r) => {
                      const selected = opened?.id === r.id;
                      const unitText =
                        r.parts.length > 1
                          ? r.parts.map((p) => `${p.unit ?? "–"} ${formatMoneyShort(p.balance)}`).join(" · ")
                          : r.unit
                            ? r.unit
                            : r.customerUnits?.length
                              ? r.customerUnits.join(", ")
                              : null;
                      const sub = [r.code, unitText].filter(Boolean);
                      const unpaid = paymentLabel(r.payment);
                      const noReply = contactLabel(r.firm.contact);
                      return (
                        <tr
                          key={r.id}
                          onClick={() => setOpened(r)}
                          className={cn(
                            "cursor-pointer transition-colors hover:bg-muted/40",
                            selected && "bg-accent/60 hover:bg-accent/60",
                          )}
                        >
                          <td className="max-w-0 w-[42%]">
                            <div className="truncate font-medium" title={r.title}>
                              {r.title}
                            </div>
                            <div className="flex gap-x-2 truncate text-[11px] text-muted-foreground">
                              {sub.length > 0 && <span>{sub.join(" · ")}</span>}
                              {!r.customerId && <span className="text-amber-700">Kokpit&apos;te yok</span>}
                              {r.firm.mode !== "NORMAL" && <span className="text-violet-700">{MODE_LABELS[r.firm.mode]}</span>}
                            </div>
                            {(unpaid || noReply) && (
                              <div className="flex gap-1.5 truncate text-[10px] font-medium">
                                {unpaid && (
                                  <span className={cn("rounded px-1", (r.payment?.months ?? 0) >= 3 ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900")}>
                                    {unpaid}
                                  </span>
                                )}
                                {noReply && <span className="rounded bg-slate-100 px-1 text-slate-700">{noReply}</span>}
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap text-right">
                            <div className={cn("font-semibold tabular-nums", r.balance < 0 && "text-emerald-700")}>
                              {formatMoney(r.balance)}
                            </div>
                            {hasPrevious && (
                              <div className="text-[11px] tabular-nums">
                                <ChangeCell value={changeOf(r, hasPrevious)} />
                              </div>
                            )}
                          </td>
                          {showDue && (
                            <td className="whitespace-nowrap">
                              <OverdueCell dueDate={r.dueDate} days={r.overdueDays} />
                            </td>
                          )}
                          <td className="max-w-0 w-[38%]">
                            <div className="flex items-center gap-x-2 overflow-hidden whitespace-nowrap">
                              <DecisionBadge decision={r.decision} />
                              {r.firm.lastMessage && <LastMessageLine message={r.firm.lastMessage} />}
                            </div>
                            <div className="flex items-center gap-x-2 overflow-hidden whitespace-nowrap text-[11px]">
                              {r.mobile ? (
                                <span className="inline-flex shrink-0 items-center gap-1">
                                  <Phone className="size-3 text-emerald-600" aria-hidden />
                                  {formatMobile(r.mobile)}
                                </span>
                              ) : (
                                <span className="shrink-0 text-amber-700" title={r.phoneRaw ?? undefined}>
                                  {r.phoneRaw ? "Sabit hat" : "Telefon yok"}
                                </span>
                              )}
                              {r.firm.reply?.text ? (
                                <span className="truncate text-rose-800" title={r.firm.reply.text}>
                                  “{r.firm.reply.text}”
                                </span>
                              ) : (
                                r.decision.reason && (
                                  <span className="truncate text-muted-foreground" title={r.decision.reason}>
                                    {r.decision.reason}
                                  </span>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              page={currentPage}
              pageCount={pageCount}
              from={sorted.length ? pageStart + 1 : 0}
              to={pageStart + pageRows.length}
              total={sorted.length}
              unit="kayıt"
              onChange={setPage}
            />
          </section>

          {/* Firma paneli */}
          <aside className="flex min-h-[420px] w-full shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-card lg:min-h-0 lg:w-[350px] xl:w-[390px] 2xl:w-[480px]">
            {opened ? (
              <FirmPanel
                key={opened.firmRef}
                row={opened}
                canManage={canManage}
                canSend={canSend}
                kapsoReady={data.kapso.canSend}
                today={data.today}
                onClose={() => setOpened(null)}
                onChanged={refreshQuietly}
              />
            ) : (
              <PanelPlaceholder units={units.length} rows={rows} kapso={data.kapso} />
            )}
          </aside>
        </div>
      )}

      {data && (
        <SendDialog
          open={sending}
          targets={sendTargets(sorted)}
          kapso={data.kapso}
          today={data.today}
          onClose={() => setSending(false)}
          onSent={refreshQuietly}
        />
      )}
    </div>
  );
}

/** Grup şirketi (birim: AKER, OSGB…) seçici: Excel'deki filtre gibi. Hiçbiri seçili değilse "Tümü". */
function UnitBar({
  stats,
  fromKokpit,
  selected,
  onChange,
}: {
  stats: { name: string; firms: number; total: number; unsplit: boolean }[];
  /** Dosyada grup şirketi sütunu yok: firmalar Kokpit kaydına göre süzülür */
  fromKokpit: boolean;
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
      {fromKokpit && (
        <span
          className="shrink-0 text-[10px] text-muted-foreground"
          title="DİA bakiye dosyasında grup şirketi sütunu yok. Firmalar Kokpit kaydındaki grup şirketlerine (Cari Aktarımı) göre süzülür; bakiye firmanın toplamıdır, grup şirketlerine bölünemez."
        >
          · Kokpit kaydına göre (bakiye bölünmez)
        </span>
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  hint,
  tone,
  active,
  disabled,
  onClick,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "warn" | "danger" | "good";
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const zero = value === 0 || value === "–";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex flex-col items-start rounded-lg border px-2 py-0.5 text-left transition-colors hover:bg-muted/50 disabled:cursor-default disabled:hover:bg-transparent",
        active ? "border-primary bg-accent/40 ring-1 ring-primary" : "border-border",
      )}
    >
      <span
        className={cn(
          "text-sm font-semibold leading-tight tabular-nums",
          !zero && tone === "good" && "text-emerald-700",
          !zero && tone === "danger" && "text-rose-700",
          !zero && tone === "warn" && "text-amber-700",
        )}
      >
        {typeof value === "number" ? value.toLocaleString("tr-TR") : value}
      </span>
      <span className="whitespace-nowrap text-[10px] text-muted-foreground">
        {label}
        {hint && ` · ${hint}`}
      </span>
    </button>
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

/** Firma seçilmemişken sağ panel: kısa özet ve ne yapılacağı */
function PanelPlaceholder({
  units,
  rows,
  kapso,
}: {
  units: number;
  rows: DisplayRow[];
  kapso: ReceivableList["kapso"];
}) {
  const byUnit = new Map<string, { count: number; total: number }>();
  for (const r of rows) {
    for (const part of r.parts) {
      if (part.balance <= 0) continue;
      const key = part.unit ?? "Grup şirketi yok";
      const u = byUnit.get(key) ?? { count: 0, total: 0 };
      u.count++;
      u.total += part.balance;
      byUnit.set(key, u);
    }
  }
  const top = [...rows].filter((r) => r.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 8);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 text-sm">
      <p className="text-xs text-muted-foreground">
        Listeden bir firmaya tıklayın: WhatsApp mesajları ve cevapları, tahsilat ayarı, hatırlatmalar ve bakiye geçmişi
        burada açılır.
      </p>
      {units > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold">Grup şirketlerine göre borç</h3>
          {[...byUnit].sort((a, b) => b[1].total - a[1].total).map(([name, u]) => (
            <div key={name} className="flex justify-between text-xs">
              <span>{name}</span>
              <span className="tabular-nums text-muted-foreground">
                {u.count} · <b className="text-foreground">{formatMoneyShort(u.total)}</b>
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold">En yüksek borçlar</h3>
        {top.map((r) => (
          <div key={r.id} className="flex justify-between gap-3 text-xs">
            <span className="truncate">{r.title}</span>
            <span className="shrink-0 font-medium tabular-nums">{formatMoneyShort(r.balance)}</span>
          </div>
        ))}
      </div>
      <div
        className={cn(
          "mt-auto rounded-lg border px-3 py-2 text-xs",
          kapso.canSend ? "border-emerald-200 bg-emerald-50/60" : "border-amber-300 bg-amber-50",
        )}
      >
        {kapso.canSend
          ? `Kapso bağlı · şablon: ${kapso.template}${kapso.webhook ? " · cevaplar alınıyor" : " · webhook anahtarı eksik, cevaplar alınamaz"}`
          : "Kapso bağlantısı sunucuda ayarlanmadı (KAPSO_API_KEY, KAPSO_PHONE_NUMBER_ID). Gönderim kapalı."}
      </div>
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 max-w-40 rounded-lg border border-input bg-background px-1.5 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </select>
  );
}

function SortButton({
  label,
  active,
  desc,
  onClick,
}: {
  label: string;
  active: boolean;
  desc: boolean;
  onClick: () => void;
}) {
  const Icon = !active ? ArrowUpDown : desc ? ArrowDown : ArrowUp;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("inline-flex items-center gap-1 hover:text-foreground", active && "text-foreground")}
    >
      {label}
      <Icon className="size-3.5" aria-hidden />
    </button>
  );
}

function ChangeCell({ value }: { value: number | "new" | null }) {
  if (value === null) return null;
  if (value === "new") return <span className="text-xs font-medium text-amber-700">Yeni</span>;
  if (value === 0) return <span className="text-xs text-muted-foreground">Değişmedi</span>;
  return (
    <span className={cn("text-xs font-medium", value < 0 ? "text-emerald-700" : "text-red-700")}>
      {value < 0 ? "↓ " : "↑ "}
      {formatMoneyShort(Math.abs(value))}
    </span>
  );
}

function OverdueCell({ dueDate, days }: { dueDate: string | null; days: number | null }) {
  if (!dueDate && days === null) return <span className="text-xs text-muted-foreground">–</span>;
  const tone =
    days === null || days <= 0
      ? "bg-muted text-foreground"
      : days > 90
        ? "bg-red-100 text-red-800"
        : days > 30
          ? "bg-amber-100 text-amber-900"
          : "bg-yellow-50 text-yellow-900";
  // Tek satır: "06.06.26 178 g" (tam tarih üzerine gelince)
  return (
    <span className="inline-flex items-center gap-1 text-xs" title={dueDate ? formatDate(dueDate) : undefined}>
      {dueDate && <span className="tabular-nums">{formatDate(dueDate).slice(0, 6) + dueDate.slice(2, 4)}</span>}
      {days !== null && (
        <span className={cn("rounded px-1 text-[11px] font-medium tabular-nums", tone)}>
          {days > 0 ? `${days} g` : days === 0 ? "bugün" : `${-days} g var`}
        </span>
      )}
    </span>
  );
}

/* =================================================================
 * Mesaj kuralı (rakamlar): araç çubuğunda küçük düğme + açılan kutu
 * ================================================================= */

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
        className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
        title="Mesaj kuralı"
      >
        Kural: {formatMoneyShort(settings.minAmount)} / {settings.minMonths} ay / {settings.resendDays} gün
      </button>
      {open && (
        <div className="absolute right-0 top-7 z-30 flex w-80 flex-col gap-3 rounded-xl border border-border bg-popover p-4 text-xs shadow-lg">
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
