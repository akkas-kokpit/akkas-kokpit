"use client";

import { useState, type FormEvent } from "react";
import { CircleAlert, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ActiveFilter } from "@/lib/checkup-filters";
import { parseCheckupQuery } from "@/lib/checkup-query";

/**
 * Yazıyla arama: cümle, soldaki filtrelere çevrilip uygulanır.
 * Anlaşılmayan kelimeler kullanıcıya gösterilir; yanlış anlaşılan filtre etiketten silinebilir.
 */
export function CheckupReportQuery({
  onApply,
}: {
  onApply: (filters: ActiveFilter[]) => void;
}) {
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  function search(sentence: string) {
    const trimmed = sentence.trim();
    if (!trimmed) return;
    const { filters, unknownWords } = parseCheckupQuery(trimmed);
    if (filters.length === 0) {
      setMessage(
        "Cümleden bir filtre çıkarılamadı. Formdaki sorulardan birini yazın (ör. il, ISO belgesi, ciro, kapasite raporu) ya da soldaki filtreleri kullanın.",
      );
      return;
    }
    onApply(filters);
    setMessage(
      unknownWords.length
        ? `Şu kelimeler anlaşılamadı, filtreye eklenmedi: ${unknownWords.join(", ")}`
        : null,
    );
  }

  /** Yazıyı ve bu aramayla gelen filtreleri temizler */
  function clear() {
    setText("");
    setMessage(null);
    onApply([]);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    search(text);
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <form onSubmit={handleSubmit} className="flex gap-2.5">
        <div className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-input bg-popover px-3.5 focus-within:ring-2 focus-within:ring-ring">
          <Sparkles className="size-4 shrink-0 text-primary" aria-hidden />
          <input
            type="text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-label="Arama kriterleri"
            placeholder="Arama kriterlerini yazın (ör. İstanbul, ihracat yapan, ISO 9001 belgesi olmayan)"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
          />
          {text && (
            <button
              type="button"
              onClick={clear}
              title="Aramayı temizle"
              aria-label="Aramayı temizle"
              className="-mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
        <Button type="submit" className="h-11 px-5" disabled={!text.trim()}>
          Listele
        </Button>
      </form>

      {message && (
        <p className="flex items-start gap-2 text-xs text-warning">
          <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
          {message}
        </p>
      )}
    </section>
  );
}
