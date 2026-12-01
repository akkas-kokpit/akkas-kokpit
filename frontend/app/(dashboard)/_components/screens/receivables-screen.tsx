"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  History,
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
  fetchReceivableHistory,
  fetchReceivableImports,
  fetchReceivables,
  formatDate,
  formatDateTime,
  formatMobile,
  formatMoney,
  formatMoneyShort,
  type ReceivableHistoryItem,
  type ReceivableImportSummary,
  type ReceivableList,
  type ReceivableRow,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../_lib/permissions";
import { ErrorNote } from "./offers/offer-ui";
import { ReceivableUploadView } from "./receivables/upload-view";

/**
 * Cari Borçlar: DİA'dan yüklenen son bakiye listesi.
 * - Filtre ve sıralama ekranda yapılır (bütün satırlar bir kerede gelir).
 * - "Değişim": bir önceki yüklemeye göre bakiye farkı (ödeme yapıldı mı).
 * - Satıra tıklayınca firmanın yüklemeler boyunca bakiyesi açılır.
 * - Excel yükleme ayrı izin: "receivables:import".
 * Sonraki adım: seçilen firmalara Kapso ile WhatsApp tahsilat mesajı ve mesaj durumu.
 */

const PAGE_SIZE = 50;

type Mode = "list" | "upload" | "imports";
type Overdue = "all" | "notdue" | "1-30" | "30+" | "60+" | "90+" | "unknown";
type PhoneFilter = "all" | "mobile" | "nomobile";
type MatchFilter = "all" | "unmatched";
type Change = "all" | "decreased" | "increased" | "new";
type SortKey = "balance" | "overdue" | "title" | "change";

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
  }, [rows, query, unit, overdue, phone, match, change, minAmount, showCredit, hasPrevious]);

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
    return {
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
    !!query || unit !== "all" || overdue !== "all" || phone !== "all" || match !== "all" || change !== "all" || !!minAmount || showCredit;

  function resetFilters() {
    setQuery("");
    setUnit("all");
    setOverdue("all");
    setPhone("all");
    setMatch("all");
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
            Muhasebenin DİA&apos;dan yüklediği bakiye listesi. Satıra tıklayınca firmanın bakiye geçmişi açılır.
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
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Card
              label="Toplam borç"
              value={formatMoneyShort(totals.debt)}
              hint={`${debtors.length} borçlu firma / birim`}
              active={!anyFilter}
              onClick={resetFilters}
            />
            <Card
              label="90+ gün gecikmiş"
              value={formatMoneyShort(totals.over90.sum)}
              hint={`${totals.over90.count} firma`}
              tone={totals.over90.count ? "danger" : undefined}
              active={overdue === "90+"}
              onClick={() => {
                resetFilters();
                setOverdue("90+");
              }}
            />
            <Card
              label="Cep numarası yok"
              value={String(totals.noMobile)}
              hint="WhatsApp gönderilemez"
              tone={totals.noMobile ? "warn" : undefined}
              active={phone === "nomobile"}
              onClick={() => {
                resetFilters();
                setPhone("nomobile");
              }}
            />
            <Card
              label="Kokpit'te kayıtlı değil"
              value={String(totals.unmatched)}
              hint="Cari Aktarımı ile eklenebilir"
              active={match === "unmatched"}
              onClick={() => {
                resetFilters();
                setMatch("unmatched");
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
              <span>{sorted.filter((r) => r.mobile).length} kayıtta WhatsApp numarası var</span>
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
                  </tr>
                </thead>
                <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:px-[18px] [&_td]:py-2.5 [&_td]:align-top">
                  {pageRows.length === 0 ? (
                    <EmptyRow colSpan={hasPrevious ? 6 : 5}>Filtreye uyan kayıt yok.</EmptyRow>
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

      <FirmHistoryDialog row={opened} onClose={() => setOpened(null)} />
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
  tone?: "warn" | "danger";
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
      )}
    >
      <span
        className={cn(
          "text-xl font-semibold tabular-nums",
          tone === "danger" && "text-red-700",
          tone === "warn" && "text-amber-700",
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
 * Firma geçmişi
 * ================================================================= */

function FirmHistoryDialog({ row, onClose }: { row: ReceivableRow | null; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loaded, setLoaded] = useState<{
    firmKey: string;
    history: ReceivableHistoryItem[] | null;
    error: string | null;
  } | null>(null);
  const current = row && loaded?.firmKey === row.firmKey ? loaded : null;
  const history = current?.history ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (row && !dialog.open) dialog.showModal();
    else if (!row && dialog.open) dialog.close();
  }, [row]);

  useEffect(() => {
    if (!row) return;
    let cancelled = false;
    const firmKey = row.firmKey;
    fetchReceivableHistory(firmKey)
      .then((h) => !cancelled && setLoaded({ firmKey, history: h, error: null }))
      .catch(
        (err) => !cancelled && setLoaded({ firmKey, history: null, error: errorText(err, "Geçmiş yüklenemedi.") }),
      );
    return () => {
      cancelled = true;
    };
  }, [row]);

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-auto w-[calc(100%-32px)] max-w-[640px] rounded-xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/40"
    >
      {row && (
        <div className="flex flex-col gap-4 p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="text-base font-semibold">{row.title}</h2>
              <p className="text-xs text-muted-foreground">
                {[row.unit, row.code, row.taxNumber && `VKN ${row.taxNumber}`].filter(Boolean).join(" · ")}
              </p>
              {row.customerName ? (
                row.customerName !== row.title && (
                  <p className="text-xs text-muted-foreground">Kokpit&apos;teki adı: {row.customerName}</p>
                )
              ) : (
                <p className="text-xs text-amber-700">Kokpit firma kaydında yok</p>
              )}
            </div>
            <button
              type="button"
              aria-label="Kapat"
              onClick={onClose}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <Info label="Bakiye" value={formatMoney(row.balance)} />
            <Info label="Vadesi geçen" value={row.overdueAmount !== null ? formatMoney(row.overdueAmount) : "–"} />
            <Info label="WhatsApp" value={row.mobile ? formatMobile(row.mobile) : "Cep numarası yok"} />
          </div>
          {row.phoneRaw && <p className="text-xs text-muted-foreground">Excel&apos;deki telefon: {row.phoneRaw}</p>}

          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">Bakiye geçmişi</h3>
            {error && <ErrorNote>{error}</ErrorNote>}
            {!history && !error && <p className="text-sm text-muted-foreground">Yükleniyor…</p>}
            {history && (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 font-medium">Yükleme</th>
                    <th className="py-2 text-right font-medium">Bakiye</th>
                    <th className="py-2 pl-4 font-medium">Vade</th>
                  </tr>
                </thead>
                <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:py-2">
                  {history.map((h) => (
                    <tr key={h.importId}>
                      <td>{formatDateTime(h.importedAt)}</td>
                      <td className="text-right font-medium tabular-nums">{formatMoney(h.balance)}</td>
                      <td className="pl-4">
                        {h.dueDate ? formatDate(h.dueDate) : "–"}
                        {h.overdueDays !== null && h.overdueDays > 0 && (
                          <span className="text-xs text-muted-foreground"> · {h.overdueDays} gün</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="text-xs text-muted-foreground">
              Bir yüklemede firma yoksa o gün borcu yoktu (ya da listede değildi).
            </p>
          </div>
        </div>
      )}
    </dialog>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col rounded-lg border border-border px-3 py-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-semibold tabular-nums">{value}</span>
    </div>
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
