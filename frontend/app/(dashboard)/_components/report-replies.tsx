"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Lock, MessageSquare, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  addReportComment,
  fetchReportComments,
  type ReportComment,
} from "@/lib/work-reports";

const MAX_LENGTH = 2000;
/** Sayaç bu karakterden sonra görünür */
const COUNTER_FROM = 1800;

type Person = { id: number; fullName: string };

type RepliesProps = {
  reportId: number;
  /**
   * Raporu yazan kişi (başkasının raporunu okurken).
   * Kendi raporunda null ver: o zaman her alıcıyla ayrı yazışma gösterilir.
   */
  owner: Person | null;
  /** Kendi raporunda: raporu gönderdiğin kişiler */
  recipients?: Person[];
  /** true ise yüklenince cevap kutusuna kaydırılır ve imleç oraya konur */
  autoFocus?: boolean;
};

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("tr-TR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Cevabın karşı tarafı: benim yazdığımda alıcı, bana yazıldığında yazan */
function otherSide(comment: ReportComment): Person | null {
  return comment.isMine ? comment.toUser : comment.author;
}

/**
 * Raporun altındaki yazışma. Cevaplar kişiye özeldir:
 * yalnızca yazan ve yazıldığı kişi görür (Admin dahil başka kimse görmez).
 * - Başkasının raporunda: rapor sahibiyle aranızdaki yazışma.
 * - Kendi raporunda: her kişiyle ayrı yazışma, üstteki kişilerden seçilir.
 */
export function ReportReplies(props: RepliesProps) {
  // Başka bir rapora geçilince yazışma sıfırdan yüklenir (yazılan metin de temizlenir)
  return <RepliesThread key={props.reportId} {...props} />;
}

function RepliesThread({
  reportId,
  owner,
  recipients = [],
  autoFocus = false,
}: RepliesProps) {
  const [comments, setComments] = useState<ReportComment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Kendi raporunda seçili kişi; null ise en son yazışılan kişi seçilir */
  const [pickedId, setPickedId] = useState<number | null>(null);

  const [text, setText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const listEndRef = useRef<HTMLLIElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let cancelled = false;

    fetchReportComments(reportId)
      .then((result) => {
        if (!cancelled) setComments(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setComments([]);
          setLoadError(errorText(error, "Cevaplar yüklenemedi."));
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reportId]);

  /**
   * Kendi raporunda yazışılabilecek kişiler: önce yazışma olanlar (en yenisi üstte),
   * sonra henüz yazışma olmayan alıcılar.
   */
  const people = useMemo(() => {
    if (owner) return [];

    const list: (Person & { count: number })[] = [];
    const byId = new Map<number, Person & { count: number }>();

    for (const comment of [...comments].reverse()) {
      const person = otherSide(comment);
      if (!person) continue;
      const existing = byId.get(person.id);
      if (existing) {
        existing.count += 1;
      } else {
        const entry = { ...person, count: 1 };
        byId.set(person.id, entry);
        list.push(entry);
      }
    }

    for (const person of recipients) {
      if (!byId.has(person.id)) {
        const entry = { ...person, count: 0 };
        byId.set(person.id, entry);
        list.push(entry);
      }
    }

    return list;
  }, [owner, comments, recipients]);

  // Cevabın gideceği kişi
  const target: Person | null = owner
    ? owner
    : (people.find((person) => person.id === pickedId) ?? people[0] ?? null);

  // Ekranda yalnızca seçili kişiyle olan yazışma görünür
  const visible = target
    ? comments.filter((comment) => otherSide(comment)?.id === target.id)
    : [];

  // "Cevapla" ile açıldıysa: yükleme bitince cevap kutusuna git
  useEffect(() => {
    if (!autoFocus || isLoading) return;
    const input = inputRef.current;
    if (!input) return;
    input.scrollIntoView({ block: "center", behavior: "smooth" });
    input.focus({ preventScroll: true });
  }, [autoFocus, isLoading]);

  // Yeni cevap gelince ya da kişi değişince liste en alta kayar
  useEffect(() => {
    listEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [visible.length, target?.id]);

  const trimmed = text.trim();
  const canSend =
    !!target && !!trimmed && trimmed.length <= MAX_LENGTH && !isSending;

  async function handleSend() {
    if (!canSend || !target) return;

    setIsSending(true);
    setSendError(null);

    try {
      setComments(await addReportComment(reportId, trimmed, target.id));
      setPickedId(target.id);
      setText("");
    } catch (error) {
      setSendError(errorText(error, "Cevap gönderilemedi."));
    } finally {
      setIsSending(false);
    }
  }

  // Kendi raporunu kimseye göndermediysen yazışılacak kimse yok
  if (!owner && people.length === 0 && !isLoading && !loadError) return null;

  return (
    <section
      aria-label="Cevaplar"
      className="flex flex-col gap-3 border-t border-border pt-4"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <MessageSquare className="size-4 text-muted-foreground" aria-hidden />
        Cevaplar
      </h3>

      {/* Kendi raporunda: kiminle yazışıldığı */}
      {!owner && people.length > 1 && (
        <div role="tablist" aria-label="Kişiler" className="flex flex-wrap gap-1.5">
          {people.map((person) => {
            const isActive = person.id === target?.id;
            return (
              <button
                key={person.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setPickedId(person.id);
                  setSendError(null);
                }}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  isActive
                    ? "border-primary bg-primary/10 font-medium text-foreground"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {person.fullName}
                {person.count > 0 && (
                  <span className="tabular-nums text-subtle">
                    {person.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {target && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="size-3" aria-hidden />
          Bu yazışmayı yalnızca sen ve {target.fullName} görürsünüz.
        </p>
      )}

      {isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Yükleniyor...
        </p>
      ) : loadError ? (
        <p className="text-sm text-destructive">{loadError}</p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">Henüz cevap yok.</p>
      ) : (
        <ol className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
          {visible.map((comment) => (
            <li
              key={comment.id}
              className={cn(
                "flex max-w-[85%] flex-col gap-1 rounded-xl px-3 py-2 text-sm",
                comment.isMine
                  ? "self-end bg-primary/10"
                  : "self-start bg-muted",
              )}
            >
              <span className="flex items-baseline gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {comment.isMine ? "Sen" : comment.author.fullName}
                </span>
                <time dateTime={comment.createdAt}>
                  {formatTime(comment.createdAt)}
                </time>
              </span>
              <p className="break-words whitespace-pre-wrap">{comment.body}</p>
            </li>
          ))}
          <li ref={listEndRef} aria-hidden className="h-0" />
        </ol>
      )}

      {!loadError && target && (
        <div className="flex flex-col gap-2">
          <label htmlFor={`reply-${reportId}`} className="sr-only">
            {target.fullName} kişisine cevap yaz
          </label>
          <textarea
            ref={inputRef}
            id={`reply-${reportId}`}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              // Ctrl+Enter (Mac'te Cmd+Enter) ile gönder
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void handleSend();
              }
            }}
            placeholder={`${target.fullName} kişisine cevap yaz...`}
            rows={3}
            maxLength={MAX_LENGTH + 200}
            disabled={isSending}
            autoComplete="off"
            className="w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          />

          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "text-xs",
                sendError ? "text-destructive" : "text-muted-foreground",
              )}
              role={sendError ? "alert" : undefined}
            >
              {sendError ??
                (trimmed.length > COUNTER_FROM
                  ? `${trimmed.length} / ${MAX_LENGTH}`
                  : "Ctrl+Enter ile de gönderebilirsin.")}
            </span>

            <Button
              type="button"
              size="sm"
              onClick={() => void handleSend()}
              disabled={!canSend}
              className="gap-1.5"
            >
              {isSending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Send className="size-4" aria-hidden />
              )}
              Gönder
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}