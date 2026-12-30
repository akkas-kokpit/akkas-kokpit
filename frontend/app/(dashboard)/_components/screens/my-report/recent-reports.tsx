"use client";

import { useCallback, useEffect, useState } from "react";
import { Flag, MessageSquare, RotateCcw, Trash2 } from "lucide-react";

import { formatDayLong, relativeDayLabel } from "@/lib/daily-entries";
import {
  fetchMyTrash,
  fetchUnreadReplies,
  purgeMyDraft,
  restoreMyDraft,
  REPLIES_CHANGED_EVENT,
  type DailyReport,
  type MyReportSummary,
} from "@/lib/work-reports";
import { cn } from "@/lib/utils";

import { ReportSearchBox, ReportSearchResults } from "./report-search";

/** Yeni cevap kontrolü aralığı */
const REPLIES_POLL_MS = 60_000;

type Status = { label: string; text: string; dot: string };

function statusOf(report: MyReportSummary): Status {
  if (report.status === "DRAFT") {
    // Mail gibi: eski günün taslağı da silinene kadar taslak olarak kalır
    return { label: "Taslak", text: "text-warning", dot: "bg-warning" };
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

type Folder = "SENT" | "DRAFTS" | "TRASH";

interface RecentReportsProps {
  reports: MyReportSummary[];
  today: string;
  selected: string;
  onSelect: (date: string, id: number) => void;
  /** Değişince Silinenler yeniden yüklenir (taslak silindiğinde) */
  trashVersion: number;
  /** Silinen taslağı salt okunur açar */
  onOpenDeleted: (report: DailyReport) => void;
  /** Geri alınan taslak açılır */
  onRestored: (id: number) => Promise<void>;
  /** Yazma alanında açık olan taslak (listede seçili görünür) */
  selectedDraftId: number | null;
}

export function RecentReports({
  reports,
  today,
  selected,
  onSelect,
  trashVersion,
  onOpenDeleted,
  onRestored,
  selectedDraftId,
}: RecentReportsProps) {
  const unreadReplies = useUnreadReplies();
  /** "Raporlarımda ara" kutusu; doluyken liste yerine sonuçlar görünür */
  const [query, setQuery] = useState("");
  const isSearching = query.trim().length > 0;
  /** Mail klasörleri gibi: Gönderilenler / Taslaklar / Silinenler */
  const [folder, setFolder] = useState<Folder>("SENT");
  const drafts = reports.filter((report) => report.status === "DRAFT");
  // Mail gibi: taslaklar yalnız Taslaklar'da, gönderilenler kendi klasöründe
  const shown =
    folder === "DRAFTS"
      ? drafts
      : reports.filter((report) => report.status !== "DRAFT");

  return (
    <section
      aria-labelledby="recent-reports-title"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 lg:relative lg:min-h-0 lg:flex-1 lg:gap-2 lg:overflow-y-auto lg:rounded-xl lg:p-3 lg:[&>*]:shrink-0"
    >
      <h2 id="recent-reports-title" className="text-base font-semibold">
        {isSearching ? "Arama sonuçları" : "Son raporların"}
      </h2>

      <ReportSearchBox value={query} onChange={setQuery} />

      {!isSearching && (
        <FolderTabs
          value={folder}
          onChange={setFolder}
          options={[
            { value: "SENT", label: "Gönderilenler" },
            {
              value: "DRAFTS",
              label: "Taslaklar",
              count: drafts.length,
            },
            { value: "TRASH", label: "Silinenler" },
          ]}
        />
      )}

      {isSearching ? (
        <ReportSearchResults query={query} today={today} onSelect={onSelect} />
      ) : folder === "TRASH" ? (
        <TrashList
          today={today}
          version={trashVersion}
          onOpen={onOpenDeleted}
          onRestored={onRestored}
        />
      ) : shown.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {folder === "DRAFTS"
            ? "Taslağın yok."
            : "Henüz gönderdiğin rapor yok."}
        </p>
      ) : (
        <ul className="-mx-2 flex flex-col gap-1">
          {shown.map((report) => {
            const status = statusOf(report);
            // Bir günde birden fazla taslak olabilir: taslak kendi id'siyle seçilir
            const isSelected =
              report.status === "DRAFT"
                ? report.id === selectedDraftId
                : report.reportDate === selected;
            const newReplies = unreadReplies.get(report.id) ?? 0;

            return (
              <li key={report.id}>
                <button
                  type="button"
                  onClick={() => onSelect(report.reportDate, report.id)}
                  aria-current={isSelected ? "date" : undefined}
                  className={cn(
                    "flex w-full flex-col gap-1 rounded-xl px-3 py-3 text-left transition-colors lg:gap-0.5 lg:rounded-lg lg:py-1.5 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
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

/**
 * Silinenler: silinen taslaklar. Açılınca salt okunur görünür; "Geri al"
 * taslağı gününe geri koyar, "Kalıcı sil" ekleriyle birlikte siler.
 */
function TrashList({
  today,
  version,
  onOpen,
  onRestored,
}: {
  today: string;
  version: number;
  onOpen: (report: DailyReport) => void;
  onRestored: (id: number) => Promise<void>;
}) {
  const [items, setItems] = useState<DailyReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  /** "Kalıcı sil"e basılan taslak: sayfa içinde onay istenir */
  const [confirmId, setConfirmId] = useState<number | null>(null);

  const reload = useCallback(async () => {
    try {
      setItems(await fetchMyTrash());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Silinenler yüklenemedi.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchMyTrash()
      .then((result) => {
        if (!cancelled) {
          setItems(result);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Silinenler yüklenemedi.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [version]);

  async function restore(item: DailyReport) {
    setBusyId(item.id);
    setError(null);
    try {
      const restored = await restoreMyDraft(item.id);
      await reload();
      await onRestored(restored.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Taslak geri alınamadı.");
    } finally {
      setBusyId(null);
    }
  }

  async function purge(item: DailyReport) {
    setConfirmId(null);
    setBusyId(item.id);
    setError(null);
    try {
      await purgeMyDraft(item.id);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Taslak silinemedi.");
    } finally {
      setBusyId(null);
    }
  }

  if (items === null && !error) {
    return <p className="text-sm text-muted-foreground">Yükleniyor…</p>;
  }

  return (
    <div className="flex flex-col gap-2">
      {error && (
        <p role="alert" className="text-sm text-warning">
          {error}
        </p>
      )}
      {items && items.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Silinen taslak yok.
        </p>
      ) : (
        <ul className="-mx-2 flex flex-col gap-1">
          {items?.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-1.5 rounded-xl px-3 py-2.5 transition-colors hover:bg-secondary"
            >
              <button
                type="button"
                onClick={() => onOpen(item)}
                className="flex flex-col gap-0.5 rounded text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="text-sm font-medium capitalize">
                  {relativeDayLabel(item.reportDate, today) ??
                    formatDayLong(item.reportDate)}
                </span>
                <span className="line-clamp-1 text-[13px] text-muted-foreground">
                  {item.title || "Başlıksız"}
                </span>
              </button>
              {confirmId === item.id ? (
                <span className="flex flex-col gap-1.5">
                  <span className="text-xs text-muted-foreground">
                    Kalıcı silinsin mi? Yazılanlar ve ekler silinir, geri
                    alınamaz.
                  </span>
                  <span className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void purge(item)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-destructive px-2.5 text-xs font-medium text-white transition-colors hover:bg-destructive/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 sm:h-7"
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                      Evet, sil
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmId(null)}
                      className="inline-flex h-9 items-center rounded-lg border border-border bg-background px-2.5 text-xs font-medium transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-7"
                    >
                      Vazgeç
                    </button>
                  </span>
                </span>
              ) : (
                <span className="flex gap-2">
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void restore(item)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 sm:h-7"
                  >
                    <RotateCcw className="size-3.5" aria-hidden />
                    Geri al
                  </button>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => setConfirmId(item.id)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted-foreground transition-colors hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 sm:h-7"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                    Kalıcı sil
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Klasör sekmeleri: üçü de her genişlikte tek satıra sığar (yazı kadar
 * yer kaplar, yana kaymaz). Taslak sayısı küçük rozetle gösterilir.
 */
function FolderTabs({
  value,
  onChange,
  options,
}: {
  value: Folder;
  onChange: (value: Folder) => void;
  options: { value: Folder; label: string; count?: number }[];
}) {
  return (
    <div
      role="group"
      aria-label="Klasör"
      className="flex gap-0.5 rounded-lg bg-secondary/60 p-0.5"
    >
      {options.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={value === item.value}
          onClick={() => onChange(item.value)}
          className={cn(
            "flex h-9 min-w-0 flex-auto items-center justify-center gap-1 rounded-md px-1.5 text-xs whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:h-8",
            value === item.value
              ? "bg-background font-medium text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <span className="truncate">{item.label}</span>
          {(item.count ?? 0) > 0 && (
            <span className="shrink-0 rounded-full bg-warning/15 px-1.5 text-[11px] leading-4 font-medium text-warning tabular-nums">
              {item.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
