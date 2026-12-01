"use client";

import { useMemo, useState } from "react";

import { formatMoney, formatMoneyShort, monthShort, type PaymentCalendars } from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { RISK_META, riskOf, type DisplayRow, type Risk } from "./rows";

/**
 * Genel durum (taslak E): alacağın ne kadarı riskli. Üstte tek çubuk (yüksek risk,
 * takip, düzenli, bilgi yok), altında seçili gruptaki firmaların kartları.
 */

const RISKS: Risk[] = ["high", "mid", "low", "unknown"];
const STEP = 12;
const TOP: Record<Risk, string> = { high: "#ef4444", mid: "#fbbf24", low: "#10b981", unknown: "#cbd5e1" };

export function RiskView({
  rows,
  calendars,
  onOpen,
}: {
  rows: DisplayRow[];
  calendars: PaymentCalendars | null;
  onOpen: (row: DisplayRow) => void;
}) {
  /** Seçilen grup; seçilmediyse firması olan ilk grup (yüksek riskten başlayarak) */
  const [picked, setRisk] = useState<Risk | null>(null);
  const [shown, setShown] = useState(STEP);
  const months = calendars?.months ?? [];

  const groups = useMemo(() => {
    const map: Record<Risk, DisplayRow[]> = { high: [], mid: [], low: [], unknown: [] };
    for (const r of rows) {
      if (r.balance <= 0) continue;
      map[riskOf(r, calendars?.firms[r.firmRef])].push(r);
    }
    for (const k of RISKS) map[k].sort((a, b) => b.balance - a.balance);
    return map;
  }, [rows, calendars]);

  const risk: Risk = picked ?? RISKS.find((k) => groups[k].length > 0) ?? "high";
  const sum = (list: DisplayRow[]) => list.reduce((s, r) => s + r.balance, 0);
  const total = RISKS.reduce((s, k) => s + sum(groups[k]), 0);
  const cards = groups[risk].slice(0, shown);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <div className="flex h-4 overflow-hidden rounded-full bg-muted">
          {RISKS.map((k) =>
            total > 0 && groups[k].length > 0 ? (
              <button
                key={k}
                type="button"
                aria-label={RISK_META[k].title}
                onClick={() => {
                  setRisk(k);
                  setShown(STEP);
                }}
                className={cn(RISK_META[k].bar, "transition-opacity", risk !== k && "opacity-60 hover:opacity-90")}
                style={{ width: `${(sum(groups[k]) / total) * 100}%` }}
              />
            ) : null,
          )}
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {RISKS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setRisk(k);
                setShown(STEP);
              }}
              className={cn(
                "flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors",
                risk === k ? "border-primary bg-accent/50" : "border-border hover:bg-muted/50",
              )}
            >
              <span className="flex items-center gap-2 text-sm font-semibold">
                <span className={cn("size-2.5 rounded-full", RISK_META[k].bar)} aria-hidden />
                <span className={RISK_META[k].text}>{RISK_META[k].title}</span>
              </span>
              <span className="text-lg font-semibold tabular-nums">{formatMoneyShort(sum(groups[k]))}</span>
              <span className="text-xs text-muted-foreground">
                {groups[k].length.toLocaleString("tr-TR")} firma · {RISK_META[k].hint}
                {total > 0 && ` · %${Math.round((sum(groups[k]) / total) * 100)}`}
              </span>
            </button>
          ))}
        </div>
      </section>

      {groups[risk].length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Bu grupta firma yok.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {cards.map((r) => {
            const cal = calendars?.firms[r.firmRef];
            const last6 = months.slice(-6).map((m, j) => {
              const i = months.length - 6 + j;
              return { m, s: cal?.s[i] ?? "-" };
            });
            return (
              <button
                key={r.firmRef}
                type="button"
                onClick={() => onOpen(r)}
                className="flex flex-col gap-2 rounded-xl border border-t-4 border-border bg-card p-4 text-left transition-colors hover:bg-muted/30"
                style={{ borderTopColor: TOP[risk] }}
              >
                <span className="flex items-center justify-between gap-2 text-[11px]">
                  <span className={cn("font-semibold uppercase", RISK_META[risk].text)}>{RISK_META[risk].title}</span>
                  <span className="truncate text-muted-foreground">{r.unit ?? ""}</span>
                </span>
                <span className="line-clamp-2 text-sm font-medium leading-snug">{r.title}</span>
                <span className="font-mono text-xl font-semibold tabular-nums">{formatMoney(r.balance).replace(/,\d{2}$/, "")}</span>
                <span className="flex h-7 items-end gap-1" aria-label="Son 6 ay ödeme">
                  {last6.map(({ m, s }) => (
                    <span
                      key={m}
                      title={`${monthShort(m)}: ${s === "p" ? "ödedi" : s === "u" ? "ödemedi" : "bilgi yok"}`}
                      className={cn(
                        "flex-1 rounded-sm",
                        s === "p" ? "h-7 bg-emerald-400" : s === "u" ? "h-2 bg-red-400" : "h-2 bg-muted",
                      )}
                    />
                  ))}
                </span>
                <span className="mt-auto text-xs text-muted-foreground">
                  {r.decision.label}
                  {r.decision.reason && ` · ${r.decision.reason}`}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {groups[risk].length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + STEP * 2)}
          className="mx-auto mb-2 h-9 rounded-lg border border-border bg-card px-4 text-sm hover:bg-muted"
        >
          Daha fazla göster ({(groups[risk].length - shown).toLocaleString("tr-TR")} firma daha)
        </button>
      )}
    </div>
  );
}
