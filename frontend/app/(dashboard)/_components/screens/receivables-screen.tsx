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
import { FirmDialog } from "./receivables/firm-dialog";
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

const PAGE_SIZE = 50;

type Mode = "list" | "upload" | "imports";
type Overdue = "all" | "notdue" | "1-30" | "30+" | "60+" | "90+" | "unknown";
type PhoneFilter = "all" | "mobile" | "nomobile";
type MatchFilter = "all" | "unmatched";
type Change = "all" | "decreased" | "increased" | "new";
type SortKey = "balance" | "overdue" | "title" | "change";
type MessageFilter = "all" | "will_send" | DecisionStatus;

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
  const [unit, setUnit] = useState("all");
  const [overdue, setOverdue] = useState<Overdue>("all");
  const [phone, setPhone] = useState<PhoneFilter>("all");
  const [match, setMatch] = useState<MatchFilter>("all");
  const [message, setMessage] = useState<MessageFilter>("all");
  const [change, setChange] = useState<Change>("all");
  const [minAmount, setMinAmount] = useState("");
  const [showCredit, setShowCredit] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "balance", desc: true });
  const [page, setPage] = useState(1);
  const [opened, setOpened] = useState<ReceivableRow | null>(null);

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

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const hasPrevious = !!data?.previous;
  const debtors = useMemo(() => rows.filter((r) => r.balance > 0), [rows]);
  const units = useMemo(
    () => [...new Set(rows.map((r) => r.unit).filter((u): u is string => !!u))].sort((a, b) => a.localeCompare(b, "tr")),
    [rows],
  );

  const filtered = useMemo(() => {
    const q = normalize(query);
    const min = Number(minAmount.replace(/\./g, "").replace(",", "."));
    return rows.filter((r) => {
      if (!showCredit && r.balance <= 0) return false;
      if (unit !== "all" && (r.unit ?? "") !== unit) return false;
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
  }, [rows, query, unit, overdue, phone, match, message, change, minAmount, showCredit, hasPrevious]);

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
    unit !== "all" ||
    overdue !== "all" ||
    phone !== "all" ||
    match !== "all" ||
    message !== "all" ||
    change !== "all" ||
    !!minAmount ||
    showCredit;

  function resetFilters() {
    setQuery("");
    setUnit("all");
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

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Cari Borçlar</h1>
          <p className="text-sm text-muted-foreground">
            Muhasebenin DİA&apos;dan yüklediği bakiye listesi. Satıra tıklayınca firmanın tahsilat ayarı, hatırlatmaları ve geçmişi açılır.
          </p>
          {current && (
            <p className="mt-1 text-xs text-muted-foreground">
              {importId ? "Görüntülenen yükleme" : "Son yükleme"}:{" "}
              <span className="font-medium text-foreground">{formatDateTime(current.createdAt)}</span> ·{" "}
              {current.fileName} · {current.createdBy ?? "Terminal"}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-10 px-4" onClick={() => setMode("imports")}>
            <History aria-hidden />
            Yükleme geçmişi
          </Button>
          {canImport && (
            <Button className="h-10 px-4 font-semibold" onClick={() => setMode("upload")}>
              <Upload aria-hidden />
              Excel yükle
            </Button>
          )}
        </div>
      </header>

      {importId && current && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-3 text-sm text-amber-950">
          <span>
            Eski bir yüklemeyi görüntülüyorsunuz ({formatDateTime(current.createdAt)}). Bakiyeler o günkü hâliyle.
          </span>
          <Button variant="outline" className="h-9 px-3" onClick={() => setImportId(null)}>
            Son yüklemeye dön
          </Button>
        </div>
      )}

      {error && <ErrorNote>{error}</ErrorNote>}

      {!data && !error && <p className="py-12 text-center text-sm text-muted-foreground">Yükleniyor…</p>}

      {data && !current && (
        <section className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-12 text-center">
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
        <>
          <RuleBar
            settings={data.settings}
            canManage={canManage}
            onSaved={refreshQuietly}
          />

          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Card
              label="Toplam borç"
              value={formatMoneyShort(totals.debt)}
              hint={`${debtors.length} borçlu firma / birim`}
              active={!anyFilter}
              onClick={resetFilters}
            />
            <Card
              label="Mesaj gidecek"
              value={String(totals.willSend)}
              hint={totals.remindToday ? `${totals.remindToday} tanesi bugünkü hatırlatma` : "Kurala uyan firmalar"}
              tone={totals.willSend ? "good" : undefined}
              active={message === "will_send"}
              onClick={() => {
                resetFilters();
                setMessage("will_send");
              }}
            />
            <Card
              label="Hatırlatma / söz bekleyen"
              value={String(totals.waiting)}
              hint="Tarihine kadar mesaj gitmez"
              active={message === "waiting"}
              onClick={() => {
                resetFilters();
                setMessage("waiting");
              }}
            />
            <Card
              label="Gidecekti, numara yok"
              value={String(totals.noMobileWouldSend)}
              hint={`Toplam ${totals.noMobile} borçluda cep yok`}
              tone={totals.noMobileWouldSend ? "warn" : undefined}
              active={message === "no_mobile"}
              onClick={() => {
                resetFilters();
                setMessage("no_mobile");
              }}
            />
            <Card
              label="Cevap verdi"
              value={String(totals.replied)}
              hint={totals.toCall ? `Ayrıca ${totals.toCall} firma "sadece aransın"` : "Kapso'dan yanıtlanmayı bekliyor"}
              tone={totals.replied ? "danger" : undefined}
              active={message === "replied"}
              onClick={() => {
                resetFilters();
                setMessage("replied");
              }}
            />
            <Card
              label="Borcu azalan"
              value={hasPrevious ? String(totals.decreased) : "–"}
              hint={hasPrevious ? "Önceki yüklemeye göre" : "Karşılaştırma için 2. yükleme gerekli"}
              active={change === "decreased"}
              disabled={!hasPrevious}
              onClick={() => {
                resetFilters();
                setChange("decreased");
              }}
            />
          </section>

          {canSend && !importId && (
            <SendBar
              count={sendTargets(sorted).length}
              filtered={anyFilter}
              kapsoReady={data.kapso.canSend}
              onSend={() => setSending(true)}
            />
          )}

          <section className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 sm:px-5">
              <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring sm:w-64">
                <Search className="size-4 text-muted-foreground" aria-hidden />
                <span className="sr-only">Firma ara</span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => withReset(setQuery)(e.target.value)}
                  placeholder="Ünvan, cari kodu, vergi no…"
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
              </label>
              {units.length > 0 && (
                <Select label="Birim" value={unit} onChange={withReset(setUnit)}>
                  <option value="all">Tüm birimler</option>
                  {units.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </Select>
              )}
              <Select label="Vade" value={overdue} onChange={(v) => withReset(setOverdue)(v as Overdue)}>
                {(Object.keys(OVERDUE_LABELS) as Overdue[]).map((k) => (
                  <option key={k} value={k}>
                    {OVERDUE_LABELS[k]}
                  </option>
                ))}
              </Select>
              <Select label="Telefon" value={phone} onChange={(v) => withReset(setPhone)(v as PhoneFilter)}>
                <option value="all">Tüm telefonlar</option>
                <option value="mobile">Cep numarası var</option>
                <option value="nomobile">Cep numarası yok</option>
              </Select>
              <Select label="Mesaj" value={message} onChange={(v) => withReset(setMessage)(v as MessageFilter)}>
                {(Object.keys(MESSAGE_LABELS) as MessageFilter[]).map((k) => (
                  <option key={k} value={k}>
                    {MESSAGE_LABELS[k]}
                  </option>
                ))}
              </Select>
              <Select label="Kokpit kaydı" value={match} onChange={(v) => withReset(setMatch)(v as MatchFilter)}>
                <option value="all">Tüm firmalar</option>
                <option value="unmatched">Kokpit&apos;te kayıtlı değil</option>
              </Select>
              {hasPrevious && (
                <Select label="Değişim" value={change} onChange={(v) => withReset(setChange)(v as Change)}>
                  <option value="all">Tüm değişimler</option>
                  <option value="decreased">Borcu azalan</option>
                  <option value="increased">Borcu artan</option>
                  <option value="new">Yeni borçlu</option>
                </Select>
              )}
              <label className="flex h-9 items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 text-xs">
                <span className="text-muted-foreground">En az</span>
                <input
                  inputMode="decimal"
                  value={minAmount}
                  onChange={(e) => withReset(setMinAmount)(e.target.value.replace(/[^\d.,]/g, ""))}
                  placeholder="0"
                  className="w-20 bg-transparent text-right text-sm tabular-nums outline-none"
                />
                <span className="text-muted-foreground">TL</span>
              </label>
              <label className="flex h-9 items-center gap-2 px-1 text-xs">
                <input
                  type="checkbox"
                  checked={showCredit}
                  onChange={(e) => withReset(setShowCredit)(e.target.checked)}
                />
                Alacaklı / sıfırları da göster
              </label>
              {anyFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-9 items-center gap-1 px-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" aria-hidden />
                  Filtreleri temizle
                </button>
              )}
              <Button
                variant="outline"
                className="ml-auto h-9 px-3"
                onClick={() => void exportExcel()}
                disabled={exporting || sorted.length === 0}
              >
                <Download aria-hidden />
                {exporting ? "Hazırlanıyor…" : "Excel'e aktar"}
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2 text-xs text-muted-foreground sm:px-5">
              <span>
                <b className="text-foreground">{sorted.length}</b> kayıt · toplam{" "}
                <b className="text-foreground">{formatMoney(totals.filteredSum)}</b>
              </span>
              <span>
                {sorted.filter((r) => r.mobile).length} kayıtta WhatsApp numarası var ·{" "}
                {sorted.filter((r) => willSend(r.decision.status)).length} kayıtta mesaj gidecek
              </span>
            </div>

            <div className="max-h-[70vh] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <Th>
                      <SortButton label="Firma" active={sort.key === "title"} desc={sort.desc} onClick={() => toggleSort("title")} />
                    </Th>
                    <Th>Birim</Th>
                    <Th className="text-right">
                      <SortButton label="Bakiye" active={sort.key === "balance"} desc={sort.desc} onClick={() => toggleSort("balance")} />
                    </Th>
                    {hasPrevious && (
                      <Th className="text-right">
                        <SortButton label="Değişim" active={sort.key === "change"} desc={sort.desc} onClick={() => toggleSort("change")} />
                      </Th>
                    )}
                    <Th>
                      <SortButton label="Vade" active={sort.key === "overdue"} desc={sort.desc} onClick={() => toggleSort("overdue")} />
                    </Th>
                    <Th>WhatsApp</Th>
                    <Th>Mesaj</Th>
                  </tr>
                </thead>
                <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:px-[18px] [&_td]:py-2.5 [&_td]:align-top">
                  {pageRows.length === 0 ? (
                    <EmptyRow colSpan={hasPrevious ? 7 : 6}>Filtreye uyan kayıt yok.</EmptyRow>
                  ) : (
                    pageRows.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => setOpened(r)}
                        className="cursor-pointer transition-colors hover:bg-muted/40"
                      >
                        <td className="min-w-64">
                          <div className="font-medium">{r.title}</div>
                          <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                            {r.code && <span>{r.code}</span>}
                            {!r.customerId && <span className="text-amber-700">Kokpit&apos;te kayıtlı değil</span>}
                          </div>
                        </td>
                        <td>{r.unit ?? "–"}</td>
                        <td
                          className={cn(
                            "whitespace-nowrap text-right font-semibold tabular-nums",
                            r.balance < 0 && "text-emerald-700",
                          )}
                        >
                          {formatMoney(r.balance)}
                        </td>
                        {hasPrevious && (
                          <td className="whitespace-nowrap text-right tabular-nums">
                            <ChangeCell value={changeOf(r, hasPrevious)} />
                          </td>
                        )}
                        <td className="whitespace-nowrap">
                          <OverdueCell dueDate={r.dueDate} days={r.overdueDays} />
                        </td>
                        <td className="whitespace-nowrap">
                          {r.mobile ? (
                            <span className="inline-flex items-center gap-1.5">
                              <Phone className="size-3.5 text-emerald-600" aria-hidden />
                              {formatMobile(r.mobile)}
                            </span>
                          ) : r.phoneRaw ? (
                            <span className="text-xs text-amber-700" title={r.phoneRaw}>
                              Yalnız sabit hat
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">Yok</span>
                          )}
                        </td>
                        <td className="min-w-44">
                          <div className="flex flex-col gap-0.5">
                            <DecisionBadge decision={r.decision} />
                            {r.firm.reply?.text && (
                              <span className="max-w-56 truncate text-xs text-rose-800" title={r.firm.reply.text}>
                                “{r.firm.reply.text}”
                              </span>
                            )}
                            {r.decision.reason && r.decision.status !== "replied" && (
                              <span className="max-w-56 text-xs text-muted-foreground">{r.decision.reason}</span>
                            )}
                            {r.firm.lastMessage && <LastMessageLine message={r.firm.lastMessage} />}
                          </div>
                        </td>
                      </tr>
                    ))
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
        </>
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

      <FirmDialog
        row={opened}
        canManage={canManage}
        canSend={canSend}
        kapsoReady={data?.kapso.canSend ?? false}
        today={data?.today ?? new Date().toISOString().slice(0, 10)}
        onClose={() => setOpened(null)}
        onChanged={refreshQuietly}
      />
    </div>
  );
}

/* =================================================================
 * Parçalar
 * ================================================================= */

function Card({
  label,
  value,
  hint,
  tone,
  active,
  disabled,
  onClick,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "warn" | "danger" | "good";
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex flex-col items-start gap-0.5 rounded-2xl border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/50 disabled:cursor-default disabled:hover:bg-card",
        active ? "border-primary ring-1 ring-primary" : "border-border",
        tone === "warn" && !active && "border-amber-300",
        tone === "danger" && !active && "border-red-300",
        tone === "good" && !active && "border-emerald-300",
      )}
    >
      <span
        className={cn(
          "text-xl font-semibold tabular-nums",
          tone === "danger" && "text-red-700",
          tone === "warn" && "text-amber-700",
          tone === "good" && "text-emerald-700",
        )}
      >
        {value}
      </span>
      <span className="text-xs font-medium">{label}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </button>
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
      className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
  return (
    <div className="flex flex-col gap-0.5">
      {dueDate && <span>{formatDate(dueDate)}</span>}
      {days !== null && (
        <span className={cn("w-fit rounded-md px-1.5 py-0.5 text-xs font-medium", tone)}>
          {days > 0 ? `${days} gün geçti` : days === 0 ? "Bugün" : `${-days} gün var`}
        </span>
      )}
    </div>
  );
}

/* =================================================================
 * WhatsApp gönderim çubuğu
 * ================================================================= */

function SendBar({
  count,
  filtered,
  kapsoReady,
  onSend,
}: {
  count: number;
  filtered: boolean;
  kapsoReady: boolean;
  onSend: () => void;
}) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 px-5 py-3">
      <p className="text-sm">
        <b>{count}</b> firmaya WhatsApp mesajı gidecek{filtered ? " (filtredekiler)" : ""}.{" "}
        {!kapsoReady && (
          <span className="text-xs text-amber-800">Kapso bağlantısı sunucuda henüz ayarlanmadı.</span>
        )}
      </p>
      <Button className="h-9 px-4 font-semibold" disabled={count === 0} onClick={onSend}>
        <MessageCircle aria-hidden />
        WhatsApp gönder
      </Button>
    </section>
  );
}

/* =================================================================
 * Mesaj kuralı (rakamlar)
 * ================================================================= */

function RuleBar({
  settings,
  canManage,
  onSaved,
}: {
  settings: RuleSettings;
  canManage: boolean;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState(String(settings.minAmount));
  const [months, setMonths] = useState(String(settings.minMonths));
  const [resend, setResend] = useState(String(settings.resendDays));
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
      });
      setEditing(false);
      onSaved();
    } catch (err) {
      setError(errorText(err, "Kaydedilemedi."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-border bg-card px-5 py-3 text-sm">
      <span className="font-semibold">Mesaj kuralı:</span>
      {editing ? (
        <>
          <span>borç ≥</span>
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))}
            className="h-8 w-24 rounded-lg border border-input bg-background px-2 text-right tabular-nums"
          />
          <span>TL ya da en az</span>
          <input
            inputMode="numeric"
            value={months}
            onChange={(e) => setMonths(e.target.value.replace(/\D/g, ""))}
            className="h-8 w-14 rounded-lg border border-input bg-background px-2 text-right tabular-nums"
          />
          <span>aylık fatura birikmiş · aynı firmaya en erken</span>
          <input
            inputMode="numeric"
            value={resend}
            onChange={(e) => setResend(e.target.value.replace(/\D/g, ""))}
            className="h-8 w-14 rounded-lg border border-input bg-background px-2 text-right tabular-nums"
          />
          <span>gün sonra tekrar</span>
          <Button className="h-8 px-3" disabled={busy} onClick={() => void save()}>
            Kaydet
          </Button>
          <Button variant="outline" className="h-8 px-3" disabled={busy} onClick={() => setEditing(false)}>
            Vazgeç
          </Button>
          {error && <span className="text-xs text-destructive">{error}</span>}
        </>
      ) : (
        <>
          <span className="text-muted-foreground">
            borç <b className="text-foreground">{formatMoneyShort(settings.minAmount)}</b> ve üzeri{" "}
            <b className="text-foreground">ya da</b> en az <b className="text-foreground">{settings.minMonths} aylık</b>{" "}
            fatura birikmiş (aylık tutarı girilen firmalarda). Aynı firmaya en erken{" "}
            <b className="text-foreground">{settings.resendDays} gün</b> sonra tekrar gider. &quot;Mesaj
            gönderme&quot; ayarlı, hatırlatma bekleyen ve cevap vermiş firmalara gitmez.
          </span>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setAmount(String(settings.minAmount));
                setMonths(String(settings.minMonths));
                setResend(String(settings.resendDays));
                setEditing(true);
              }}
              className="text-xs font-medium text-primary hover:underline"
            >
              Değiştir
            </button>
          )}
        </>
      )}
    </section>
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
