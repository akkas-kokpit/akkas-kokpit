"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Flag, Paperclip, Send, Users, X } from "lucide-react";

import { formatDayLong, formatTime } from "@/lib/daily-entries";
import {
  htmlToPlainText,
  personName,
  type DailyReport,
  type PersonItem,
} from "@/lib/work-reports";

import {
  ReportRecipientsLine,
  ReportReplies,
} from "@/app/(dashboard)/_components/report-replies";

import { ReportAttachments } from "./report-attachments";
import { ReportContent } from "./report-editor";

type SentReportsProps = {
  reports: DailyReport[];
  title: string;
};

/** Önizleme için: paragraf ve maddeler arasına ayraç koyar. */
function previewText(html: string): string {
  const spaced = html.replace(/<\/(p|li|h[1-6])>/gi, " · $&");
  return htmlToPlainText(spaced)
    .replace(/\s+/g, " ")
    .replace(/(\s·\s*)+$/, "")
    .trim();
}

function recipientSummary(recipients: PersonItem[]): string {
  if (recipients.length === 0) return "Yalnızca Erkan Bey";
  const names = recipients.slice(0, 2).map(personName).join(", ");
  const rest = recipients.length - 2;
  return rest > 0 ? `${names} +${rest}` : names;
}

export function SentReports({ reports, title }: SentReportsProps) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = reports.find((report) => report.id === selectedId) ?? null;

  if (reports.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Send className="size-4 text-muted-foreground" aria-hidden />
        {title}
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {reports.length}
        </span>
      </h2>

      <ul className="flex flex-col gap-2.5">
        {reports.map((report) => {
          const preview = previewText(report.body);

          return (
            <li key={report.id}>
              <button
                type="button"
                onClick={() => setSelectedId(report.id)}
                className="group flex w-full items-start gap-4 rounded-2xl border border-border bg-card px-4 py-3.5 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:px-5"
              >
                <span className="flex w-14 shrink-0 flex-col items-center rounded-xl bg-muted py-2 text-center">
                  <span className="text-sm font-semibold tabular-nums">
                    {report.submittedAt ? formatTime(report.submittedAt) : "–"}
                  </span>
                </span>

                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="truncate font-medium">
                    {report.isImportant && (
                      <Flag
                        className="mr-1.5 inline size-4 fill-current align-[-3px] text-violet-500"
                        aria-label="Önemli"
                      />
                    )}
                    {report.title || "Başlıksız"}
                  </span>
                  {preview && (
                    <span className="line-clamp-1 text-sm text-muted-foreground">
                      {preview}
                    </span>
                  )}
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Users className="size-3.5" aria-hidden />
                      {recipientSummary(report.recipients)}
                    </span>
                    {report.attachments.length > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Paperclip className="size-3.5" aria-hidden />
                        {report.attachments.length} ek
                      </span>
                    )}
                  </span>
                </span>

                <ChevronRight
                  className="mt-1 size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                  aria-hidden
                />
              </button>
            </li>
          );
        })}
      </ul>

      <ReportDrawer report={selected} onClose={() => setSelectedId(null)} />
    </section>
  );
}

/* ---------- Sağdan açılan ayrıntı paneli ---------- */

export function ReportDrawer({
  report,
  onClose,
}: {
  report: DailyReport | null;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!report) return;

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const previousOverflow = document.body.style.overflow;

    document.addEventListener("keydown", handleKey);
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [report, onClose]);

  if (!report || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sent-report-title"
    >
      <button
        type="button"
        aria-label="Kapat"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-black/30 motion-safe:animate-in motion-safe:fade-in"
      />

      <aside className="person-card-scale absolute inset-y-0 right-0 flex w-full max-w-xl flex-col bg-card shadow-2xl motion-safe:animate-in motion-safe:slide-in-from-right">
        <header className="flex items-start gap-3 border-b border-border px-5 py-4 sm:px-6">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              {report.status === "SUBMITTED" ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                  <span
                    className="size-2 rounded-full bg-emerald-500"
                    aria-hidden
                  />
                  Gönderildi
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-medium text-warning">
                  <span
                    className="size-2 rounded-full bg-warning"
                    aria-hidden
                  />
                  Taslak · gönderilmedi
                </span>
              )}
              <span aria-hidden>·</span>
              <span className="capitalize">
                {formatDayLong(report.reportDate)}
              </span>
              {report.submittedAt && (
                <>
                  <span aria-hidden>·</span>
                  <span className="tabular-nums">
                    {formatTime(report.submittedAt)}
                  </span>
                </>
              )}
            </p>
            <h2
              id="sent-report-title"
              className="text-lg font-semibold leading-snug sm:text-xl"
            >
              {report.title || "Başlıksız"}
            </h2>
            {/* E-postadaki gibi: raporun kimlere gönderildiği */}
            <ReportRecipientsLine
              recipients={report.recipients.map((person) => ({
                id: person.id,
                fullName: personName(person),
              }))}
            />
            {report.vehicle && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="rounded border border-border bg-background px-1.5 py-px font-mono text-[11px] text-foreground">
                  {report.vehicle.plate}
                </span>
                {report.vehicle.brandModel}
              </p>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:size-9"
          >
            <X className="size-5" aria-hidden />
          </button>
        </header>

        <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-5 py-5 sm:px-6">
          <section className="flex flex-col gap-2.5">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Rapor
            </h3>
            <div className="rounded-xl border border-border bg-background px-4 py-3.5">
              <ReportContent key={report.id} html={report.body} />
            </div>
          </section>

          {report.attachments.length > 0 && (
            <section className="flex flex-col gap-2.5">
              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Ekler ({report.attachments.length})
              </h3>
              <ReportAttachments attachments={report.attachments} />
            </section>
          )}

          {/* Gönderilmiş rapora gelen cevaplar; buradan karşılık da verilebilir */}
          {report.status === "SUBMITTED" && (
            <ReportReplies
              reportId={report.id}
              owner={null}
              recipients={report.recipients.map((person) => ({
                id: person.id,
                fullName: personName(person),
              }))}
            />
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}