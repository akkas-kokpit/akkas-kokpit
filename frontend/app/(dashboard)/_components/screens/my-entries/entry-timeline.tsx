"use client";

import { useState, type KeyboardEvent } from "react";
import { CircleAlert, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  deleteEntry,
  entryTransportText,
  formatTime,
  updateEntry,
  type DailyEntry,
} from "@/lib/daily-entries";
import {
  deleteEntryPhoto,
  ENTRY_PHOTO_MAX_COUNT,
  shrinkPhoto,
  uploadEntryPhoto,
} from "@/lib/entry-photos";
import { cn } from "@/lib/utils";

import {
  EntryPhotoAttachment,
  EntryPhotoStrip,
  PhotoPickerButtons,
} from "../../entry-photos";

/** İstanbul saatine göre bugünün tarihi (YYYY-AA-GG). */
function todayInIstanbul(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
  }).format(new Date());
}

/** Kayıt bugünden önceki bir güne aitse değiştirilemez. */
function isPastEntry(entry: DailyEntry): boolean {
  return entry.entryDate < todayInIstanbul();
}

interface EntryTimelineProps {
  entries: DailyEntry[];
  isLocked: boolean;
  highlightId: number | null;
  emptyText: string;
  onChanged: () => void | Promise<void>;
}

export function EntryTimeline({
  entries,
  isLocked,
  highlightId,
  emptyText,
  onChanged,
}: EntryTimelineProps) {
  if (entries.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border px-5 py-6 text-center text-sm leading-relaxed text-muted-foreground">
        {emptyText}
      </div>
    );
  }

  return (
    <ol
      aria-label="Günün kayıtları"
      className="relative flex flex-col gap-2 before:absolute before:top-4 before:bottom-4 before:left-[11px] before:w-px before:bg-border"
    >
      {entries.map((entry) => (
        <EntryItem
          key={entry.id}
          entry={entry}
          isLocked={isLocked}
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
  isNew: boolean;
  onChanged: () => void | Promise<void>;
}

function EntryItem({ entry, isLocked, isNew, onChanged }: EntryItemProps) {
  const [mode, setMode] = useState<Mode>("view");
  const [draft, setDraft] = useState(entry.description);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draftTrimmed = draft.trim();
  // Sunucu kilitlemese bile geçmiş günün kaydı asla değiştirilemez.
  const readOnly = isLocked || isPastEntry(entry);

  async function run(action: () => Promise<unknown>, nextMode: Mode = "view") {
    // Düzenleme gece yarısından önce açılıp sonra kaydedilirse diye son kontrol.
    if (isPastEntry(entry)) {
      setMode("view");
      setError("Geçmiş günlerin kayıtları değiştirilemez.");
      return;
    }

    setIsBusy(true);
    setError(null);

    try {
      await action();
      setMode(nextMode);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "İşlem tamamlanamadı.");
    } finally {
      setIsBusy(false);
    }
  }

  async function addPhotos(files: File[]) {
    const room = ENTRY_PHOTO_MAX_COUNT - entry.photos.length;
    let message =
      files.length > room
        ? `Bir kayda en fazla ${ENTRY_PHOTO_MAX_COUNT} fotoğraf eklenebilir.`
        : null;

    setIsBusy(true);
    setError(null);

    try {
      for (const file of files.slice(0, room)) {
        await uploadEntryPhoto(entry.id, await shrinkPhoto(file));
      }
    } catch (err) {
      message = err instanceof Error ? err.message : "Fotoğraf yüklenemedi.";
    }

    // Biri yüklenemese de yüklenenler görünsün
    await onChanged();
    setError(message);
    setIsBusy(false);
  }

  function startEdit() {
    if (readOnly) return;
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
        className="absolute top-[17px] md:top-3 left-[6px] size-[11px] rounded-full border-2 border-foreground bg-foreground"
      />

      <article
        className={cn(
          "flex flex-col gap-1 rounded-xl border bg-card px-4 py-2.5",
          isNew ? "border-ring" : "border-border",
        )}
      >
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px]">
            <span className="font-medium text-foreground tabular-nums">
              {formatTime(entry.createdAt)}
            </span>
            <span className="font-mono text-xs text-subtle">
              {entryTransportText(entry)}
            </span>
            {mode !== "edit" && <EntryPhotoAttachment photos={entry.photos} />}
          </div>

          {!readOnly && mode === "view" && (
            <div className="flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="sm"
                aria-label="Kaydı düzenle"
                onClick={startEdit}
                className="h-7 w-7 p-0 text-muted-foreground"
              >
                <Pencil className="size-3.5" aria-hidden />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Kaydı sil"
                onClick={() => setMode("confirm-delete")}
                className="h-7 w-7 p-0 text-muted-foreground"
              >
                <Trash2 className="size-3.5" aria-hidden />
              </Button>
            </div>
          )}
        </header>

        {mode === "edit" && !readOnly ? (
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
            {entry.transportMode === "COMPANY_VEHICLE" && (
              <div className="flex flex-wrap items-center gap-2">
                <PhotoPickerButtons
                  disabled={
                    isBusy || entry.photos.length >= ENTRY_PHOTO_MAX_COUNT
                  }
                  onPick={(files) => void addPhotos(files)}
                />
                <span className="text-xs text-subtle">
                  {entry.photos.length}/{ENTRY_PHOTO_MAX_COUNT} fotoğraf
                </span>
              </div>
            )}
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
          <p className="text-sm leading-relaxed whitespace-pre-line text-foreground/90">
            {entry.description}
          </p>
        )}

        {/* Küçük resimler yalnız düzenlerken: hangisinin kaldırılacağı görünsün */}
        {mode === "edit" && !readOnly && (
          <EntryPhotoStrip
            photos={entry.photos}
            disabled={isBusy}
            onRemove={(photo) =>
              void run(() => deleteEntryPhoto(entry.id, photo.id), "edit")
            }
          />
        )}

        {mode === "confirm-delete" && !readOnly && (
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