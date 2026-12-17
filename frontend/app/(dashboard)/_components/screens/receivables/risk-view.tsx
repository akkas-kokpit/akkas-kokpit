"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";

import { formatMoney, formatMoneyShort, monthShort, type PaymentCalendars } from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { ReplyTag } from "./reply-tag";
import { useReveal } from "./use-reveal";
import { normalize, payStatus, RISK_META, riskOf, type DisplayRow, type Risk } from "./rows";

/**
 * Genel durum: alacağın risk dağılımı. Üstte tek çubuk ve dört kutu (yüksek risk,
 * takip, düzenli, bilgi az); altında seçili grubun firmaları sıkı bir listede
 * (binlerce firmada kart yerine liste: borca göre, 50'lik sayfa).
 */

const RISKS: Risk[] = ["high", "mid", "low", "unknown"];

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
  const [picked, setPicked] = useState<Risk | null>(null);
  const [query, setQuery] = useState("");
  const months = calendars?.months ?? [];
  const last6 = months.slice(-6);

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
  const q = normalize(query);
  const list = q
    ? groups[risk].filter((r) => normalize([r.title, r.customerName, r.code].filter(Boolean).join(" ")).includes(q))
    : groups[risk];
  const { count, more, sentinel } = useReveal(list.length, `${risk}|${query}`);
  const pageRows = list.slice(0, count);

  function choose(k: Risk) {
    setPicked(k);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
        <div className="flex h-3 overflow-hidden rounded-full bg-muted">
          {RISKS.map((k) =>
            total > 0 && groups[k].length > 0 ? (
              <button
                key={k}
                type="button"
                aria-label={RISK_META[k].title}
                onClick={() => choose(k)}
                className={cn(RISK_META[k].bar, "transition-opacity", risk !== k && "opacity-50 hover:opacity-80")}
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
              onClick={() => choose(k)}
              className={cn(
                "flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors",
                risk === k ? "border-primary bg-accent/50" : "border-border hover:bg-muted/50",
              )}
            >
              <span className="flex min-w-0 flex-col">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <span className={cn("size-2.5 shrink-0 rounded-full", RISK_META[k].bar)} aria-hidden />
                  <span className={RISK_META[k].text}>{RISK_META[k].title}</span>
                </span>
                <span className="truncate text-[11px] text-muted-foreground">{RISK_META[k].hint}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end">
                <span className="text-base font-semibold tabular-nums">{formatMoneyShort(sum(groups[k]))}</span>
                <span className="text-[11px] text-muted-foreground">
                  {groups[k].length.toLocaleString("tr-TR")} firma{total > 0 && ` · %${Math.round((sum(groups[k]) / total) * 100)}`}
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
          <h3 className={cn("text-sm font-semibold", RISK_META[risk].text)}>
            {RISK_META[risk].title} · {list.length.toLocaleString("tr-TR")} firma
          </h3>
          <span className="text-xs text-muted-foreground">en yüksek borçtan başlayarak</span>
          <label className="ml-auto flex h-8 w-full items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring sm:w-56">
            <Search className="size-4 text-muted-foreground" aria-hidden />
            <span className="sr-only">Firma ara</span>
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
              }}
              placeholder="Bu grupta ara"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[820px] table-fixed text-sm">
            <colgroup>
              <col className="w-[34%]" />
              <col className="w-[120px]" />
              <col className="w-[150px]" />
              <col className="w-[150px]" />
              <col />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-card text-[11px] text-muted-foreground">
              <tr className="border-b border-border [&>th]:px-3 [&>th]:py-2 [&>th]:text-left [&>th]:font-medium">
                <th>Firma</th>
                <th className="text-right!">Borç</th>
                <th>Son 6 ay</th>
                <th>Ödeme</th>
                <th>Ne yapılacak</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted-foreground">
                    Bu grupta firma yok.
                  </td>
                </tr>
              )}
              {pageRows.map((r) => {
                const cal = calendars?.firms[r.firmRef];
                const status = payStatus(cal, r);
                return (
                  <tr key={r.firmRef} onClick={() => onOpen(r)} className="cursor-pointer border-b border-border/60 hover:bg-muted/40">
                    <td className="px-3 py-1.5">
                      <div className="truncate font-medium" title={r.title}>
                        {r.title}
                      </div>
                      <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="truncate">{r.unit ?? "Grup şirketi belirtilmemiş"}</span>
                        <ReplyTag reply={r.firm.lastReply} className="min-w-0" />
                      </div>
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{formatMoney(r.balance).replace(/,\d{2}$/, "")}</td>
                    <td className="px-3 py-1.5">
                      <span className="flex gap-1">
                        {last6.map((m, j) => {
                          const s = cal?.s[months.length - 6 + j] ?? "-";
                          return (
                            <span
                              key={m}
                              title={`${monthShort(m)}: ${s === "p" ? "ödedi" : s === "k" ? "kısmen ödedi" : s === "u" ? "ödemedi" : s === "g" ? "listeden çıktı (ödeme bilgisi yok)" : s === "n" ? "borcu yoktu" : "bilgi yok"}`}
                              className={cn(
                                "size-4 rounded-sm",
                                s === "p" ? "bg-emerald-400" : s === "k" ? "bg-amber-400" : s === "u" ? "bg-red-400" : s === "g" ? "bg-sky-400" : "bg-muted",
                              )}
                            />
                          );
                        })}
                      </span>
                    </td>
                    <td
                      className={cn(
                        "px-3 py-1.5 text-xs font-medium",
                        status.tone === "bad" && "text-red-700",
                        status.tone === "warn" && "text-amber-700",
                        status.tone === "good" && "text-emerald-700",
                        status.tone === "none" && "text-muted-foreground",
                      )}
                    >
                      {status.label}
                    </td>
                    <td className="truncate px-3 py-1.5 text-xs text-muted-foreground" title={r.decision.reason ?? undefined}>
                      <span className="font-medium text-foreground">{r.decision.label}</span>
                      {r.decision.reason && ` · ${r.decision.reason}`}
                    </td>
                  </tr>
                );
              })}
              {more && (
              <tr ref={sentinel as React.RefObject<HTMLTableRowElement>}>
                <td colSpan={5} className="py-3 text-center text-xs text-muted-foreground">
                  Yükleniyor…
                </td>
              </tr>
            )}
          </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
