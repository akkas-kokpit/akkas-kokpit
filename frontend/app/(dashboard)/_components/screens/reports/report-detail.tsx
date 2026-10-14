"use client";

import { ArrowLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatDayLong, formatTime } from "@/lib/daily-entries";
import type { TeamReport } from "@/lib/daily-reports";

import { ReportAttachments } from "../my-report/report-attachments";
import { ReportContent } from "../my-report/report-editor";

interface ReportDetailProps {
  report: TeamReport;
  hasNextUnread: boolean;
  onBack: () => void;
  onNextUnread: () => void;
}

export function ReportDetail({
  report,
  hasNextUnread,
  onBack,
  onNextUnread,
}: ReportDetailProps) {
  const authorName = `${report.author.firstName} ${report.author.lastName}`;

  return (
    <article className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 sm:p-7">
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 inline-flex h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none xl:hidden"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Listeye dön
      </button>

      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{authorName}</span>
          {" · "}
          <span className="capitalize">{formatDayLong(report.reportDate)}</span>
          {" · "}
          {formatTime(report.submittedAt ?? report.updatedAt)}
        </p>
        {report.vehicle && (
          <p className="text-xs text-subtle">
            {report.vehicle.brandModel} ·{" "}
            <span className="font-mono">{report.vehicle.plate}</span>
          </p>
        )}
        <h2 className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">
          {report.title}
        </h2>
      </header>

      <ReportContent key={report.id} html={report.body} />

      <ReportAttachments attachments={report.attachments} />

      <footer className="flex flex-col gap-4 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-relaxed text-subtle">
          {report.readBy.length > 0
            ? `Okuyanlar: ${report.readBy
                .map((reader) => `${reader.fullName} (${formatTime(reader.readAt)})`)
                .join(", ")}`
            : "Henüz kimse okumadı."}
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