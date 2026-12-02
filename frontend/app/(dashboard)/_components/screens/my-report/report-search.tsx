"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Flag, LoaderCircle, Paperclip, Search, X } from "lucide-react";

import { formatDayLong, relativeDayLabel } from "@/lib/daily-entries";
import {
  foldTurkish,
  searchMyReports,
  type MyReportSearchResult,
} from "@/lib/work-reports";
import { cn } from "@/lib/utils";

/** Aramanın başlaması için gereken en az harf */
export const MIN_SEARCH_LENGTH = 2;
/** Yazmayı bitirmesini beklemek için gecikme */
const SEARCH_DELAY_MS = 300;

type SearchState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; result: MyReportSearchResult }
  | { kind: "error" };

/** Biten aramanın sonucu ve hangi yazı için yapıldığı */
type Finished =
  | { text: string; result: MyReportSearchResult }
  | { text: string; error: true };

/** Kutudaki yazıya göre aramayı yapar (yazma bitince, eski istekleri iptal ederek). */
function useReportSearch(query: string): SearchState {
  const [finished, setFinished] = useState<Finished | null>(null);
  const text = query.trim();
  const isActive = text.length >= MIN_SEARCH_LENGTH;

  useEffect(() => {
    if (!isActive) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const result = await searchMyReports(text, controller.signal);
        if (!controller.signal.aborted) setFinished({ text, result });
      } catch {
        if (!controller.signal.aborted) setFinished({ text, error: true });
      }
    }, SEARCH_DELAY_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [text, isActive]);

  if (!isActive) return { kind: "idle" };
  // Sonuç başka (eski) bir yazıya aitse yenisi bekleniyor.
  if (!finished || finished.text !== text) return { kind: "loading" };
  return "error" in finished
    ? { kind: "error" }
    : { kind: "done", result: finished.result };
}

/** Metinde aranan kelimeyi (büyük-küçük harf ve Türkçe I farkı gözetmeden) vurgular. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const needle = foldTurkish(query.trim());
  if (!needle) return <>{text}</>;

  const haystack = foldTurkish(text);
  const parts: ReactNode[] = [];
  let from = 0;
  let index = haystack.indexOf(needle);

  while (index >= 0) {
    if (index > from) parts.push(text.slice(from, index));
    parts.push(
      <mark
        key={index}
        className="rounded-sm bg-amber-300/60 px-0.5 text-foreground dark:bg-amber-400/30"
      >
        {text.slice(index, index + needle.length)}
      </mark>,
    );
    from = index + needle.length;
    index = haystack.indexOf(needle, from);
  }
  if (from < text.length) parts.push(text.slice(from));

  return <>{parts.map((part, i) => <Fragment key={i}>{part}</Fragment>)}</>;
}

/** "Raporlarımda ara" kutusu */
export function ReportSearchBox({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex h-11 items-center gap-2 rounded-xl border border-input bg-background px-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40 sm:h-10">
      <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="sr-only">Raporlarımda ara</span>
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onChange("");
        }}
        placeholder="Raporlarımda ara (ör. firma adı)"
        maxLength={100}
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Aramayı temizle"
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </label>
  );
}

/** Arama sonuçları: tıklanınca rapor sağdaki panelde açılır. */
export function ReportSearchResults({
  query,
  today,
  onSelect,
}: {
  query: string;
  today: string;
  onSelect: (date: string, id: number) => void;
}) {
  const state = useReportSearch(query);
  const text = query.trim();

  if (text.length < MIN_SEARCH_LENGTH) {
    return (
      <p className="text-sm text-muted-foreground">
        Aramak için en az {MIN_SEARCH_LENGTH} harf yaz.
      </p>
    );
  }

  if (state.kind === "loading" || state.kind === "idle") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" aria-hidden />
        Aranıyor…
      </p>
    );
  }

  if (state.kind === "error") {
    return (
      <p role="alert" className="text-sm text-warning">
        Arama yapılamadı. Biraz sonra tekrar dene.
      </p>
    );
  }

  const { reports, hasMore } = state.result;

  if (reports.length === 0) {
    return (
      <p className="text-sm leading-relaxed text-muted-foreground">
        “{text}” geçen bir raporun bulunamadı.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {hasMore
          ? `En yeni ${reports.length} rapor gösteriliyor; aramayı daraltabilirsin.`
          : `${reports.length} raporda geçiyor`}
      </p>

      <ul className="-mx-2 flex flex-col gap-1">
        {reports.map((report) => {
          const isDraft = report.status === "DRAFT";

          return (
            <li key={report.id}>
              <button
                type="button"
                onClick={() => onSelect(report.reportDate, report.id)}
                className="flex w-full flex-col gap-1 rounded-xl px-3 py-3 text-left transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-medium capitalize">
                    {relativeDayLabel(report.reportDate, today) ??
                      formatDayLong(report.reportDate)}
                  </span>
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 text-xs",
                      isDraft ? "text-warning" : "text-emerald-400",
                    )}
                  >
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        isDraft ? "bg-warning" : "bg-emerald-400",
                      )}
                      aria-hidden
                    />
                    {isDraft ? "Taslak" : "Gönderildi"}
                  </span>
                </span>

                <span className="line-clamp-1 text-[13px] font-medium">
                  {report.isImportant && (
                    <Flag
                      className="mr-1 inline size-3.5 fill-current align-[-2px] text-violet-500"
                      aria-label="Önemli"
                    />
                  )}
                  <Highlight text={report.title || "Başlıksız"} query={text} />
                </span>

                {report.snippet && (
                  <span className="line-clamp-3 text-[13px] leading-relaxed text-muted-foreground">
                    <Highlight text={report.snippet} query={text} />
                  </span>
                )}

                {report.matchedAttachments.length > 0 && (
                  <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {report.matchedAttachments.map((name) => (
                      <span
                        key={name}
                        className="inline-flex min-w-0 items-center gap-1"
                      >
                        <Paperclip className="size-3.5 shrink-0" aria-hidden />
                        <span className="truncate">
                          <Highlight text={name} query={text} />
                        </span>
                      </span>
                    ))}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
