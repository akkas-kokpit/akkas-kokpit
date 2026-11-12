"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { CircleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { createEntry, type DailyEntry } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";

const MAX_LENGTH = 2000;

interface EntryComposerProps {
  date: string;
  today: string;
  onCreated: (entry: DailyEntry) => void | Promise<void>;
}

export function EntryComposer({ date, onCreated }: EntryComposerProps) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const trimmed = text.trim();
  const isTooLong = text.length > MAX_LENGTH;
  const canSubmit = trimmed.length > 0 && !isTooLong && !isSubmitting;

  async function submit() {
    if (!canSubmit) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const entry = await createEntry({
        entryDate: date,
        description: trimmed,
      });
      setText("");
      await onCreated(entry);
      textareaRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kayıt eklenemedi.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-2.5 rounded-xl border border-border bg-card px-4 py-3.5 transition-colors focus-within:border-ring"
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor="entry-text" className="text-sm font-medium">
          Günün işi
        </label>
        <textarea
          id="entry-text"
          ref={textareaRef}
          rows={2}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Nereye gidiyorsun, ne iş yapıyorsun? Örneğin: Dudullu şantiyesi, ekipman kontrolü."
          aria-invalid={isTooLong}
          className="w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm leading-relaxed outline-none placeholder:text-subtle focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        />
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-muted px-3 py-2 text-xs leading-normal text-warning"
        >
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="hidden text-xs text-subtle sm:inline">
          Ctrl + Enter ile de kaydedebilirsin
        </span>
        <div className="ml-auto flex items-center gap-2.5">
          <span
            className={cn(
              "text-xs tabular-nums",
              isTooLong ? "text-warning" : "text-subtle",
            )}
          >
            {text.length}/{MAX_LENGTH}
          </span>
          <Button
            type="submit"
            size="sm"
            disabled={!canSubmit}
            className="h-8 px-4 text-sm font-semibold"
          >
            {isSubmitting ? "Kaydediliyor..." : "Kaydet"}
          </Button>
        </div>
      </div>
    </form>
  );
}