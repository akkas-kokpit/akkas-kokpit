import type { ComponentType, ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Kartların ikon renkleri. Yeni bir renk gerekirse buraya ekleyin. */
export const STAT_TONES = {
  teal: "bg-teal-500/10 text-teal-700 dark:text-teal-300",
  amber: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  sky: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  violet: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  emerald: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  rose: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
} as const;

export type StatTone = keyof typeof STAT_TONES;

type StatCardProps = {
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  tone: StatTone;
  label: string;
  value: ReactNode;
  /** Kısa açıklama. Telefonda yer kaplamasın diye gizlenir. */
  hint?: ReactNode;
  /** Kart seçiliyse (ör. liste bu karta göre süzülüyorsa) çerçevesi renklenir. */
  active?: boolean;
  /** Verilirse kart düğme gibi davranır; verilmezse yalnızca bilgi kartıdır. */
  onClick?: () => void;
  /** Tek ekran sayfalarında: bilgisayarda alçak kart, sayı sağda */
  compact?: boolean;
  className?: string;
};

/**
 * Sayfa üstündeki özet kartı.
 *
 * Telefonda küçük: ikon etiketin yanında, alt açıklama gizli. Böylece kartlar
 * 2'li ya da 3'lü yan yana dizilebilir ve liste ekranın üstüne yaklaşır.
 * `sm` (640px) ve üstünde eski büyük görünüm aynen durur.
 *
 * Kartları dizen ızgarada telefon için sütun sayısını verin, ör.
 * `grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4`.
 */
export function StatCard({
  icon: Icon,
  tone,
  label,
  value,
  hint,
  active = false,
  onClick,
  compact = false,
  className,
}: StatCardProps) {
  const content = (
    <>
      {/* Geniş ekranda büyük ikon solda */}
      <span
        className={cn(
          "hidden size-10 shrink-0 items-center justify-center rounded-xl sm:flex",
          STAT_TONES[tone],
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          compact && "lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-x-2",
        )}
      >
        <span className="flex min-w-0 items-start gap-1.5 text-[11px] font-medium leading-tight text-muted-foreground sm:text-xs">
          {/* Telefonda küçük ikon etiketin yanında */}
          <span
            className={cn(
              "flex size-5 shrink-0 items-center justify-center rounded-md sm:hidden",
              STAT_TONES[tone],
            )}
          >
            <Icon className="size-3" aria-hidden />
          </span>
          <span className="line-clamp-2 sm:line-clamp-none sm:truncate">{label}</span>
        </span>
        <span
          className={cn(
            "mt-1 truncate text-base font-semibold tabular-nums sm:mt-0 sm:text-xl",
            compact && "lg:col-start-2 lg:row-span-2 lg:row-start-1",
          )}
        >
          {value}
        </span>
        {hint && (
          <span className="hidden truncate text-xs text-muted-foreground sm:block">{hint}</span>
        )}
      </div>
    </>
  );

  const base = cn(
    "flex min-w-0 items-start gap-3 rounded-xl border bg-card p-2.5 text-left sm:rounded-2xl sm:p-4",
    compact && "lg:items-center lg:rounded-xl lg:px-3 lg:py-1.5",
  );

  if (!onClick) {
    return <div className={cn(base, "border-border", className)}>{content}</div>;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        base,
        "transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        active ? "border-teal-500 ring-1 ring-teal-500/40" : "border-border",
        className,
      )}
    >
      {content}
    </button>
  );
}
