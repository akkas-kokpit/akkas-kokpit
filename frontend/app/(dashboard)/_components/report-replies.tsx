"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Lock, MessageSquare, Plus, Send, X } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  fetchReportThread,
  sendReportMessage,
  type ReportComment,
} from "@/lib/work-reports";

const MAX_LENGTH = 2000;
/** Sayaç bu karakterden sonra görünür */
const COUNTER_FROM = 1800;

type Person = { id: number; fullName: string };

type RepliesProps = {
  reportId: number;
  /** Raporu yazan kişi (başkasının raporunu okurken). Kendi raporunda null. */
  owner: Person | null;
  /** Raporun gönderildiği kişiler */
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

/** Aynı kişi birden fazla listede olabilir; ilkini tutar */
function uniquePeople(list: Person[]): Person[] {
  const seen = new Set<number>();
  return list.filter((person) => {
    if (seen.has(person.id)) return false;
    seen.add(person.id);
    return true;
  });
}

/**
 * E-postadaki "Kime" satırı: raporun kimlere gönderildiği.
 * Erkan Bey her raporu gördüğü için her zaman listede.
 */
export function ReportRecipientsLine({
  from,
  recipients,
}: {
  /** Raporu yazan (başkasının raporunda). Kendi raporunda verme. */
  from?: string;
  recipients: Person[];
}) {
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
      {from && (
        <>
          <span className="font-medium text-foreground">{from}</span>
          <span aria-hidden>→</span>
        </>
      )}
      <span>Kime:</span>
      {recipients.map((person) => (
        <span
          key={person.id}
          className="rounded-full bg-muted px-2 py-0.5 font-medium text-foreground"
        >
          {person.fullName}
        </span>
      ))}
      <span
        className="rounded-full border border-dashed border-border px-2 py-0.5"
        title="Erkan Bey bütün raporları görür"
      >
        {recipients.length === 0 ? "Yalnızca Erkan Bey" : "Erkan Bey"}
      </span>
    </p>
  );
}

/**
 * Raporun altındaki yazışma, e-posta gibi: her mesaj varsayılan olarak
 * raporu yazana, raporun gönderildiği herkese ve Erkan Bey'e gider.
 * Yazan, göndermeden önce istediği kişiyi "Kime" satırından çıkarabilir;
 * çıkarılan kişi o mesajı görmez. Her mesajın üstünde kime gittiği yazar.
 * Bu düzenden önce yazılmış özel mesajlar "Özel" etiketiyle durur.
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
  const viewer = useSessionUser();
  const [comments, setComments] = useState<ReportComment[]>([]);
  const [admins, setAdmins] = useState<Person[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [text, setText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [justSent, setJustSent] = useState(false);
  /** "Kime" satırından çıkarılan kişiler: bu mesajı görmezler */
  const [removedIds, setRemovedIds] = useState<Set<number>>(() => new Set());

  const listEndRef = useRef<HTMLLIElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let cancelled = false;

    fetchReportThread(reportId)
      .then((result) => {
        if (cancelled) return;
        setComments(result.comments);
        setAdmins(result.admins);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setComments([]);
          setLoadError(errorText(error, "Yazışma yüklenemedi."));
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reportId]);

  // "Cevapla" ile açıldıysa: yükleme bitince cevap kutusuna git
  useEffect(() => {
    if (!autoFocus || isLoading) return;
    const input = inputRef.current;
    if (!input) return;
    input.scrollIntoView({ block: "center", behavior: "smooth" });
    input.focus({ preventScroll: true });
  }, [autoFocus, isLoading]);

  // Yeni mesaj gelince liste en alta kayar
  useEffect(() => {
    listEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [comments.length]);

  // "Gönderildi" yazısı birkaç saniye sonra kaybolur
  useEffect(() => {
    if (!justSent) return;
    const timer = window.setTimeout(() => setJustSent(false), 3000);
    return () => window.clearTimeout(timer);
  }, [justSent]);

  /** Yazışmadaki herkes: raporu yazan, alıcılar ve Erkan Bey */
  const everyone = uniquePeople([
    owner ?? { id: viewer.id, fullName: `${viewer.firstName} ${viewer.lastName}` },
    ...recipients,
    ...admins,
  ]);
  const nameById = new Map(everyone.map((person) => [person.id, person.fullName]));

  /** Yazacağım mesajın gidebileceği kişiler (ben hariç) */
  const audience = everyone.filter((person) => person.id !== viewer.id);
  const included = audience.filter((person) => !removedIds.has(person.id));
  const removed = audience.filter((person) => removedIds.has(person.id));

  /** Bir mesajın kime gittiği (e-postadaki "Kime") */
  function recipientsOf(comment: ReportComment): string[] {
    if (!comment.isShared) {
      return comment.toUser ? [comment.toUser.fullName] : [];
    }
    const hidden = new Set(comment.hiddenFromIds ?? []);
    return everyone
      .filter((person) => person.id !== comment.author.id && !hidden.has(person.id))
      .map((person) => (person.id === viewer.id ? "Sen" : person.fullName));
  }

  function toggle(id: number) {
    setRemovedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setJustSent(false);
  }

  const trimmed = text.trim();
  const canSend =
    !!trimmed &&
    trimmed.length <= MAX_LENGTH &&
    !isSending &&
    (audience.length === 0 || included.length > 0);

  async function handleSend() {
    if (!canSend) return;

    setIsSending(true);
    setSendError(null);

    try {
      const result = await sendReportMessage(
        reportId,
        trimmed,
        // Eski sürümle uyum için; mesaj "Kime" satırındaki herkese gider
        owner?.id ?? viewer.id,
        [...removedIds],
      );
      setComments(result.comments);
      if (result.admins.length > 0) setAdmins(result.admins);
      setText("");
      setRemovedIds(new Set());
      setJustSent(true);
    } catch (error) {
      setSendError(errorText(error, "Mesaj gönderilemedi."));
    } finally {
      setIsSending(false);
    }
  }

  return (
    <section
      aria-label="Yazışma"
      className="flex flex-col gap-3 border-t border-border pt-4"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <MessageSquare className="size-4 text-muted-foreground" aria-hidden />
        Yazışma
        {comments.length > 0 && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
            {comments.length}
          </span>
        )}
      </h3>

      {isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Yükleniyor...
        </p>
      ) : loadError ? (
        <p className="text-sm text-destructive">{loadError}</p>
      ) : comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">Henüz mesaj yok.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {comments.map((comment) => {
            const to = recipientsOf(comment);
            return (
              <li
                key={comment.id}
                className={cn(
                  "flex max-w-[85%] flex-col gap-1 rounded-xl px-3 py-2 text-sm",
                  comment.isMine
                    ? "self-end border border-primary/30 bg-primary/15"
                    : "self-start bg-muted",
                )}
              >
                <span className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    {comment.isMine ? "Sen" : comment.author.fullName}
                  </span>
                  <time dateTime={comment.createdAt}>
                    {formatTime(comment.createdAt)}
                  </time>
                  {!comment.isShared && (
                    <span
                      className="inline-flex items-center gap-1"
                      title="Ortak yazışmadan önce yazılmış özel mesaj"
                    >
                      <Lock className="size-3" aria-hidden />
                      Özel
                    </span>
                  )}
                </span>
                {to.length > 0 && (
                  <span className="text-[11px] text-muted-foreground">
                    Kime: {to.join(", ")}
                  </span>
                )}
                <p className="break-words whitespace-pre-wrap">{comment.body}</p>
              </li>
            );
          })}
          <li ref={listEndRef} aria-hidden className="h-0" />
        </ol>
      )}

      {!loadError && (
        <div className="flex flex-col gap-2 rounded-xl border border-border p-3">
          {/* E-postadaki gibi "Kime": istemediğin kişiyi çıkar */}
          {audience.length > 0 && (
            <div className="flex flex-col gap-1.5 text-xs">
              <div
                role="group"
                aria-label="Kime"
                className="flex flex-wrap items-center gap-1.5"
              >
                <span className="w-10 shrink-0 text-muted-foreground">Kime:</span>
                {included.map((person) => (
                  <span
                    key={person.id}
                    className="inline-flex h-8 items-center gap-1 rounded-full bg-primary/10 pr-1 pl-2.5 font-medium text-foreground sm:h-7"
                  >
                    {person.fullName}
                    <button
                      type="button"
                      onClick={() => toggle(person.id)}
                      aria-label={`${person.fullName} kişisini çıkar`}
                      title="Çıkar"
                      className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:size-5"
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  </span>
                ))}
                {included.length === 0 && (
                  <span className="font-medium text-destructive">
                    En az bir kişi seç.
                  </span>
                )}
              </div>

              {removed.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-10 shrink-0" aria-hidden />
                  {removed.map((person) => (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => toggle(person.id)}
                      aria-label={`${person.fullName} kişisini geri ekle`}
                      className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-border px-2.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-7"
                    >
                      <Plus className="size-3.5" aria-hidden />
                      {person.fullName}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <label htmlFor={`reply-${reportId}`} className="sr-only">
            Mesaj
          </label>
          <textarea
            ref={inputRef}
            id={`reply-${reportId}`}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setJustSent(false);
            }}
            onKeyDown={(event) => {
              // Ctrl+Enter (Mac'te Cmd+Enter) ile gönder
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void handleSend();
              }
            }}
            placeholder="Mesaj yaz..."
            rows={3}
            maxLength={MAX_LENGTH + 200}
            disabled={isSending}
            autoComplete="off"
            className="w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 sm:text-sm"
          />

          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "text-xs",
                sendError
                  ? "text-destructive"
                  : justSent
                    ? "font-medium text-emerald-600 dark:text-emerald-400"
                    : "text-muted-foreground",
              )}
              role={sendError ? "alert" : justSent ? "status" : undefined}
            >
              {sendError ??
                (justSent
                  ? "✓ Gönderildi."
                  : trimmed.length > COUNTER_FROM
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
