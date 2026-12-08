"use client";

import { ArrowLeft, CheckCheck, ChevronRight, Flag } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatDayLong, formatTime } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import { personName, type TeamReport } from "@/lib/work-reports";

import { ReportAttachments } from "../my-report/report-attachments";
import { ReportContent } from "../my-report/report-editor";

interface ReportDetailProps {
  report: TeamReport;
  hasNextUnread: boolean;
  onBack: () => void;
  onNextUnread: () => void;
  /** Kendi geri düğmesini çizme (çağıran ekran üstte gösteriyorsa) */
  hideBack?: boolean;
}

export function ReportDetail({
  report,
  hasNextUnread,
  onBack,
  onNextUnread,
  hideBack = false,
}: ReportDetailProps) {
  const isRead = report.readBy.length > 0;

  return (
    <article className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 sm:p-7">
      {!hideBack && (
        <button
          type="button"
          onClick={onBack}
          className="-ml-2 inline-flex h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none xl:hidden"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Listeye dön
        </button>
      )}

      <header className="flex flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">
            {personName(report.author)}
          </span>
          <span aria-hidden>·</span>
          <span className="capitalize">{formatDayLong(report.reportDate)}</span>
          <span aria-hidden>·</span>
          <span className="inline-flex items-center gap-1.5 text-emerald-400">
            <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden />
            {formatTime(report.submittedAt ?? report.updatedAt)}
          </span>
        </p>
        {report.vehicle && (
          <p className="text-xs text-subtle">
            {report.vehicle.brandModel} ·{" "}
            <span className="font-mono">{report.vehicle.plate}</span>
          </p>
        )}
        {report.recipients.length > 0 && (
          <p className="text-xs text-subtle">
            Kime: {report.recipients.map(personName).join(", ")}
          </p>
        )}
        {report.isImportant && (
          <p className="mt-2 inline-flex w-fit items-center gap-1.5 rounded-md bg-violet-500/10 px-2 py-0.5 text-xs font-semibold text-violet-600 dark:text-violet-400">
            <Flag className="size-3.5 fill-current" aria-hidden />
            Önemli
          </p>
        )}
        <h2 className="mt-2 text-xl font-semibold tracking-tight break-words sm:text-2xl">
          {report.title}
        </h2>
      </header>

      <ReportContent key={report.id} html={report.body} />

      <ReportAttachments attachments={report.attachments} />

      <footer className="flex flex-col gap-4 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2 text-xs leading-relaxed text-subtle">
          <CheckCheck
            className={cn(
              "mt-px size-4 shrink-0",
              isRead ? "text-sky-400" : "text-muted-foreground",
            )}
            aria-hidden
          />
          <span>
            {isRead
              ? `Okuyanlar: ${report.readBy
                  .map(
                    (reader) =>
                      `${reader.fullName} (${formatTime(reader.readAt)})`,
                  )
                  .join(", ")}`
              : "Henüz kimse okumadı."}
          </span>
        </p>
        {hasNextUnread && (
          <Button
            onClick={onNextUnread}
            className="h-11 px-5 font-semibold sm:h-10"
          >
            Sonraki okunmamış
            <ChevronRight data-icon="inline-end" aria-hidden />
          </Button>
        )}
      </footer>
    </article>
  );
}
