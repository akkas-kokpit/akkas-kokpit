"use client";

import { useMemo, useRef, useState } from "react";
import { Download, Filter as FilterIcon, MessageCircle, Search, X } from "lucide-react";

import { downloadReceivablesExcel, formatMoney, monthLong, monthShort, type PaymentCalendars } from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { FreshTag, InvoiceTag } from "./fresh-tag";
import { ReplyTag } from "./reply-tag";
import { JumpButtons } from "./table-tools";
import { useReveal } from "./use-reveal";
import { normalize, payStatus, shortMoney, type DisplayRow, type PayTone } from "./rows";

/**
 * Tüm firmalar (taslak C): satır firma, sütun son 12 ay. Yeşil ödedi, kırmızı
 * ödemedi, gri borcu yoktu / bilgi yok; kesikli = bakiyeden tahmin.
 */

type Filter = "all" | "bad" | "warn" | "good" | "none";
type Sort = "streak" | "balance" | "title";
/** Bakiye güncelliği süzgeci */
type Fresh = "missing" | "new" | "paid";

const FRESH: { key: Fresh; label: string; on: string; off: string; test: (r: DisplayRow) => boolean }[] = [
  {
    key: "missing",
    label: "Yeni listede yok",
    on: "border-amber-600 bg-amber-600 text-white",
    off: "border-amber-300 text-amber-900 hover:bg-amber-50",
    test: (r) => r.parts.some((p) => p.missing),
  },
  {
    key: "new",
    label: "Yeni gelen",
    on: "border-sky-700 bg-sky-700 text-white",
    off: "border-sky-300 text-sky-800 hover:bg-sky-50",
    test: (r) => r.isNew && !r.missing,
  },
  {
    key: "paid",
    label: "Ödeme geldi",
    on: "border-emerald-600 bg-emerald-600 text-white",
    off: "border-emerald-300 text-emerald-800 hover:bg-emerald-50",
    test: (r) => r.change !== null && r.change < 0,
  },
];

/** DİA'daki sütunlara göre süzme (yalnız görünüm; kurala bağlı değil) */
// Tahsilat takibi süzgeci sayfanın üstünde (bütün sekmelerde geçerli)
type DiaKey = "customerStatus" | "workStatus";
const DIA_FILTERS: { key: DiaKey; label: string }[] = [
  { key: "customerStatus", label: "Müşteri durumu" },
  { key: "workStatus", label: "Çalışma durumu" },
];
/** Seçicide "(boş)" */
const EMPTY = "__bos__";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Tümü" },
  { key: "bad", label: "3+ aydır ödenmiyor" },
  { key: "warn", label: "1–2 aydır ödenmiyor" },
  { key: "good", label: "Güncel" },
  { key: "none", label: "Bilgi yok" },
];

const TONE_TEXT: Record<PayTone, string> = {
  bad: "text-red-700",
  warn: "text-amber-700",
  good: "text-emerald-700",
  none: "text-muted-foreground",
};

export function TableView({
  rows,
  today,
  calendars,
  onOpen,
  openedRef,
  fileDay,
  outerFilters,
}: {
  rows: DisplayRow[];
  today: string;
  calendars: PaymentCalendars | null;
  onOpen: (row: DisplayRow) => void;
  openedRef: string | null;
  fileDay: string;
  /** Sayfanın üstündeki süzgeçler (tahsilat takibi, sorumlu): açıksa burada da yazılır */
  outerFilters?: { labels: string[]; onClear: () => void };
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  /** Yalnız WhatsApp'tan dönüş yapanlar */
  const [replied, setReplied] = useState(false);
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const [sort, setSort] = useState<Sort>("streak");
  /** DİA'daki sütunlara göre süz (yalnız görünüm): Tahsilat Takibi, Müşteri / Çalışma durumu */
  const [dia, setDia] = useState<{ customerStatus: string; workStatus: string }>({
    customerStatus: "",
    workStatus: "",
  });
  const [exporting, setExporting] = useState(false);
  const months = calendars?.months ?? [];

  // Açık süzgeçler: birden fazlası birlikte açıkken (hepsine uyan gösterilir) liste sessizce
  // boşalmasın diye üstte yazılır, tek tek ya da hepsi birden kapatılabilir
  const activeFilters: { label: string; clear: () => void }[] = [
    ...(outerFilters?.labels ?? []).map((label) => ({ label, clear: outerFilters!.onClear })),
    ...(query.trim() ? [{ label: `Arama: “${query.trim()}”`, clear: () => setQuery("") }] : []),
    ...(filter !== "all" ? [{ label: FILTERS.find((f) => f.key === filter)!.label, clear: () => setFilter("all") }] : []),
    ...(replied ? [{ label: "WhatsApp'tan dönenler", clear: () => setReplied(false) }] : []),
    ...(fresh ? [{ label: FRESH.find((f) => f.key === fresh)!.label, clear: () => setFresh(null) }] : []),
    ...DIA_FILTERS.filter(({ key }) => dia[key]).map(({ key, label }) => ({
      label: `${label}: ${dia[key] === EMPTY ? "(boş)" : dia[key]}`,
      clear: () => setDia((d) => ({ ...d, [key]: "" })),
    })),
  ];
  const clearAllFilters = () => {
    setQuery("");
    setFilter("all");
    setReplied(false);
    setFresh(null);
    setDia({ customerStatus: "", workStatus: "" });
    if (outerFilters?.labels.length) outerFilters.onClear();
  };

  const list = useMemo(() => {
    const q = normalize(query);
    const matches = (r: DisplayRow) =>
      normalize([r.title, r.customerName, r.code, r.taxNumber].filter(Boolean).join(" ")).includes(q);
    // Borçlular; aranınca borcu olmayan (ödenmiş, sıfırlanmış) firmalar da bulunur
    const withStatus = rows
      .filter((r) => r.balance > 0 || (q && matches(r)))
      .map((r) => {
        const cal = calendars?.firms[r.firmRef];
        const status =
          r.balance > 0
            ? payStatus(cal, r)
            : { label: r.credit > 0 ? "Alacaklı" : "Borcu yok", tone: "none" as PayTone };
        return { r, cal, status };
      });
    const counts = { all: withStatus.length, bad: 0, warn: 0, good: 0, none: 0 } as Record<Filter, number>;
    for (const x of withStatus) counts[x.status.tone]++;
    const repliedCount = withStatus.filter((x) => x.r.firm.lastReply).length;
    const freshCounts = Object.fromEntries(FRESH.map((f) => [f.key, withStatus.filter((x) => f.test(x.r)).length])) as Record<
      Fresh,
      number
    >;
    const freshTest = FRESH.find((f) => f.key === fresh)?.test;
    // DİA sütunlarındaki değerler (seçenekler), "" = boş
    const diaOptions = Object.fromEntries(
      DIA_FILTERS.map(({ key }) => [
        key,
        [...new Set(withStatus.map((x) => x.r.dia?.[key] ?? ""))].sort((a, b) => a.localeCompare(b, "tr")),
      ]),
    ) as Record<DiaKey, string[]>;
    const filtered = withStatus.filter((x) => {
      for (const { key } of DIA_FILTERS) {
        if (dia[key] && (dia[key] === EMPTY ? (x.r.dia?.[key] ?? "") !== "" : x.r.dia?.[key] !== dia[key])) return false;
      }
      if (filter !== "all" && x.status.tone !== filter) return false;
      if (replied && !x.r.firm.lastReply) return false;
      if (freshTest && !freshTest(x.r)) return false;
      if (q && !matches(x.r)) return false;
      return true;
    });
    filtered.sort((a, b) => {
      if (sort === "title") return a.r.title.localeCompare(b.r.title, "tr");
      if (sort === "balance") return b.r.balance - a.r.balance;
      const sa = a.cal?.known ? a.cal.streak : -1;
      const sb = b.cal?.known ? b.cal.streak : -1;
      return sb - sa || b.r.balance - a.r.balance;
    });
    return {
      filtered,
      counts,
      repliedCount,
      freshCounts,
      diaOptions,
      total: filtered.reduce((s, x) => s + x.r.balance, 0),
    };
  }, [rows, calendars, query, filter, sort, replied, fresh, dia]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const { count, more, sentinel, showAll } = useReveal(
    list.filtered.length,
    `${query}|${filter}|${sort}|${replied}|${fresh}|${dia.customerStatus}|${dia.workStatus}`,
  );
  const pageRows = list.filtered.slice(0, count);

  async function exportExcel() {
    setExporting(true);
    try {
      await downloadReceivablesExcel(
        list.filtered.map((x) => x.r),
        `tahsilat-${fileDay}.xlsx`,
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card lg:min-h-[260px] lg:shrink!">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-1.5">
        <label className="flex h-8 w-full items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring sm:w-52 lg:w-64">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <span className="sr-only">Firma ara</span>
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
            placeholder="Firma ara (borcu olmayanlar da)"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </label>
        {/* Çipler aramayla aynı satıra akar */}
        <div className="contents">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => {
                setFilter(f.key);
              }}
              className={cn(
                "h-7 rounded-full border px-2.5 text-xs transition-colors",
                filter === f.key ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/60",
              )}
            >
              {f.label} <span className="tabular-nums opacity-75">{list.counts[f.key].toLocaleString("tr-TR")}</span>
            </button>
          ))}
          <button
            type="button"
            aria-pressed={replied}
            onClick={() => setReplied((v) => !v)}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors",
              replied ? "border-emerald-600 bg-emerald-600 text-white" : "border-emerald-300 text-emerald-800 hover:bg-emerald-50",
            )}
          >
            <MessageCircle className="size-3.5" aria-hidden />
            WhatsApp&apos;tan dönenler <span className="tabular-nums opacity-75">{list.repliedCount.toLocaleString("tr-TR")}</span>
          </button>
          {FRESH.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={fresh === f.key}
              onClick={() => setFresh((v) => (v === f.key ? null : f.key))}
              className={cn("inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors", fresh === f.key ? f.on : f.off)}
            >
              {f.label} <span className="tabular-nums opacity-75">{list.freshCounts[f.key].toLocaleString("tr-TR")}</span>
            </button>
          ))}
        </div>
        {DIA_FILTERS.some(({ key }) => list.diaOptions[key].some(Boolean)) && (
          <div className="contents text-xs">
            {DIA_FILTERS.filter(({ key }) => list.diaOptions[key].some(Boolean)).map(({ key, label }) => (
              <label key={key} className="flex items-center gap-1 text-muted-foreground">
                <span className="sr-only">{label}</span>
                <select
                  value={dia[key]}
                  onChange={(e) => setDia((d) => ({ ...d, [key]: e.target.value }))}
                  className={cn(
                    "h-8 max-w-44 rounded-lg border bg-background px-1.5 text-xs font-medium text-foreground",
                    dia[key] ? "border-primary ring-1 ring-primary" : "border-input",
                  )}
                  title={`${label} (DİA)`}
                >
                  <option value="">{label}: tümü</option>
                  {list.diaOptions[key].map((v) => (
                    <option key={v || EMPTY} value={v || EMPTY}>
                      {v || "(boş)"}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
        <div className="ml-auto flex items-center gap-2 text-xs">
          {list.filtered.length > 15 && <JumpButtons scrollRef={scrollRef} beforeBottom={showAll} />}
          <label className="flex items-center gap-1 text-muted-foreground">
            Sırala
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="h-8 rounded-lg border border-input bg-background px-1.5 text-xs font-medium text-foreground"
            >
              <option value="streak">En uzun süre ödemeyen</option>
              <option value="balance">En yüksek borç</option>
              <option value="title">Ada göre</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => void exportExcel()}
            disabled={exporting || list.filtered.length === 0}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 hover:bg-muted disabled:opacity-40"
          >
            <Download className="size-3.5" aria-hidden />
            {exporting ? "Hazırlanıyor…" : "Excel"}
          </button>
        </div>
      </div>

      {activeFilters.length > 0 && (
        <div
          className={cn(
            "flex flex-wrap items-center gap-1.5 border-b px-3 py-1 text-xs",
            activeFilters.length > 1
              ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
              : "border-border bg-muted/20 text-muted-foreground",
          )}
          role="status"
        >
          <FilterIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="font-semibold">
            {activeFilters.length > 1
              ? `${activeFilters.length} süzgeç birlikte açık (hepsine uyan firmalar gösteriliyor):`
              : "Süzgeç açık:"}
          </span>
          {activeFilters.map((f) => (
            <button
              key={f.label}
              type="button"
              onClick={f.clear}
              title="Bu süzgeci kapat"
              className="inline-flex items-center gap-1 rounded-full border border-current/30 bg-background/70 px-2 py-0.5 font-medium hover:bg-background"
            >
              {f.label}
              <X className="size-3" aria-hidden />
            </button>
          ))}
          {activeFilters.length > 1 && (
            <button type="button" onClick={clearAllFilters} className="ml-1 font-semibold underline">
              Hepsini temizle
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-muted/30 px-3 py-1 text-[11px] text-muted-foreground">
        <span>
          <b className="text-foreground">{list.filtered.length.toLocaleString("tr-TR")}</b> firma · toplam{" "}
          <b className="text-foreground">{formatMoney(list.total)}</b>
        </span>
        <Legend className="bg-emerald-200">Ödedi</Legend>
        <Legend className="bg-amber-200">Kısmen ödedi</Legend>
        <Legend className="bg-red-200">Ödemedi</Legend>
        <Legend className="bg-muted">Borcu yoktu / bilgi yok</Legend>
        <Legend className="border border-dashed border-slate-400 bg-transparent">Bakiyeden tahmin</Legend>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[900px] table-fixed text-sm">
          <colgroup>
            <col className="w-[26%]" />
            {months.map((m) => (
              <col key={m} />
            ))}
            <col className="w-[132px]" />
            <col className="w-[140px]" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-card text-[11px] text-muted-foreground">
            <tr className="border-b border-border [&>th]:px-1 [&>th]:py-1.5 [&>th]:font-medium">
              <th className="pl-3! text-left">Firma</th>
              {months.map((m) => (
                <th key={m} className="text-center" title={monthLong(m)}>
                  {monthShort(m)}
                </th>
              ))}
              <th className="text-right">Borç</th>
              <th className="pl-3! text-left">Durum</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 && (
              <tr>
                <td colSpan={months.length + 3} className="py-10 text-center text-muted-foreground">
                  {activeFilters.length ? (
                    <span className="flex flex-col items-center gap-2">
                      <span>
                        {activeFilters.length > 1 ? "Açık süzgeçlerin hepsine" : "Açık süzgece"} uyan firma yok:{" "}
                        <b className="text-foreground">{activeFilters.map((f) => f.label).join(" + ")}</b>
                      </span>
                      <button
                        type="button"
                        onClick={clearAllFilters}
                        className="rounded-lg border border-border px-3 py-1 text-xs font-medium text-foreground hover:bg-muted"
                      >
                        Süzgeçleri temizle
                      </button>
                    </span>
                  ) : (
                    "Kayıt yok."
                  )}
                </td>
              </tr>
            )}
            {pageRows.map(({ r, cal, status }) => (
              <tr
                key={r.firmRef}
                onClick={() => onOpen(r)}
                className={cn(
                  "cursor-pointer border-b border-border/60 transition-colors hover:bg-muted/40",
                  openedRef === r.firmRef && "bg-accent/60 hover:bg-accent/60",
                )}
              >
                <td className="px-3 py-1">
                  <div className="truncate font-medium" title={r.title}>
                    {r.title}
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="truncate">
                      {[r.unit, r.code, r.assignee?.name].filter(Boolean).join(" · ") || "—"}
                    </span>
                    <ReplyTag reply={r.firm.lastReply} className="min-w-0" />
                  </div>
                </td>
                {months.map((m, i) => {
                  const s = cal?.s[i] ?? "-";
                  const paid = cal?.paid[i];
                  const est = cal?.est[i] === "1";
                  return (
                    <td key={m} className="px-0.5 py-1">
                      <span
                        title={`${monthLong(m)}: ${s === "p" ? `ödedi ${formatMoney(paid ?? 0)}` : s === "k" ? `kısmen ödedi ${formatMoney(paid ?? 0)}` : s === "u" ? "ödemedi" : s === "g" ? "listeden çıktı: son Excel'de yok, ödeme bilgisi gelmedi" : s === "n" ? "borcu yoktu" : "bilgi yok"}${est ? " (tahmin)" : ""}`}
                        className={cn(
                          "flex h-6 items-center justify-center rounded text-[10px] font-medium",
                          s === "p" && "bg-emerald-100 text-emerald-900",
                          s === "k" && "bg-amber-100 text-amber-900",
                          s === "g" && "border border-sky-300 bg-sky-50 text-sky-800",
                          s === "u" && "bg-red-100 text-red-800",
                          (s === "n" || s === "-") && "bg-muted/60",
                          est && s !== "-" && "border border-dashed border-current/40",
                        )}
                      >
                        {(s === "p" || s === "k") && paid ? shortMoney(paid) : s === "u" ? "✕" : s === "g" ? "?" : ""}
                      </span>
                    </td>
                  );
                })}
                <td className="px-1 py-1 text-right">
                  <span className="block font-mono tabular-nums">{formatMoney(r.balance).replace(/,\d{2}$/, "")}</span>
                  <FreshTag row={r} today={today} />
                  <InvoiceTag row={r} today={today} />
                </td>
                <td className={cn("px-3 py-1 text-xs font-medium", TONE_TEXT[status.tone])}>{status.label}</td>
              </tr>
            ))}
            {more && (
              <tr ref={sentinel as React.RefObject<HTMLTableRowElement>}>
                <td colSpan={months.length + 3} className="py-3 text-center text-xs text-muted-foreground">
                  Yükleniyor…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Legend({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn("inline-block size-3 rounded-sm", className)} aria-hidden />
      {children}
    </span>
  );
}
