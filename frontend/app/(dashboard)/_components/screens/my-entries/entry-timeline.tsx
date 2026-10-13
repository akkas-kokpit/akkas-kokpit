"use client";

import { useState, type KeyboardEvent } from "react";
import { Check, CircleAlert, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  deleteEntry,
  formatTime,
  updateEntry,
  type DailyEntry,
} from "@/lib/daily-entries";
import { cn } from "@/lib/utils";

interface EntryTimelineProps {
  entries: DailyEntry[];
  isLocked: boolean;
  canMarkDone: boolean;
  highlightId: number | null;
  emptyText: string;
  onChanged: () => void | Promise<void>;
}

export function EntryTimeline({
  entries,
  isLocked,
  canMarkDone,
  highlightId,
  emptyText,
  onChanged,
}: EntryTimelineProps) {
  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm leading-relaxed text-muted-foreground">
        {emptyText}
      </div>
    );
  }

  return (
    <ol
      aria-label="Günün kayıtları"
      className="relative flex flex-col gap-3 before:absolute before:top-5 before:bottom-5 before:left-[11px] before:w-px before:bg-border"
    >
      {entries.map((entry) => (
        <EntryItem
          key={entry.id}
          entry={entry}
          isLocked={isLocked}
          canMarkDone={canMarkDone}
          isNew={entry.id === highlightId}
          onChanged={onChanged}
        />
      ))}
    </ol>
  );
}

type Mode = "view" | "edit" | "confirm-delete";

interface EntryItemProps {
  entry: DailyEntry;
  isLocked: boolean;
  canMarkDone: boolean;
  isNew: boolean;
  onChanged: () => void | Promise<void>;
}

function EntryItem({
  entry,
  isLocked,
  canMarkDone,
  isNew,
  onChanged,
}: EntryItemProps) {
  const [mode, setMode] = useState<Mode>("view");
  const [draft, setDraft] = useState(entry.description);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDone = entry.type === "DONE";
  const draftTrimmed = draft.trim();

  async function run(action: () => Promise<unknown>) {
    setIsBusy(true);
    setError(null);

    try {
      await action();
      setMode("view");
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "İşlem tamamlanamadı.");
    } finally {
      setIsBusy(false);
    }
  }

  function startEdit() {
    setDraft(entry.description);
    setError(null);
    setMode("edit");
  }

  function saveEdit() {
    if (!draftTrimmed || draftTrimmed === entry.description) {
      setMode("view");
      return;
    }
    void run(() => updateEntry(entry.id, { description: draftTrimmed }));
  }

  function handleEditKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      setMode("view");
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      saveEdit();
    }
  }

  return (
    <li
      className={cn(
        "relative pl-10",
        isNew &&
          "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-500",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute top-[22px] left-[5px] size-[13px] rounded-full border-2",
          isDone
            ? "border-foreground bg-foreground"
            : "border-muted-foreground bg-background",
        )}
      />

      <article
        className={cn(
          "flex flex-col gap-3 rounded-xl border bg-card px-5 py-4",
          isNew ? "border-ring" : "border-border",
        )}
      >
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span
              className={cn(
                "font-medium",
                isDone ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {isDone ? "Yapıldı" : "Planlandı"}
            </span>
            <span className="text-subtle tabular-nums">
              {formatTime(entry.createdAt)}
            </span>
            <span className="font-mono text-xs text-subtle">
              {entry.vehicle.plate}
            </span>
          </div>

          {!isLocked && mode === "view" && (
            <div className="flex items-center gap-1">
              {canMarkDone && !isDone && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() =>
                    void run(() => updateEntry(entry.id, { type: "DONE" }))
                  }
                  className="h-8 gap-1.5"
                >
                  <Check className="size-3.5" aria-hidden />
                  Yapıldı olarak işaretle
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                aria-label="Kaydı düzenle"
                onClick={startEdit}
                className="h-8 w-8 p-0 text-muted-foreground"
              >
                <Pencil className="size-4" aria-hidden />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Kaydı sil"
                onClick={() => setMode("confirm-delete")}
                className="h-8 w-8 p-0 text-muted-foreground"
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </div>
          )}
        </header>

        {mode === "edit" ? (
          <div className="flex flex-col gap-3">
            <label htmlFor={`edit-${entry.id}`} className="sr-only">
              Açıklamayı düzenle
            </label>
            <textarea
              id={`edit-${entry.id}`}
              autoFocus
              rows={3}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleEditKeyDown}
              className="w-full resize-y rounded-lg border border-input bg-background px-3.5 py-2.5 text-[15px] leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMode("view")}
                disabled={isBusy}
                className="h-9"
              >
                Vazgeç
              </Button>
              <Button
                size="sm"
                onClick={saveEdit}
                disabled={isBusy || !draftTrimmed}
                className="h-9 font-semibold"
              >
                {isBusy ? "Kaydediliyor..." : "Değişikliği kaydet"}
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-[15px] leading-relaxed whitespace-pre-line text-foreground/90">
            {entry.description}
          </p>
        )}

        {mode === "confirm-delete" && (
          <div
            role="alertdialog"
            aria-label="Silme onayı"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-2.5"
          >
            <span className="text-sm text-warning">Bu kayıt silinsin mi?</span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMode("view")}
                disabled={isBusy}
                className="h-8"
              >
                Vazgeç
              </Button>
              <Button
                size="sm"
                onClick={() => void run(() => deleteEntry(entry.id))}
                disabled={isBusy}
                className="h-8 font-semibold"
              >
                {isBusy ? "Siliniyor..." : "Sil"}
              </Button>
            </div>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 text-[13px] text-warning"
          >
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {error}
          </p>
        )}
      </article>
    </li>
  );
}
