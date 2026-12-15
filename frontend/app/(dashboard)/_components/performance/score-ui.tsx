"use client";

import { useState } from "react";
import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { BANDS, bandOf, formatScore, type TrendPoint, type WorkScore } from "@/lib/performance";
import { cn } from "@/lib/utils";

export const cardClass = "rounded-xl border bg-card p-5 shadow-sm";

/** Genel puan halkası; hedef noktası işaretli */
export function ScoreRing({
  score,
  target,
  size = "md",
}: {
  score: number | null;
  target: number;
  size?: "sm" | "md";
}) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const value = score ?? 0;
  const offset = circumference * (1 - value / 100);
  const targetAngle = (target / 100) * 360 - 90;
  const tx = 60 + radius * Math.cos((targetAngle * Math.PI) / 180);
  const ty = 60 + radius * Math.sin((targetAngle * Math.PI) / 180);
  const stroke = score === null ? "stroke-muted" : bandOf(value).stroke;

  return (
    <svg
      viewBox="0 0 120 120"
      className={cn("shrink-0", size === "md" ? "h-36 w-36" : "h-24 w-24")}
      role="img"
      aria-label={`Genel puan ${formatScore(score)} / 100`}
    >
      <circle cx="60" cy="60" r={radius} fill="none" strokeWidth="10" className="stroke-muted" />
      {score !== null && (
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform="rotate(-90 60 60)"
          className={stroke}
        />
      )}
      <circle cx={tx} cy={ty} r="4" className="fill-background stroke-foreground" strokeWidth="2">
        <title>Hedef: {target}</title>
      </circle>
      <text x="60" y="58" textAnchor="middle" className="fill-foreground text-[22px] font-semibold">
        {formatScore(score)}
      </text>
      <text x="60" y="76" textAnchor="middle" className="fill-muted-foreground text-[9px]">
        / 100 puan
      </text>
    </svg>
  );
}

export function BandChip({ score }: { score: number | null }) {
  if (score === null) {
    return (
      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
        Puan yok
      </span>
    );
  }
  const band = bandOf(score);
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", band.chip)}>
      {band.label}
    </span>
  );
}

/** Yatay puan çubuğu (0-100), hedef çizgisi isteğe bağlı */
export function ScoreBar({
  score,
  target,
  className,
}: {
  score: number | null;
  target?: number;
  className?: string;
}) {
  return (
    <div className={cn("relative h-2 rounded-full bg-muted", className)}>
      {score !== null && (
        <div
          className={cn("h-full rounded-full", bandOf(score).bar)}
          style={{ width: `${Math.max(0, Math.min(100, score))}%` }}
        />
      )}
      {target !== undefined && (
        <div
          className="absolute -top-1 h-4 w-0.5 bg-red-500"
          style={{ left: `${target}%` }}
          title={`Hedef ${target}`}
        />
      )}
    </div>
  );
}

/** Bileşen satırı: ad, ağırlık, puan ve çubuk */
export function ComponentRow({
  label,
  hint,
  weight,
  score,
  target,
}: {
  label: string;
  hint?: string;
  weight: number;
  score: number | null;
  target: number;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
        <span className="min-w-0">
          {label}
          {hint && <span className="ml-1.5 text-xs text-muted-foreground">{hint}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-3">
          <span className="text-xs text-muted-foreground">
            {weight ? `Ağırlık %${weight}` : "Puana katılmaz"}
          </span>
          <span className="w-10 text-right font-semibold tabular-nums">{formatScore(score)}</span>
        </span>
      </div>
      <ScoreBar score={score} target={target} />
    </div>
  );
}

export function Progress({
  label,
  submitted,
  total,
}: {
  label: string;
  submitted: number;
  total: number;
}) {
  const percent = total ? Math.round((submitted / total) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {submitted}/{total}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-muted">
        <div className="h-full rounded-full bg-teal-600" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/** Dönemlere göre genel puan çizgisi */
export function TrendChart({
  points,
  target,
}: {
  points: TrendPoint[];
  target: number;
}) {
  const data = points.filter((point) => point.overall !== null);
  if (data.length < 2) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        Gelişim grafiği için en az iki dönemin sonucu gerekir.
      </p>
    );
  }
  const width = 320;
  const height = 140;
  const pad = { top: 12, right: 12, bottom: 24, left: 28 };
  const values = data.map((point) => point.overall!);
  const min = Math.max(0, Math.floor((Math.min(...values, target) - 10) / 10) * 10);
  const max = 100;
  const x = (i: number) =>
    pad.left + (i * (width - pad.left - pad.right)) / (data.length - 1);
  const y = (v: number) =>
    pad.top + ((max - v) * (height - pad.top - pad.bottom)) / (max - min);
  const line = data.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.overall!)}`).join(" ");
  const area = `${line} L${x(data.length - 1)},${y(min)} L${x(0)},${y(min)} Z`;
  const ticks = [min, (min + max) / 2, max].map(Math.round);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="mx-auto h-auto max-h-56 w-full" role="img" aria-label="Dönemlere göre genel puan">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth="1" />
          <text x={pad.left - 6} y={y(v) + 3} textAnchor="end" className="fill-muted-foreground text-[9px]">
            {v}
          </text>
        </g>
      ))}
      <line
        x1={pad.left}
        x2={width - pad.right}
        y1={y(target)}
        y2={y(target)}
        strokeDasharray="4 3"
        strokeWidth="1.5"
        className="stroke-red-500"
      />
      <path d={area} className="fill-teal-600/10" />
      <path d={line} fill="none" strokeWidth="2.5" strokeLinejoin="round" className="stroke-teal-600" />
      {data.map((p, i) => (
        <g key={p.periodId}>
          <circle cx={x(i)} cy={y(p.overall!)} r="3.5" className="fill-background stroke-teal-600" strokeWidth="2">
            <title>
              {p.name}: {formatScore(p.overall)}
            </title>
          </circle>
          <text x={x(i)} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-[9px]">
            {p.name.split(" ")[0].slice(0, 3)}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** 0-100 puanı gösteren küçük çubuk (yönetici / departmanlar arası / öz karşılaştırması) */
export function PointBar({
  value,
  tone,
}: {
  value: number | null;
  tone: "manager" | "peer" | "self" | "system";
}) {
  const color = {
    system: "bg-amber-500",
    manager: "bg-teal-600",
    peer: "bg-sky-500",
    self: "bg-slate-400",
  }[tone];
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 rounded-full bg-muted">
        {value !== null && (
          <div className={cn("h-full rounded-full", color)} style={{ width: `${Math.min(100, value)}%` }} />
        )}
      </div>
      <span className="w-9 text-right text-xs tabular-nums">{formatScore(value, 0)}</span>
    </div>
  );
}

/** Bant açıklaması: Mükemmel 90+, İyi 75-89 … */
export function BANDS_LEGEND() {
  return (
    <ul className="space-y-1.5">
      {BANDS.map((band, i) => (
        <li key={band.label} className="flex items-center gap-2 text-xs">
          <span className={cn("w-24 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-semibold", band.chip)}>
            {band.label}
          </span>
          <span className="w-14 shrink-0 tabular-nums text-muted-foreground">
            {i === 0 ? `${band.min}–100` : `${band.min}–${BANDS[i - 1].min - 1}`}
          </span>
          <span className="text-muted-foreground">{band.meaning}</span>
        </li>
      ))}
    </ul>
  );
}

/** Excel indirme düğmesi: hazırlanırken bekler, hata olursa bildirir */
export function DownloadButton({
  label = "Excel indir",
  run,
  onError,
  size = "sm",
}: {
  label?: string;
  run: () => Promise<void>;
  onError?: (message: string) => void;
  size?: "sm" | "default";
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size={size}
      variant="outline"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await run();
        } catch {
          onError?.("Dosya hazırlanamadı. Tekrar deneyin.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <Download /> {busy ? "Hazırlanıyor…" : label}
    </Button>
  );
}

/**
 * İş hedefleri ayrıntısı: günlük rapor (herkes), müşteri ziyareti ve teklif
 * (yalnızca o sayfaların izni olanlar). Kaynak: performance-work.service.ts
 */
export function WorkBreakdown({ work, live = false }: { work: WorkScore; live?: boolean }) {
  const rows = [
    { key: "reports", label: "Günlük rapor", unit: "gün", metric: work.reports, hint: "Gönderilen rapor / iş günü" },
    { key: "visits", label: "Müşteri ziyareti", unit: "ziyaret", metric: work.visits, hint: "Aylık hedefe göre" },
    { key: "offers", label: "Teklif", unit: "teklif", metric: work.offers, hint: "Aylık hedefe göre" },
  ].filter((row) => row.metric !== null);
  if (!rows.length) return null;
  return (
    <div className="space-y-3">
      {rows.map((row) => (
        <div key={row.key}>
          <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0">
              {row.label}
              <span className="ml-1.5 text-xs text-muted-foreground">{row.hint}</span>
            </span>
            <span className="flex shrink-0 items-center gap-3">
              <span className="text-xs tabular-nums text-muted-foreground">
                {row.metric!.actual}/{row.metric!.expected.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} {row.unit}
              </span>
              <span className="w-10 text-right font-semibold tabular-nums">{formatScore(row.metric!.score, 0)}</span>
            </span>
          </div>
          <ScoreBar score={row.metric!.score} />
        </div>
      ))}
      <p className="text-[11px] text-muted-foreground">
        {live ? "Bugüne kadarki iş günleri sayılır. " : ""}İzin ve tatil günleri beklenenden düşülür; ziyaret ve teklif yalnızca o
        sayfalara erişimi olanlarda ölçülür.
      </p>
    </div>
  );
}
