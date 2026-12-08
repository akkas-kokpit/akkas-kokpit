"use client";

import { useEffect, useState } from "react";
import { BriefcaseBusiness, FileText, Handshake, Timer, type LucideIcon } from "lucide-react";

import { ApiError } from "@/lib/api";
import {
  fetchActivity,
  type Activity,
  type ActivityBucket,
  type ActivityRange,
} from "@/lib/performance";
import { cn } from "@/lib/utils";

type MetricKey = "workedMinutes" | "reportDays" | "visits" | "offers";

const METRICS: {
  key: MetricKey;
  label: string;
  icon: LucideIcon;
  format: (value: number) => string;
  unit: string;
}[] = [
  {
    key: "workedMinutes",
    label: "Çalışılan süre",
    icon: Timer,
    format: (value) =>
      (value / 60).toLocaleString("tr-TR", { maximumFractionDigits: 1 }),
    unit: "saat",
  },
  {
    key: "reportDays",
    label: "Gönderilen günlük rapor",
    icon: FileText,
    format: (value) => value.toLocaleString("tr-TR", { maximumFractionDigits: 1 }),
    unit: "gün",
  },
  {
    key: "visits",
    label: "Müşteri görüşmesi",
    icon: Handshake,
    format: (value) => value.toLocaleString("tr-TR", { maximumFractionDigits: 1 }),
    unit: "adet",
  },
  {
    key: "offers",
    label: "Hazırlanan teklif",
    icon: BriefcaseBusiness,
    format: (value) => value.toLocaleString("tr-TR", { maximumFractionDigits: 1 }),
    unit: "adet",
  },
];

/**
 * Haftalık (son 12 hafta) / aylık (son 6 ay) iş hareketleri.
 * Her metrik kendi küçük grafiğinde: ölçekleri farklı olduğu için tek eksende
 * birleştirilmez. Kaydı olmayan metrikler gösterilmez.
 * Kaynak: backend/src/services/performance-activity.service.ts
 */
export function ActivityCharts({
  userId,
  title = "Çalışma hareketleri",
  compact = false,
}: {
  userId?: number;
  title?: string;
  /** Dar alan (yan panel): grafikler alt alta */
  compact?: boolean;
}) {
  const [range, setRange] = useState<ActivityRange>("week");
  const [data, setData] = useState<Activity | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchActivity(range, userId)
      .then((result) => {
        if (!active) return;
        setData(result);
        setError(null);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof ApiError ? reason.message : "Grafikler alınamadı.");
      });
    return () => {
      active = false;
    };
  }, [range, userId]);

  const metrics = data ? METRICS.filter((metric) => data.totals[metric.key] > 0) : [];
  const hidden = data ? METRICS.filter((metric) => data.totals[metric.key] === 0) : [];

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="text-xs text-muted-foreground">
            {range === "week" ? "Son 12 hafta" : "Son 6 ay"} · ÇSYS, günlük rapor, müşteri ziyareti ve teklif kayıtlarından
          </p>
        </div>
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5" role="tablist" aria-label="Aralık">
          {(
            [
              ["week", "Haftalık"],
              ["month", "Aylık"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={range === value}
              onClick={() => setRange(value)}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                range === value ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!data && <p className="py-8 text-center text-sm text-muted-foreground">{error ?? "Yükleniyor…"}</p>}

      {data && metrics.length === 0 && (
        <p className="py-8 text-center text-sm text-muted-foreground">Bu aralıkta kayıt bulunamadı.</p>
      )}

      {data && metrics.length > 0 && (
        <div className={cn("grid gap-3", !compact && "md:grid-cols-2")}>
          {metrics.map((metric) => (
            <MetricChart key={metric.key} metric={metric} activity={data} />
          ))}
        </div>
      )}

      {data && metrics.length > 0 && hidden.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Kaydı olmadığı için gösterilmeyen: {hidden.map((metric) => metric.label.toLocaleLowerCase("tr")).join(", ")}
        </p>
      )}
    </section>
  );
}

function MetricChart({
  metric,
  activity,
}: {
  metric: (typeof METRICS)[number];
  activity: Activity;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const buckets = activity.buckets;
  const values = buckets.map((bucket) => bucket[metric.key]);
  const max = Math.max(...values, 1);
  const done = buckets.filter((bucket) => bucket.key !== activity.currentKey);
  const avg = done.length ? done.reduce((sum, bucket) => sum + bucket[metric.key], 0) / done.length : 0;
  const current = buckets[buckets.length - 1][metric.key];
  const period = activity.range === "week" ? "hafta" : "ay";

  // Çizim alanı
  const width = 320;
  const height = 120;
  const pad = { top: 8, bottom: 20, left: 4, right: 4 };
  const slot = (width - pad.left - pad.right) / buckets.length;
  const barWidth = Math.max(4, slot - 2); // 2px boşluk
  const plotHeight = height - pad.top - pad.bottom;
  const y = (value: number) => pad.top + plotHeight - (value / max) * plotHeight;
  const avgY = y(avg);

  const barPath = (x: number, top: number, w: number, bottom: number) => {
    const h = bottom - top;
    if (h <= 0) return "";
    const r = Math.min(4, w / 2, h);
    return `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${bottom} Z`;
  };

  const hovered: ActivityBucket | null = hover === null ? null : buckets[hover];

  return (
    <div className="rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <metric.icon className="h-4 w-4 text-muted-foreground" />
          {metric.label}
        </p>
        <p className="text-right text-xs text-muted-foreground">
          Ortalama{" "}
          <span className="font-semibold text-foreground tabular-nums">{metric.format(avg)}</span> {metric.unit}/{period}
        </p>
      </div>
      <p className="mt-1 text-2xl font-semibold tabular-nums">
        {metric.format(current)}
        <span className="ml-1 text-xs font-normal text-muted-foreground">
          {metric.unit} · bu {period} (sürüyor)
        </span>
      </p>

      <div className="relative mt-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full"
          role="img"
          aria-label={`${metric.label}, ${period}lık`}
          onMouseLeave={() => setHover(null)}
        >
          <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} className="stroke-border" strokeWidth="1" />
          {avg > 0 && (
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={avgY}
              y2={avgY}
              strokeDasharray="3 3"
              strokeWidth="1"
              className="stroke-muted-foreground/60"
            />
          )}
          {buckets.map((bucket, i) => {
            const value = bucket[metric.key];
            const x = pad.left + i * slot + (slot - barWidth) / 2;
            const isCurrent = bucket.key === activity.currentKey;
            const showLabel = activity.range === "month" || i % 2 === 1 || isCurrent;
            return (
              <g key={bucket.key}>
                <path
                  d={barPath(x, y(value), barWidth, y(0))}
                  className={cn(
                    isCurrent ? "fill-teal-600/45" : "fill-teal-600",
                    hover !== null && hover !== i && "opacity-50",
                  )}
                />
                {showLabel && (
                  <text
                    x={x + barWidth / 2}
                    y={height - 6}
                    textAnchor="middle"
                    className="fill-muted-foreground text-[8px]"
                  >
                    {bucket.label}
                  </text>
                )}
                {/* Geniş tıklama/hover alanı */}
                <rect
                  x={pad.left + i * slot}
                  y={0}
                  width={slot}
                  height={height}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  tabIndex={0}
                  aria-label={`${bucket.label}: ${metric.format(value)} ${metric.unit}`}
                />
              </g>
            );
          })}
        </svg>
        {hovered && hover !== null && (
          <div
            className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-md border bg-popover px-2 py-1 text-xs shadow-md"
            style={{ left: `${((pad.left + hover * slot + slot / 2) / width) * 100}%` }}
          >
            <p className="whitespace-nowrap text-muted-foreground">
              {activity.range === "week"
                ? `${hovered.start.split("-").reverse().slice(0, 2).join(".")} – ${hovered.end.split("-").reverse().slice(0, 2).join(".")}`
                : hovered.label}
            </p>
            <p className="whitespace-nowrap font-semibold tabular-nums">
              {metric.format(hovered[metric.key])} {metric.unit}
            </p>
          </div>
        )}
      </div>

      <table className="sr-only">
        <caption>{metric.label}</caption>
        <tbody>
          {buckets.map((bucket) => (
            <tr key={bucket.key}>
              <th>{bucket.label}</th>
              <td>
                {metric.format(bucket[metric.key])} {metric.unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
