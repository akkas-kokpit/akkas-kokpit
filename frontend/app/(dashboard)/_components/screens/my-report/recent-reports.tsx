"use client";

import { formatDayLong, relativeDayLabel } from "@/lib/daily-entries";
import type { MyReportSummary } from "@/lib/work-reports";
import { cn } from "@/lib/utils";

type Status = { label: string; text: string; dot: string };

function statusOf(report: MyReportSummary, today: string): Status {
  if (report.status === "DRAFT") {
    return report.reportDate < today
      ? { label: "Gönderilmedi", text: "text-warning", dot: "bg-warning" }
      : { label: "Taslak", text: "text-warning", dot: "bg-warning" };
  }

  if (report.readCount > 0) {
    return {
      label: `Okundu (${report.readCount})`,
      text: "text-sky-400",
      dot: "bg-sky-400",
    };
  }

  return { label: "Gönderildi", text: "text-emerald-400", dot: "bg-emerald-400" };
}

interface RecentReportsProps {
  reports: MyReportSummary[];
  today: string;
  selected: string;
  onSelect: (date: string) => void;
}

export function RecentReports({
  reports,
  today,
  selected,
  onSelect,
}: RecentReportsProps) {
  return (
    <section
      aria-labelledby="recent-reports-title"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5"
    >
      <h2 id="recent-reports-title" className="text-base font-semibold">
        Son raporların
      </h2>

      {reports.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Henüz raporun yok.
        </p>
      ) : (
        <ul className="-mx-2 flex flex-col gap-1">
          {reports.map((report) => {
            const status = statusOf(report, today);
            const isSelected = report.reportDate === selected;

            return (
              <li key={report.id}>
                <button
                  type="button"
                  onClick={() => onSelect(report.reportDate)}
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
                  <span className="line-clamp-1 text-[13px] text-muted-foreground">
                    {report.title || "Başlıksız"}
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