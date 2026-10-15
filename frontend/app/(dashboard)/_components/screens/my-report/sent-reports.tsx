"use client";

import { CheckCheck, ChevronDown } from "lucide-react";

import { formatTime } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import { personName, type DailyReport } from "@/lib/work-reports";

import { ReportAttachments } from "./report-attachments";
import { ReportContent } from "./report-editor";

/** Gönderilmiş raporlar: maildeki "Gönderilenler" gibi, tıklayınca açılır. */
export function SentReports({
  reports,
  title,
}: {
  reports: DailyReport[];
  title: string;
}) {
  if (reports.length === 0) return null;

  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">
        {title}{" "}
        <span className="font-normal text-subtle">({reports.length})</span>
      </h2>

      <ul className="flex flex-col gap-2">
        {reports.map((report) => {
          const isRead = report.readBy.length > 0;

          return (
            <li key={report.id}>
              <details className="group rounded-2xl border border-border bg-card">
                <summary className="flex cursor-pointer list-none items-start gap-3 rounded-2xl px-4 py-3 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:px-5 [&::-webkit-details-marker]:hidden">
                  <span
                    className="mt-2 size-2 shrink-0 rounded-full bg-emerald-500"
                    aria-hidden
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate font-medium">
                        {report.title || "Başlıksız"}
                      </span>
                      <span className="shrink-0 text-xs text-subtle tabular-nums">
                        {formatTime(report.submittedAt ?? report.updatedAt)}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      <span>
                        Kime:{" "}
                        {report.recipients.length > 0
                          ? report.recipients.map(personName).join(", ")
                          : "Yalnızca Erkan Bey"}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1",
                          isRead && "text-sky-600",
                        )}
                      >
                        <CheckCheck className="size-3.5" aria-hidden />
                        {isRead
                          ? `Okundu (${report.readBy.length})`
                          : "Okunmadı"}
                      </span>
                    </span>
                  </span>
                  <ChevronDown
                    className="mt-1 size-4 shrink-0 text-subtle transition-transform group-open:rotate-180"
                    aria-hidden
                  />
                </summary>

                <div className="flex flex-col gap-3 border-t border-border px-4 py-4 sm:px-5">
                  <ReportContent html={report.body} />
                  <ReportAttachments attachments={report.attachments} />
                  {isRead && (
                    <p className="text-xs text-subtle">
                      Okuyanlar:{" "}
                      {report.readBy
                        .map(
                          (reader) =>
                            `${reader.fullName} (${formatTime(reader.readAt)})`,
                        )
                        .join(", ")}
                    </p>
                  )}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}