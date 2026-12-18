"use client";

import { useState, type RefObject } from "react";
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, ChevronsUpDown } from "lucide-react";

import { cn } from "@/lib/utils";

/* ---------- Sütun başlığına tıklayınca sıralama ---------- */

export type SortState<K extends string> = { key: K; dir: "asc" | "desc" } | null;

/**
 * Sıralama durumu: aynı başlığa tıklayınca yön değişir, üçüncü tıklamada varsayılan sıraya döner.
 * `firstDir`: başlığa ilk tıklamadaki yön (borçta büyükten küçüğe gibi).
 */
export function useSort<K extends string>(firstDir: Partial<Record<K, "asc" | "desc">> = {}) {
  const [sort, setSort] = useState<SortState<K>>(null);
  const toggle = (key: K) =>
    setSort((cur) => {
      const first = firstDir[key] ?? "asc";
      if (!cur || cur.key !== key) return { key, dir: first };
      if (cur.dir === first) return { key, dir: first === "asc" ? "desc" : "asc" };
      return null;
    });
  return { sort, toggle };
}

/** Değerlere göre sıralar; boş (null) değerler her zaman sonda */
export function sortBy<T, K extends string>(
  items: T[],
  sort: SortState<K>,
  value: (item: T, key: K) => string | number | null,
): T[] {
  if (!sort) return items;
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const va = value(a, sort.key);
    const vb = value(b, sort.key);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    if (typeof va === "number" && typeof vb === "number") return (va - vb) * sign;
    return String(va).localeCompare(String(vb), "tr", { numeric: true }) * sign;
  });
}

export function SortTh<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  className,
  right,
  hint,
}: {
  label: string;
  sortKey: K;
  sort: SortState<K>;
  onSort: (key: K) => void;
  className?: string;
  right?: boolean;
  /** Üzerine gelince açıklama (ör. "en eski ödenmemiş fatura") */
  hint?: string;
}) {
  const active = sort?.key === sortKey;
  const Icon = !active ? ChevronsUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th className={className} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        title={`${hint ? `${hint} · ` : ""}Sıralamak için tıklayın (tekrar tıklayınca ters, üçüncüde varsayılan)`}
        className={cn(
          "inline-flex items-center gap-1 rounded px-0.5 hover:text-foreground",
          right && "flex-row-reverse",
          active && "font-semibold text-foreground",
        )}
      >
        {label}
        <Icon className={cn("size-3", !active && "opacity-50")} aria-hidden />
      </button>
    </th>
  );
}

/* ---------- En üste / en alta ---------- */

/**
 * Listenin başına ya da sonuna tek tuşla gider. Liste kaydırdıkça yükleniyorsa
 * `beforeBottom` önce hepsini gösterir, sonra en alta kaydırılır.
 */
export function JumpButtons({
  scrollRef,
  beforeBottom,
  className,
}: {
  scrollRef: RefObject<HTMLElement | null>;
  beforeBottom?: () => void;
  className?: string;
}) {
  const go = (where: "top" | "bottom") => {
    const el = scrollRef.current;
    if (!el) return;
    if (where === "top") {
      el.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    beforeBottom?.();
    // Yeni satırlar çizildikten sonra kaydır
    requestAnimationFrame(() =>
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })),
    );
  };
  const btn =
    "inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground";
  return (
    <span className={cn("flex items-center gap-1", className)}>
      <button type="button" onClick={() => go("top")} className={btn} title="Listenin başına git">
        <ArrowUpToLine className="size-3.5" aria-hidden />
        En üst
      </button>
      <button type="button" onClick={() => go("bottom")} className={btn} title="Listenin sonuna git (hepsi yüklenir)">
        <ArrowDownToLine className="size-3.5" aria-hidden />
        En alt
      </button>
    </span>
  );
}
