"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

export const PAGE_SIZE = 10;

/** Listeyi sayfaya böler; sayfa sayısı küçülürse son sayfaya düşer. */
export function paginate<T>(items: T[], page: number, size = PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * size;
  const pageRows = items.slice(pageStart, pageStart + size);

  return { pageRows, pageCount, currentPage, pageStart };
}

function getPageItems(current: number, total: number): (number | "gap")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);

  const items: (number | "gap")[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) items.push("gap");
  for (let i = start; i <= end; i++) items.push(i);
  if (end < total - 1) items.push("gap");
  items.push(total);

  return items;
}

/** Kaydırırken üstte sabit kalan başlık hücresi. */
export function Th({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={cn(
        // Alt çizgi gölgeyle verildi, çünkü sticky hücrede border kayıp gidiyor.
        "sticky top-0 z-10 bg-card px-[18px] py-3 font-medium shadow-[inset_0_-1px_0_var(--border)]",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function EmptyRow({
  colSpan,
  children,
}: {
  colSpan: number;
  children: React.ReactNode;
}) {
  return (
    <tr>
      <td
        colSpan={colSpan}
        className="px-[18px] py-12 text-center text-muted-foreground"
      >
        {children}
      </td>
    </tr>
  );
}

/** Satırdaki ikonlu buton; üzerine gelince alttan tooltip çıkar. */
export function RowAction({
  label,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="group/tip relative">
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        disabled={disabled}
        className={cn(
          "flex size-9 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors",
          "hover:border-border hover:bg-popover hover:text-foreground",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "disabled:pointer-events-none disabled:opacity-40",
          active && "border-border bg-popover text-foreground",
        )}
      >
        {children}
      </button>
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute right-0 top-full z-20 mt-1.5 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-[11px] font-medium text-background opacity-0 shadow-md transition-opacity",
          "group-hover/tip:opacity-100 group-focus-within/tip:opacity-100",
        )}
      >
        {label}
      </span>
    </div>
  );
}

export function Pagination({
  page,
  pageCount,
  from,
  to,
  total,
  unit,
  onChange,
}: {
  page: number;
  pageCount: number;
  from: number;
  to: number;
  total: number;
  /** "kişi", "araç" gibi */
  unit: string;
  onChange: (page: number) => void;
}) {
  return (
    <nav
      aria-label="Sayfalama"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-[18px] py-3"
    >
      <p className="text-xs text-muted-foreground tabular-nums">
        {from}–{to} / {total} {unit}
      </p>

      {pageCount > 1 && (
        <div className="flex items-center gap-1">
          <PageButton
            aria-label="Önceki sayfa"
            disabled={page === 1}
            onClick={() => onChange(page - 1)}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </PageButton>

          {getPageItems(page, pageCount).map((item, i) =>
            item === "gap" ? (
              <span key={`gap-${i}`} className="px-1 text-xs text-subtle">
                …
              </span>
            ) : (
              <PageButton
                key={item}
                aria-current={item === page ? "page" : undefined}
                active={item === page}
                onClick={() => onChange(item)}
              >
                {item}
              </PageButton>
            ),
          )}

          <PageButton
            aria-label="Sonraki sayfa"
            disabled={page === pageCount}
            onClick={() => onChange(page + 1)}
          >
            <ChevronRight className="size-4" aria-hidden />
          </PageButton>
        </div>
      )}
    </nav>
  );
}

function PageButton({
  active,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-[13px] tabular-nums transition-colors",
        active
          ? "bg-accent font-medium text-accent-foreground"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground",
        "disabled:pointer-events-none disabled:opacity-40",
        className,
      )}
    />
  );
}
