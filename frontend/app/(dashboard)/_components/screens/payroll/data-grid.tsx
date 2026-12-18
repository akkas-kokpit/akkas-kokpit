"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Columns3, Eraser } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * DİA tarzı tablo: başlıkların üstünde sütun filtre satırı, başlığa tıklayınca
 * sıralama, "Sütunlar" ile gizleme, satır seçimi (tıklama, boşluk tuşu,
 * onay kutusu), çift tıklama / Enter ile açma ve toplam satırı.
 */

export type GridColumn<T> = {
  key: string;
  label: string;
  /** Başlık ipucu */
  title?: string;
  align?: "left" | "right" | "center";
  /** Hücre arka planı (sütun grubu rengi) */
  tone?: string;
  className?: string;
  /** Filtre, sıralama ve dışa aktarma için değer */
  value: (row: T) => string | number | null;
  /** Ekranda gösterim; verilmezse value */
  render?: (row: T) => ReactNode;
  /** Toplam satırı: "sum" sayıları toplar, fonksiyon serbest içerik */
  total?: "sum" | ((rows: T[]) => ReactNode);
  /** Toplam hücresinin gösterimi (ör. para biçimi) */
  formatTotal?: (value: number) => ReactNode;
  /** Başlangıçta gizli */
  hidden?: boolean;
  /** Yazdırma / Excel biçimi */
  numeric?: "money" | "int";
};

type Sort = { key: string; dir: "asc" | "desc" } | null;

const trLower = (text: string) => text.toLocaleLowerCase("tr-TR");

function loadHidden(storageKey: string | undefined, columns: GridColumn<unknown>[]) {
  const fallback = new Set(columns.filter((column) => column.hidden).map((column) => column.key));
  if (!storageKey) return fallback;
  try {
    const raw = window.localStorage.getItem(storageKey);
    return raw ? new Set<string>(JSON.parse(raw) as string[]) : fallback;
  } catch {
    return fallback;
  }
}

export function DataGrid<T>({
  columns,
  rows,
  rowKey,
  selected,
  onSelectedChange,
  multiSelect = false,
  onOpen,
  rowClassName,
  storageKey,
  emptyText,
  loading,
  toolbar,
  onVisibleRowsChange,
  totalLabelKey,
  maxHeight = "max-h-[calc(100vh-330px)]",
  fill = false,
}: {
  columns: GridColumn<T>[];
  rows: T[];
  rowKey: (row: T) => number;
  selected: Set<number>;
  onSelectedChange: (next: Set<number>) => void;
  /** Açıkken tıklama seçimi ekler/çıkarır ve onay kutuları görünür */
  multiSelect?: boolean;
  onOpen?: (row: T) => void;
  rowClassName?: (row: T) => string | undefined;
  /** Gizli sütunlar tarayıcıda bu anahtarla hatırlanır */
  storageKey?: string;
  emptyText: ReactNode;
  loading?: boolean;
  /** Tablonun üst çubuğunda sağa eklenecek içerik */
  toolbar?: ReactNode;
  onVisibleRowsChange?: (rows: T[]) => void;
  /** "Toplam · n" yazısının duracağı sütun */
  totalLabelKey?: string;
  maxHeight?: string;
  /** Üst kutunun yüksekliğini doldurur; kaydırma yalnız tablonun içinde olur */
  fill?: boolean;
}) {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<Sort>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(columns.filter((c) => c.hidden).map((c) => c.key)));
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);

  useEffect(() => {
    // Tarayıcıda hatırlanan gizli sütunlar
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHidden(loadHidden(storageKey, columns as GridColumn<unknown>[]));
    // Sütun listesi sabit; yalnız anahtar değişince yeniden oku
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen]);

  const visibleColumns = columns.filter((column) => !hidden.has(column.key));

  const filtered = useMemo(() => {
    const active = Object.entries(filters).filter(([, text]) => text.trim());
    let list = rows;
    if (active.length) {
      const byKey = new Map(columns.map((column) => [column.key, column]));
      list = rows.filter((row) =>
        active.every(([key, text]) => {
          const column = byKey.get(key);
          if (!column) return true;
          const raw = column.value(row);
          const cell = raw === null || raw === undefined ? "" : String(raw);
          const needle = trLower(text.trim());
          // Sayılarda hem "42840" hem "42.840,00" yazılabilsin
          const formatted = typeof raw === "number" ? raw.toLocaleString("tr-TR", { minimumFractionDigits: 2 }) : "";
          return trLower(cell).includes(needle) || trLower(formatted).includes(needle);
        }),
      );
    }
    if (sort) {
      const column = columns.find((item) => item.key === sort.key);
      if (column) {
        const factor = sort.dir === "asc" ? 1 : -1;
        list = [...list].sort((a, b) => {
          const x = column.value(a);
          const y = column.value(b);
          if (x === y) return 0;
          if (x === null || x === undefined || x === "") return 1;
          if (y === null || y === undefined || y === "") return -1;
          if (typeof x === "number" && typeof y === "number") return (x - y) * factor;
          return String(x).localeCompare(String(y), "tr", { numeric: true }) * factor;
        });
      }
    }
    return list;
  }, [rows, filters, sort, columns]);

  useEffect(() => {
    onVisibleRowsChange?.(filtered);
  }, [filtered, onVisibleRowsChange]);

  function toggleColumn(key: string) {
    const next = new Set(hidden);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setHidden(next);
    if (storageKey) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify([...next]));
      } catch {
        // depolama kapalı: yalnız bu sayfada geçerli
      }
    }
  }

  function clickRow(id: number) {
    if (multiSelect) {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      onSelectedChange(next);
    } else {
      onSelectedChange(new Set([id]));
    }
  }

  function onKey(event: KeyboardEvent<HTMLTableRowElement>, row: T, index: number) {
    const id = rowKey(row);
    if (event.key === "Enter") onOpen?.(row);
    else if (event.key === " ") {
      // Boşluk: seçime ekle/çıkar (DİA'daki gibi)
      event.preventDefault();
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      onSelectedChange(next);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const target = bodyRef.current?.querySelectorAll<HTMLTableRowElement>("tr[data-row]")[
        index + (event.key === "ArrowDown" ? 1 : -1)
      ];
      target?.focus();
    }
  }

  const allSelected = filtered.length > 0 && filtered.every((row) => selected.has(rowKey(row)));
  const alignClass = (column: GridColumn<T>) =>
    column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : "text-left";
  const hasTotals = visibleColumns.some((column) => column.total) || Boolean(totalLabelKey);
  const activeFilters = Object.values(filters).filter((text) => text.trim()).length;

  return (
    <div className={cn("overflow-hidden rounded-2xl border border-border bg-card", fill && "flex h-full min-h-0 flex-col")}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
        <span>
          {filtered.length === rows.length ? `${rows.length} kayıt` : `${filtered.length} / ${rows.length} kayıt`}
          {selected.size > 0 && ` · ${selected.size} seçili`}
        </span>
        {activeFilters > 0 && (
          <button type="button" onClick={() => setFilters({})} className="flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-muted">
            <Eraser className="size-3.5" /> Filtreleri temizle
          </button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {toolbar}
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((value) => !value)}
              aria-expanded={menuOpen}
              className="flex items-center gap-1 rounded-md border border-border px-2 py-1 hover:bg-muted"
            >
              <Columns3 className="size-3.5" /> Sütunlar
              {hidden.size > 0 && <span className="text-amber-700 dark:text-amber-300">({hidden.size} gizli)</span>}
            </button>
            {menuOpen && (
              <div className="absolute top-full right-0 z-40 mt-1 max-h-96 w-64 overflow-auto rounded-xl border border-border bg-card p-1 text-sm text-foreground shadow-lg">
                {columns.map((column) => (
                  <label key={column.key} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 hover:bg-muted">
                    <input
                      type="checkbox"
                      checked={!hidden.has(column.key)}
                      onChange={() => toggleColumn(column.key)}
                      className="size-4 accent-teal-600"
                    />
                    {column.label}
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className={cn("overflow-auto", fill ? "min-h-0 flex-1" : cn("min-h-72", maxHeight))}>
        <table className="w-max min-w-full border-collapse text-[13px]">
          <thead className="sticky top-0 z-20 bg-card">
            {/* Filtre satırı */}
            <tr>
              <th className="w-9 bg-card px-2 py-1" />
              {visibleColumns.map((column) => (
                <th key={column.key} className="bg-card px-1 py-1">
                  <input
                    value={filters[column.key] ?? ""}
                    onChange={(e) => setFilters((current) => ({ ...current, [column.key]: e.target.value }))}
                    aria-label={`${column.label} süz`}
                    className={cn(
                      "h-6 w-full min-w-12 rounded border border-transparent bg-muted/60 px-1.5 text-xs font-normal outline-none focus:border-ring",
                      filters[column.key]?.trim() && "border-amber-400 bg-amber-300/30",
                    )}
                  />
                </th>
              ))}
            </tr>
            {/* Başlıklar */}
            <tr>
              <th className="w-9 bg-card px-2 py-2 shadow-[inset_0_-1px_0_var(--border)]">
                {multiSelect && (
                  <input
                    type="checkbox"
                    aria-label="Tümünü seç"
                    className="size-4 accent-teal-600"
                    checked={allSelected}
                    onChange={(e) =>
                      onSelectedChange(e.target.checked ? new Set(filtered.map((row) => rowKey(row))) : new Set())
                    }
                  />
                )}
              </th>
              {visibleColumns.map((column) => {
                const active = sort?.key === column.key;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    title={column.title}
                    aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn(
                      "bg-card px-2.5 py-2 text-xs font-medium whitespace-nowrap text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]",
                      alignClass(column),
                    )}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSort(!active ? { key: column.key, dir: "asc" } : sort!.dir === "asc" ? { key: column.key, dir: "desc" } : null)
                      }
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      {column.label}
                      {active && (sort!.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody ref={bodyRef} className="tabular-nums">
            {loading ? (
              <tr><td colSpan={visibleColumns.length + 1} className="py-10 text-center text-muted-foreground">Yükleniyor…</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={visibleColumns.length + 1} className="py-12 text-center text-muted-foreground">{emptyText}</td></tr>
            ) : (
              filtered.map((row, index) => {
                const id = rowKey(row);
                const isSelected = selected.has(id);
                return (
                  <tr
                    key={id}
                    data-row
                    tabIndex={0}
                    aria-selected={isSelected}
                    onClick={() => clickRow(id)}
                    onDoubleClick={() => onOpen?.(row)}
                    onKeyDown={(event) => onKey(event, row, index)}
                    className={cn(
                      "cursor-default border-b border-border/50 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      isSelected ? "bg-amber-300/40 dark:bg-amber-400/20" : "hover:bg-muted/60",
                      rowClassName?.(row),
                    )}
                  >
                    <td className="px-2 py-1.5">
                      {multiSelect && (
                        <input
                          type="checkbox"
                          tabIndex={-1}
                          readOnly
                          checked={isSelected}
                          aria-hidden
                          className="pointer-events-none size-4 accent-teal-600"
                        />
                      )}
                    </td>
                    {visibleColumns.map((column) => (
                      <td
                        key={column.key}
                        className={cn("px-2.5 py-1.5 whitespace-nowrap", alignClass(column), !isSelected && column.tone, column.className)}
                      >
                        {column.render ? column.render(row) : (column.value(row) ?? "")}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
          {hasTotals && filtered.length > 0 && (
            <tfoot className="sticky bottom-0 z-10 bg-card tabular-nums">
              <tr className="font-semibold">
                <td className="bg-card shadow-[inset_0_1px_0_var(--border)]" />
                {visibleColumns.map((column) => {
                  let content: ReactNode = "";
                  if (column.key === totalLabelKey) content = `Toplam · ${filtered.length}`;
                  else if (column.total === "sum") {
                    const sum = filtered.reduce((total, row) => {
                      const value = column.value(row);
                      return total + (typeof value === "number" ? Math.round(value * 100) : 0);
                    }, 0) / 100;
                    content = column.formatTotal ? column.formatTotal(sum) : sum;
                  } else if (typeof column.total === "function") content = column.total(filtered);
                  return (
                    <td key={column.key} className={cn("bg-card px-2.5 py-2 whitespace-nowrap shadow-[inset_0_1px_0_var(--border)]", alignClass(column))}>
                      {content}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
