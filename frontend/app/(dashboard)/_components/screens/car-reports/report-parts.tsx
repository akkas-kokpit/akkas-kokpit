"use client";

import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronDown, CircleAlert, Download, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { END_REASON_LABELS, formatShort, fullName } from "@/lib/assignments";
import {
  downloadReport,
  formatClock,
  passengerLabel,
  rangeInDay,
  type ActivityItem,
  type CancelledItem,
  type UsageSegment,
} from "@/lib/daily-reports";
import { cn } from "@/lib/utils";

/* ---------- Üst kısım ---------- */

export function StatTiles({
  items,
}: {
  items: { label: string; value: number }[];
}) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2.5">
      {items.map((item) => (
        <div
          key={item.label}
          className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3"
        >
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className="font-mono text-2xl font-semibold tabular-nums">
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline gap-3">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {hint && <span className="text-xs text-subtle">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-border bg-card px-5 py-5 text-sm text-muted-foreground">
      {children}
    </p>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{message}</span>
    </div>
  );
}

export function ExportButton({
  kind,
  value,
  label = "Excel indir",
}: {
  kind: "daily" | "weekly";
  value: string;
  label?: string;
}) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setIsBusy(true);
    setError(null);
    try {
      await downloadReport(kind, value);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rapor indirilemedi.");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button onClick={handleClick} disabled={isBusy} className="h-9 gap-1.5 px-3 text-xs font-semibold sm:h-8">
        <Download className="size-3.5" aria-hidden />
        {isBusy ? "Hazırlanıyor..." : label}
      </Button>
      {error && <span className="text-xs text-warning">{error}</span>}
    </div>
  );
}

/* ---------- Tablonun altındaki kapalı paneller ---------- */

export type ReportPanelItem = {
  title: string;
  count: number;
  content: ReactNode;
};

/**
 * İkincil bilgiler alt alta, kapalı gelir. Aynı anda yalnız biri açılır;
 * içerik aşağı doğru açılır, üstteki tabloyu kısaltmaz (geniş ekranda
 * yalnız kapalı başlıkların yüksekliği kadar yer ayrılır).
 */
export function ReportPanels({ items }: { items: ReportPanelItem[] }) {
  const [openTitle, setOpenTitle] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  // Açılan içerik ekranın altında kalmasın
  useEffect(() => {
    if (!openTitle) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    contentRef.current?.scrollIntoView({
      block: "nearest",
      behavior: calm ? "auto" : "smooth",
    });
  }, [openTitle]);

  return (
    <div
      className={cn(
        "flex shrink-0 flex-col gap-2",
        // Başlık 26px, ara 8px
        items.length === 3 ? "md:h-[94px]" : "md:h-[60px]",
      )}
    >
      {items.map(({ title, count, content }) => {
        const isEmpty = count === 0;
        const isOpen = openTitle === title && !isEmpty;
        return (
          <Fragment key={title}>
            <button
              type="button"
              disabled={isEmpty}
              aria-expanded={isOpen}
              onClick={() => setOpenTitle(isOpen ? null : title)}
              className={cn(
                "flex h-[26px] shrink-0 items-center justify-between rounded-lg border border-border bg-card px-3 text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                isEmpty
                  ? "text-muted-foreground"
                  : "font-medium hover:bg-secondary",
                isOpen && "bg-secondary",
              )}
            >
              {title}
              {isEmpty ? (
                <span className="text-[11px]">Yok</span>
              ) : (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="rounded-full bg-secondary px-1.5 text-[11px] leading-4 tabular-nums">
                    {count}
                  </span>
                  <ChevronDown
                    className={cn(
                      "size-3.5 transition-transform",
                      isOpen && "rotate-180",
                    )}
                    aria-hidden
                  />
                </span>
              )}
            </button>

            {isOpen && (
              <div
                ref={contentRef}
                className="relative shrink-0 rounded-lg border border-border bg-card p-2 md:max-h-80 md:overflow-auto"
              >
                {content}
              </div>
            )}
          </Fragment>
        );
      })}
      {/* Açıkken sayfanın altında boşluk kalsın */}
      {items.some((i) => i.title === openTitle && i.count > 0) && (
        <div className="hidden h-6 shrink-0 md:block" aria-hidden />
      )}
    </div>
  );
}

/* ---------- Kullanım satırları ---------- */

function segmentStatus(segment: UsageSegment): string | null {
  if (segment.isOngoing) return "şu an";
  if (segment.isPlanned) return "planlandı";
  if (segment.endReason)
    return END_REASON_LABELS[segment.endReason].toLocaleLowerCase("tr-TR");
  return null;
}

/** Bir günün kullanım dönemleri: "Nazlı Öğel 13:00–18:00 · geçici" */
export function SegmentList({
  segments,
  date,
}: {
  segments: UsageSegment[];
  date: string;
}) {
  if (segments.length === 0) {
    return <span className="text-subtle">—</span>;
  }

  return (
    <ul className="flex flex-col gap-1">
      {segments.map((segment) => {
        const status = segmentStatus(segment);
        return (
          <li
            key={`${segment.assignmentId}-${segment.from}`}
            title={
              [
                segment.owner
                  ? `Asıl sahibi: ${fullName(segment.owner)}`
                  : null,
                segment.endedBy
                  ? `Bitiren: ${fullName(segment.endedBy)}`
                  : null,
                segment.passengers?.length
                  ? `İlave kişi: ${segment.passengers.map(passengerLabel).join(", ")}`
                  : null,
                segment.note ? `Not: ${segment.note}` : null,
              ]
                .filter(Boolean)
                .join("\n") || undefined
            }
            className={cn(
              "flex flex-wrap items-baseline gap-x-2",
              segment.isPlanned && "text-muted-foreground",
            )}
          >
            <span className="font-medium">{fullName(segment.user)}</span>
            {/* Araçla birlikte gidenler */}
            {segment.passengers && segment.passengers.length > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                <UserPlus className="size-3 shrink-0" aria-hidden />
                {segment.passengers.map(passengerLabel).join(", ")}
              </span>
            )}
            <span className="font-mono text-xs text-muted-foreground">
              {rangeInDay(segment, date)}
            </span>
            {segment.kind === "TEMPORARY" && (
              <span className="rounded border border-input px-1.5 text-[11px] text-muted-foreground">
                geçici
              </span>
            )}
            {status && (
              <span className="text-[11px] text-subtle">{status}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- İptaller ve işlemler ---------- */

export function CancellationsTable({ items }: { items: CancelledItem[] }) {
  if (items.length === 0) {
    return <EmptyNote>İptal edilen atama yok.</EmptyNote>;
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full min-w-[640px] text-[13px]">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            {["Araç", "Kişi", "Planlanan", "İptal eden", "Sebep"].map(
              (label) => (
                <th
                  key={label}
                  scope="col"
                  className="border-b border-border px-3 py-1.5 font-medium"
                >
                  {label}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr
              key={item.assignmentId}
              className="border-b border-secondary last:border-b-0"
            >
              <td className="whitespace-nowrap px-3 py-1 font-mono text-xs">
                {item.vehicle.plate}
              </td>
              <td className="px-3 py-1">
                {fullName(item.user)}
                {item.kind === "TEMPORARY" && (
                  <span className="ml-2 text-[11px] text-subtle">geçici</span>
                )}
              </td>
              <td className="whitespace-nowrap px-3 py-1 text-muted-foreground">
                {formatShort(item.startedAt)} –{" "}
                {item.endedAt ? formatShort(item.endedAt) : "süresiz"}
              </td>
              {/* İsim ve saat yan yana: satır tek sıra kalsın */}
              <td className="px-3 py-1 text-muted-foreground">
                {item.cancelledBy ? fullName(item.cancelledBy) : "—"}
                <span className="ml-1.5 whitespace-nowrap text-[11px] text-subtle">
                  {formatShort(item.cancelledAt)}
                </span>
              </td>
              <td className="px-3 py-1 text-muted-foreground">
                {item.reason ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ACTIVITY_LIMIT = 12;

export function ActivityList({
  items,
  showDate = false,
}: {
  items: ActivityItem[];
  showDate?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);

  if (items.length === 0) {
    return <EmptyNote>Bu aralıkta yapılan işlem yok.</EmptyNote>;
  }

  // En yeni işlem üstte
  const ordered = [...items].reverse();
  const visible = showAll ? ordered : ordered.slice(0, ACTIVITY_LIMIT);

  return (
    <div className="flex flex-col gap-1.5">
      <ol className="overflow-hidden rounded-xl border border-border bg-card">
        {visible.map((item) => (
          <li
            key={item.id}
            className="grid grid-cols-[64px_minmax(0,1fr)] items-baseline gap-2 border-b border-secondary px-3 py-1 text-[13px] last:border-b-0 sm:grid-cols-[80px_150px_minmax(0,1fr)]"
          >
            <span className="font-mono text-xs text-muted-foreground">
              {showDate ? formatShort(item.at) : formatClock(item.at)}
            </span>
            <span className="hidden truncate text-muted-foreground sm:block">
              {fullName(item.actor)}
            </span>
            <span className="min-w-0">
              {/* Plaka, kişi ve işlem tek satırda */}
              <span className="font-mono text-xs">{item.vehicle.plate}</span>
              <span className="text-muted-foreground">
                {" "}
                · {fullName(item.user)}
              </span>
              <span> · {item.description}</span>
            </span>
          </li>
        ))}
      </ol>
      {items.length > ACTIVITY_LIMIT && (
        <button
          type="button"
          onClick={() => setShowAll((value) => !value)}
          className="self-start text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {showAll ? "Daha az göster" : `Tümünü göster (${items.length})`}
        </button>
      )}
    </div>
  );
}