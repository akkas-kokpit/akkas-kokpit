"use client";

import { useEffect, useState } from "react";
import { Flag, MessageSquare } from "lucide-react";

import { formatDayLong, relativeDayLabel } from "@/lib/daily-entries";
import {
  fetchUnreadReplies,
  REPLIES_CHANGED_EVENT,
  type MyReportSummary,
} from "@/lib/work-reports";
import { cn } from "@/lib/utils";

import { ReportSearchBox, ReportSearchResults } from "./report-search";

/** Yeni cevap kontrolü aralığı */
const REPLIES_POLL_MS = 60_000;

type Status = { label: string; text: string; dot: string };

function statusOf(report: MyReportSummary, today: string): Status {
  if (report.status === "DRAFT") {
    return report.reportDate < today
      ? { label: "Gönderilmedi", text: "text-warning", dot: "bg-warning" }
      : { label: "Taslak", text: "text-warning", dot: "bg-warning" };
  }

  return {
    label: "Gönderildi",
    text: "text-emerald-400",
    dot: "bg-emerald-400",
  };
}

/**
 * Görülmemiş cevaplar: rapor id'si → cevap sayısı.
 * Cevap okunduğunda/yazıldığında ve dakikada bir yenilenir.
 */
function useUnreadReplies(): Map<number, number> {
  const [map, setMap] = useState<Map<number, number>>(() => new Map());

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const result = await fetchUnreadReplies();
        if (!cancelled) {
          setMap(
            new Map(result.reports.map((item) => [item.reportId, item.count])),
          );
        }
      } catch {
        // Sayı alınamazsa işaretler bir sonraki denemeye kadar eski halinde kalır.
      }
    }

    void load();
    const timer = window.setInterval(() => void load(), REPLIES_POLL_MS);
    window.addEventListener(REPLIES_CHANGED_EVENT, load);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener(REPLIES_CHANGED_EVENT, load);
    };
  }, []);

  return map;
}

interface RecentReportsProps {
  reports: MyReportSummary[];
  today: string;
  selected: string;
  onSelect: (date: string, id: number) => void;
}

export function RecentReports({
  reports,
  today,
  selected,
  onSelect,
}: RecentReportsProps) {
  const unreadReplies = useUnreadReplies();
  /** "Raporlarımda ara" kutusu; doluyken liste yerine sonuçlar görünür */
  const [query, setQuery] = useState("");
  const isSearching = query.trim().length > 0;

  return (
    <section
      aria-labelledby="recent-reports-title"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5"
    >
      <h2 id="recent-reports-title" className="text-base font-semibold">
        {isSearching ? "Arama sonuçları" : "Son raporların"}
      </h2>

      <ReportSearchBox value={query} onChange={setQuery} />

      {isSearching ? (
        <ReportSearchResults query={query} today={today} onSelect={onSelect} />
      ) : reports.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Henüz raporun yok.
        </p>
      ) : (
        <ul className="-mx-2 flex flex-col gap-1">
          {reports.map((report) => {
            const status = statusOf(report, today);
            const isSelected = report.reportDate === selected;
            const newReplies = unreadReplies.get(report.id) ?? 0;

            return (
              <li key={report.id}>
                <button
                  type="button"
                  onClick={() => onSelect(report.reportDate, report.id)}
                  aria-current={isSelected ? "date" : undefined}
                  className={cn(
                    "flex w-full flex-col gap-1 rounded-xl px-3 py-3 text-left transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    isSelected && "bg-secondary",
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-medium capitalize">
                      {relativeDayLabel(report.reportDate, today) ??
                        formatDayLong(report.reportDate)}
                    </span>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1.5 text-xs",
                        status.text,
                      )}
                    >
                      <span
                        className={cn("size-1.5 rounded-full", status.dot)}
                        aria-hidden
                      />
                      {status.label}
                    </span>
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className="line-clamp-1 min-w-0 text-[13px] text-muted-foreground">
                      {report.isImportant && (
                        <Flag
                          className="mr-1 inline size-3.5 fill-current align-[-2px] text-violet-500"
                          aria-label="Önemli"
                        />
                      )}
                      {report.title || "Başlıksız"}
                    </span>
                    {newReplies > 0 ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/15 px-1.5 py-px text-[11px] font-medium text-amber-800 tabular-nums dark:text-amber-200">
                        <MessageSquare className="size-3" aria-hidden />
                        {newReplies} yeni cevap
                      </span>
                    ) : (report.commentCount ?? 0) > 0 ? (
                      // Yazışma varsa (yeni cevap olmasa da) belli olsun
                      <span
                        title="Bu raporda yazışma var"
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-teal-500/40 bg-teal-500/10 px-1.5 py-px text-[11px] font-medium text-teal-700 tabular-nums dark:text-teal-300"
                      >
                        <MessageSquare className="size-3" aria-hidden />
                        {report.commentCount} mesaj
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}