"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { CircleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  createEntry,
  type DailyEntry,
  type EntryType,
} from "@/lib/daily-entries";
import { cn } from "@/lib/utils";

const MAX_LENGTH = 2000;

const TYPE_OPTIONS: { value: EntryType; label: string; placeholder: string }[] =
  [
    {
      value: "DONE",
      label: "Yaptım",
      placeholder:
        "Nereye gittin, neler yaptın? Örneğin: Dudullu'da müşteri ziyareti, ekipman kontrolü.",
    },
    {
      value: "PLANNED",
      label: "Yapacağım",
      placeholder:
        "Nereye gideceksin, neler yapacaksın? Örneğin: Öğleden sonra Ümraniye şantiyesi.",
    },
  ];

interface EntryComposerProps {
  date: string;
  today: string;
  onCreated: (entry: DailyEntry) => void | Promise<void>;
}

export function EntryComposer({ date, today, onCreated }: EntryComposerProps) {
  const isFuture = date > today;
  const [type, setType] = useState<EntryType>(isFuture ? "PLANNED" : "DONE");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const trimmed = text.trim();
  const isTooLong = text.length > MAX_LENGTH;
  const canSubmit = trimmed.length > 0 && !isTooLong && !isSubmitting;
  const option =
    TYPE_OPTIONS.find((item) => item.value === type) ?? TYPE_OPTIONS[0];

  async function submit() {
    if (!canSubmit) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const entry = await createEntry({
        entryDate: date,
        type,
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
      className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 transition-colors focus-within:border-ring sm:p-6"
    >
      {isFuture ? (
        <p className="text-sm text-muted-foreground">
          İleri tarihli günlere plan ekleyebilirsin.
        </p>
      ) : (
        <fieldset>
          <legend className="sr-only">Kayıt türü</legend>
          <div className="inline-flex rounded-xl border border-border bg-background p-1">
            {TYPE_OPTIONS.map((item) => (
              <label
                key={item.value}
                className={cn(
                  "cursor-pointer rounded-lg px-4 py-2 text-sm transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring",
                  type === item.value
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <input
                  type="radio"
                  name="entry-type"
                  value={item.value}
                  checked={type === item.value}
                  onChange={() => setType(item.value)}
                  className="sr-only"
                />
                {item.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <div>
        <label htmlFor="entry-text" className="sr-only">
          Açıklama
        </label>
        <textarea
          id="entry-text"
          ref={textareaRef}
          rows={3}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={option.placeholder}
          aria-invalid={isTooLong}
          className="w-full resize-y rounded-xl border border-input bg-background px-4 py-3 text-[15px] leading-relaxed outline-none placeholder:text-subtle focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        />
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="hidden text-xs text-subtle sm:inline">
          Ctrl + Enter ile de kaydedebilirsin
        </span>
        <div className="ml-auto flex items-center gap-3">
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
            disabled={!canSubmit}
            className="h-10 px-5 font-semibold"
          >
            {isSubmitting
              ? "Kaydediliyor..."
              : type === "DONE"
                ? "Kaydı ekle"
                : "Planı ekle"}
          </Button>
        </div>
      </div>
    </form>
  );
}
