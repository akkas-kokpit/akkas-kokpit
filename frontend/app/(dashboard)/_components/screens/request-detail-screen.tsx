"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  FileText,
  Image as ImageIcon,
  Lock,
  Paperclip,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ConfirmDialog as ContentDialog } from "../confirm-dialog";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  addRequestComment,
  assignRequest,
  changeRequestPriority,
  changeRequestStatus,
  deleteRequestAttachment,
  dueInfo,
  DUE_TONE_STYLES,
  fetchRequest,
  fetchRequestPeople,
  formatDateTime,
  formatFileSize,
  formatRelative,
  isOpenStatus,
  notifyRequestsChanged,
  personName,
  REQUEST_ATTACHMENT_MAX,
  REQUEST_FILE_MAX_BYTES,
  REQUEST_PRIORITIES,
  REQUEST_PRIORITY_LABELS,
  REQUEST_STATUS_LABELS,
  uploadRequestAttachment,
  type RequestComment,
  type RequestDetail,
  type RequestEvent,
  type RequestPerson,
  type RequestPriority,
  type RequestStatus,
} from "@/lib/requests";
import { cn } from "@/lib/utils";

import { Avatar, PersonPicker, StatusBadge, UrgentBadge } from "./requests/request-ui";

type FeedItem =
  | { kind: "comment"; at: string; comment: RequestComment }
  | { kind: "event"; at: string; event: RequestEvent };

/** Atama türü: ilk kez atama, kendisindekini devretme, başkasındakini yönlendirme */
type AssignMode = "assign" | "transfer" | "reassign";

/** Seçilen kişi; onaylanınca atanır (not isteğe bağlı) */
type PendingAssign = { person: RequestPerson; mode: AssignMode };

const ASSIGN_NOTE_MAX = 3000;

const ASSIGN_TEXT: Record<AssignMode, { title: string; confirm: string; done: string }> = {
  assign: { title: "Talebi ata", confirm: "Ata", done: "atandı" },
  transfer: { title: "Talebi devret", confirm: "Devret", done: "devredildi" },
  reassign: { title: "Talebi yönlendir", confirm: "Yönlendir", done: "yönlendirildi" },
};

type Confirm = {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  run: () => Promise<void>;
};

/** Talep ayrıntısı: açıklama, dosyalar, yazışma ve işlemler */
export function RequestDetailScreen() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const currentUserId = useSessionUser().id;
  const { toasts, showToast, dismissToast } = useToasts();

  const [request, setRequest] = useState<RequestDetail | null>(null);
  const [people, setPeople] = useState<RequestPerson[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [internal, setInternal] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [pendingAssign, setPendingAssign] = useState<PendingAssign | null>(null);
  const [assignNote, setAssignNote] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    try {
      setRequest(await fetchRequest(id));
      setNow(Date.now());
      setLoadError(null);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 422)) setNotFound(true);
      else setLoadError(err instanceof Error ? err.message : "Talep yüklenemedi.");
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    fetchRequestPeople()
      .then(setPeople)
      .catch(() => setPeople([]));

    const reload = () => {
      if (document.visibilityState === "visible") void load();
    };
    const timer = window.setInterval(reload, 60_000);
    document.addEventListener("visibilitychange", reload);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [load]);

  const peopleById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);

  async function act(task: () => Promise<RequestDetail>, success?: string): Promise<boolean> {
    setBusy(true);
    try {
      setRequest(await task());
      setNow(Date.now());
      if (success) showToast({ kind: "success", title: success });
      return true;
    } catch (err) {
      showToast({ kind: "error", title: err instanceof Error ? err.message : "İşlem yapılamadı." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (notFound) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-4 py-20 text-center">
        <CircleAlert className="size-8 text-muted-foreground" aria-hidden />
        <p className="font-medium">Talep bulunamadı</p>
        <p className="max-w-sm text-sm text-muted-foreground">Bu talebi görme yetkiniz olmayabilir.</p>
        <Link href="/talepler" className="text-sm font-semibold text-primary hover:underline">
          Yazılım Taleplerine dön
        </Link>
      </div>
    );
  }

  if (!request) {
    return loadError ? (
      <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        {loadError}
      </p>
    ) : (
      <p className="py-20 text-center text-sm text-muted-foreground">Yükleniyor…</p>
    );
  }

  const { permissions } = request;
  const open = isOpenStatus(request.status);
  const canInternal = permissions.canWork;
  const due = dueInfo(request, now);

  /* ---------- İşlemler ---------- */

  function sendComment() {
    const body = draft.trim();
    if (!body) {
      setDraftError("Önce bir mesaj yazın.");
      composerRef.current?.focus();
      return;
    }
    const isNote = internal && canInternal;
    void act(() => addRequestComment(request!.id, body, isNote), isNote ? "İç not kaydedildi" : "Mesaj gönderildi").then(
      (ok) => ok && setDraft(""),
    );
  }

  function setStatus(to: RequestStatus, success: string) {
    void act(() => changeRequestStatus(request!.id, to, draft.trim() || undefined), success).then(
      (ok) => ok && setDraft(""),
    );
  }

  function reject() {
    const body = draft.trim();
    if (!body) {
      setDraftError("Reddetmeden önce gerekçeyi aşağıya yazın; talep edene iletilecek.");
      setInternal(false);
      composerRef.current?.focus();
      return;
    }
    setConfirm({
      title: "Talebi reddet",
      description: `Talep reddedilecek ve yazdığınız gerekçe ${personName(request!.requester)} kişisine iletilecek.`,
      confirmLabel: "Reddet",
      destructive: true,
      run: async () => setStatus("REJECTED", "Talep reddedildi"),
    });
  }

  function withdraw() {
    setConfirm({
      title: "Talebi geri çek",
      description: "Talep kapanacak ve üzerinde çalışılmayacak. Geri çekilen talep yeniden açılamaz.",
      confirmLabel: "Geri çek",
      destructive: true,
      run: async () => setStatus("CANCELLED", "Talep geri çekildi"),
    });
  }

  async function uploadFiles(list: FileList) {
    let added = 0;
    for (const file of [...list]) {
      if (file.size > REQUEST_FILE_MAX_BYTES) {
        showToast({ kind: "error", title: `${file.name}: 10 MB'tan büyük.` });
        continue;
      }
      if (!(await act(() => uploadRequestAttachment(request!.id, file)))) break;
      added += 1;
    }
    if (added > 0) {
      showToast({ kind: "success", title: added > 1 ? `${added} dosya eklendi` : "Dosya eklendi" });
      notifyRequestsChanged();
    }
  }

  /* ---------- Yazışma: mesajlar ve önemli hareketler ---------- */

  function eventText(event: RequestEvent): string | null {
    if (event.type === "STATUS_CHANGED") {
      const to = event.toValue as RequestStatus;
      if (to === "IN_PROGRESS" && event.fromValue && !isOpenStatus(event.fromValue as RequestStatus))
        return "talebi yeniden açtı";
      return `durumu “${REQUEST_STATUS_LABELS[to] ?? to}” yaptı`;
    }
    if (event.type === "ASSIGNED") {
      if (!event.toValue) return "talebi yönlendirilmek üzere bıraktı";
      if (Number(event.toValue) === event.actor?.id) return "talebi üstlendi";
      const person = peopleById.get(Number(event.toValue));
      const target = person ? `${personName(person)} kişisine` : "başka birine";
      if (event.actor?.id === request!.requester.id && !event.fromValue) return `talebi ${target} gönderdi`;
      // Talep kendisindeyken başkasına veren kişi devretmiştir
      if (event.fromValue && Number(event.fromValue) === event.actor?.id) return `talebi ${target} devretti`;
      return `talebi ${target} yönlendirdi`;
    }
    if (event.type === "PRIORITY_CHANGED")
      return `aciliyeti “${REQUEST_PRIORITY_LABELS[event.toValue as RequestPriority] ?? event.toValue}” yaptı`;
    if (event.type === "ATTACHMENT_ADDED") return `“${event.toValue}” dosyasını ekledi`;
    if (event.type === "ATTACHMENT_REMOVED") return `“${event.fromValue}” dosyasını sildi`;
    // Oluşturma başlıkta yazıyor; takipçi değişiklikleri gösterilmez
    return null;
  }

  const feed: FeedItem[] = [
    ...request.comments.map((comment) => ({ kind: "comment" as const, at: comment.createdAt, comment })),
    ...request.events
      .filter((event) => eventText(event) !== null)
      .map((event) => ({ kind: "event" as const, at: event.createdAt, event })),
  ].sort((a, b) => a.at.localeCompare(b.at) || (a.kind === b.kind ? 0 : a.kind === "event" ? -1 : 1));

  function openAssign(person: RequestPerson) {
    const mode: AssignMode = !request!.assignee
      ? "assign"
      : request!.assignee.id === currentUserId
        ? "transfer"
        : "reassign";
    setAssignNote("");
    setPendingAssign({ person, mode });
  }

  function confirmAssign() {
    if (!pendingAssign) return;
    const { person, mode } = pendingAssign;
    const note = assignNote.trim() || undefined;
    void act(
      () => assignRequest(request!.id, person.id, note),
      `${personName(person)} kişisine ${ASSIGN_TEXT[mode].done}`,
    ).then((ok) => ok && setPendingAssign(null));
  }

  return (
    <div className="flex flex-col gap-5">
      <Toaster toasts={toasts} onDismiss={dismissToast} />
      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ""}
        description={confirm?.description ?? ""}
        confirmLabel={confirm?.confirmLabel ?? "Onayla"}
        destructive={confirm?.destructive}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const task = confirm;
          setConfirm(null);
          void task?.run();
        }}
      />

      <ContentDialog
        open={pendingAssign !== null}
        tone="default"
        title={pendingAssign ? ASSIGN_TEXT[pendingAssign.mode].title : ""}
        confirmLabel={pendingAssign ? ASSIGN_TEXT[pendingAssign.mode].confirm : "Onayla"}
        busyLabel="Kaydediliyor…"
        isBusy={busy}
        onConfirm={confirmAssign}
        onCancel={() => setPendingAssign(null)}
      >
        {pendingAssign && (
          <div className="flex flex-col gap-3">
            <p>
              {pendingAssign.mode === "reassign" && request.assignee ? (
                <>
                  Talep <strong className="text-foreground">{personName(request.assignee)}</strong> kişisinden alınıp{" "}
                  <strong className="text-foreground">{personName(pendingAssign.person)}</strong> kişisine verilecek.
                </>
              ) : (
                <>
                  “{request.title}” talebi{" "}
                  <strong className="text-foreground">{personName(pendingAssign.person)}</strong> kişisine{" "}
                  {pendingAssign.mode === "transfer" ? "devredilecek" : "atanacak"}.
                </>
              )}{" "}
              {personName(pendingAssign.person)} e-postayla bilgilendirilecek.
              {pendingAssign.mode === "transfer" && " Siz talebi takip etmeye devam edeceksiniz."}
            </p>
            <label className="flex flex-col gap-1.5 text-foreground">
              <span className="text-xs font-medium">Not (isteğe bağlı)</span>
              <textarea
                rows={3}
                value={assignNote}
                maxLength={ASSIGN_NOTE_MAX}
                onChange={(event) => setAssignNote(event.target.value)}
                placeholder="Neden devrettiğinizi kısaca yazabilirsiniz."
                className="min-h-20 resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm leading-relaxed outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
              <span className="text-xs text-muted-foreground">
                Not, talebin yazışmasına eklenir; talep eden de görür.
              </span>
            </label>
          </div>
        )}
      </ContentDialog>

      <Link href="/talepler" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        Yazılım Talepleri
      </Link>

      {/* Başlık ve işlemler */}
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex min-w-0 flex-1 basis-[420px] flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">{request.number}</span>
            <StatusBadge status={request.status} />
            <UrgentBadge priority={request.priority} />
          </div>
          <h1 className="text-xl font-semibold leading-snug tracking-tight sm:text-2xl">{request.title}</h1>
          <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
            <span className="font-medium text-foreground">{personName(request.requester)}</span>
            <ArrowRight className="size-3.5" aria-hidden />
            <span className="font-medium text-foreground">
              {request.assignee ? personName(request.assignee) : "Yönlendirilecek"}
            </span>
            <span>· {formatDateTime(request.createdAt)}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {permissions.canCancel && (
            <Button variant="outline" className="h-10 px-3.5" disabled={busy} onClick={withdraw}>
              Geri çek
            </Button>
          )}
          {permissions.canWork && open && (
            <Button variant="outline" className="h-10 px-3.5 text-destructive" disabled={busy} onClick={reject}>
              <X aria-hidden />
              Reddet
            </Button>
          )}
          {permissions.canWork && request.status === "NEW" && (
            <Button className="h-10 px-4 font-semibold" disabled={busy} onClick={() => setStatus("IN_PROGRESS", "Talep işleme alındı")}>
              İşleme al
            </Button>
          )}
          {permissions.canWork && request.status === "IN_PROGRESS" && (
            <Button className="h-10 px-4 font-semibold" disabled={busy} onClick={() => setStatus("DONE", "Talep çözüldü")}>
              <Check aria-hidden />
              Çözüldü
            </Button>
          )}
          {permissions.canWork && (request.status === "DONE" || request.status === "REJECTED") && (
            <Button variant="outline" className="h-10 px-4" disabled={busy} onClick={() => setStatus("IN_PROGRESS", "Talep yeniden açıldı")}>
              <RotateCcw aria-hidden />
              Yeniden aç
            </Button>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
          {/* Açıklama ve dosyalar */}
          <section aria-labelledby="req-desc" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
            <h2 id="req-desc" className="sr-only">Açıklama</h2>
            <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{request.description}</p>

            {(request.attachments.length > 0 || permissions.canComment) && (
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                {request.attachments.length > 0 && (
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {request.attachments.map((file) => (
                      <li key={file.id} className="flex items-center gap-2 rounded-xl border border-border py-2 pr-1.5 pl-3">
                        {file.mimeType.startsWith("image/") ? (
                          <ImageIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                        ) : (
                          <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                        )}
                        <a href={file.url} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 flex-col hover:underline">
                          <span className="truncate text-[13px] font-medium">{file.fileName}</span>
                          <span className="text-xs text-muted-foreground">
                            {formatFileSize(file.size)} · {personName(file.uploadedBy)}
                          </span>
                        </a>
                        {file.canDelete && (
                          <button
                            type="button"
                            aria-label={`${file.fileName} dosyasını sil`}
                            disabled={busy}
                            onClick={() =>
                              setConfirm({
                                title: "Dosyayı sil",
                                description: `“${file.fileName}” silinecek.`,
                                confirmLabel: "Sil",
                                destructive: true,
                                run: async () => {
                                  await act(() => deleteRequestAttachment(file.id), "Dosya silindi");
                                },
                              })
                            }
                            className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                          >
                            <Trash2 className="size-4" aria-hidden />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {permissions.canComment && request.attachments.length < REQUEST_ATTACHMENT_MAX && (
                  <>
                    <Button variant="ghost" size="sm" className="h-8 w-fit" disabled={busy} onClick={() => fileInputRef.current?.click()}>
                      <Paperclip aria-hidden />
                      Dosya ekle
                    </Button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="sr-only"
                      tabIndex={-1}
                      aria-hidden
                      onChange={(event) => {
                        if (event.target.files?.length) void uploadFiles(event.target.files);
                        event.target.value = "";
                      }}
                    />
                  </>
                )}
              </div>
            )}
          </section>

          {/* Yazışma */}
          <section aria-labelledby="req-feed" className="flex flex-col rounded-2xl border border-border bg-card">
            <h2 id="req-feed" className="border-b border-border px-5 py-3.5 text-base font-semibold">
              Yazışma
            </h2>

            <ol className="flex flex-col gap-4 px-5 py-5">
              {feed.length === 0 && <li className="text-sm text-muted-foreground">Henüz mesaj yok.</li>}
              {feed.map((item) =>
                item.kind === "comment" ? (
                  <li key={`c${item.comment.id}`} className="flex gap-3">
                    <Avatar person={item.comment.author} tone={item.comment.author.id === request.requester.id ? "default" : "accent"} />
                    <div
                      className={cn(
                        "flex min-w-0 flex-1 flex-col gap-1.5 rounded-xl border px-3.5 py-3",
                        item.comment.isInternal ? "border-amber-500/40 bg-amber-500/10" : "border-border bg-secondary/30",
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2 text-[13px]">
                        <strong className="font-semibold">{personName(item.comment.author)}</strong>
                        {item.comment.isInternal && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                            <Lock className="size-3" aria-hidden />
                            İç not
                          </span>
                        )}
                        <span className="text-xs text-muted-foreground" title={formatDateTime(item.comment.createdAt)}>
                          {formatRelative(item.comment.createdAt, now)}
                        </span>
                      </div>
                      <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{item.comment.body}</p>
                    </div>
                  </li>
                ) : (
                  <li key={`e${item.event.id}`} className="flex items-start gap-3">
                    <span aria-hidden className="flex w-8 shrink-0 justify-center pt-1.5">
                      <span className="size-2 rounded-full bg-muted-foreground/50" />
                    </span>
                    <p className="text-[13px] text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {item.event.actor ? personName(item.event.actor) : "Sistem"}
                      </span>{" "}
                      {eventText(item.event)} ·{" "}
                      <span title={formatDateTime(item.event.createdAt)}>{formatRelative(item.event.createdAt, now)}</span>
                    </p>
                  </li>
                ),
              )}
            </ol>

            {permissions.canComment ? (
              <div className="mx-5 mb-5 flex flex-col overflow-hidden rounded-xl border border-input">
                <label htmlFor="req-reply" className="sr-only">
                  Mesaj
                </label>
                <textarea
                  id="req-reply"
                  ref={composerRef}
                  rows={3}
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    setDraftError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) sendComment();
                  }}
                  placeholder={internal && canInternal ? "Talep edenin görmeyeceği bir not yazın…" : "Mesajınızı yazın…"}
                  className={cn(
                    "min-h-20 resize-y px-3.5 py-3 text-sm leading-relaxed outline-none placeholder:text-muted-foreground",
                    internal && canInternal ? "bg-amber-500/5" : "bg-background",
                  )}
                />
                {draftError && (
                  <p role="alert" className="px-3.5 pb-2 text-xs text-destructive">
                    {draftError}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-3 py-2">
                  {canInternal ? (
                    <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={internal}
                        onChange={(event) => setInternal(event.target.checked)}
                        className="size-4 accent-[var(--primary)]"
                      />
                      İç not (talep eden görmez)
                    </label>
                  ) : (
                    <span />
                  )}
                  <Button size="sm" className="h-9 px-4 font-semibold" disabled={busy} onClick={sendComment}>
                    {internal && canInternal ? "Notu kaydet" : "Gönder"}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mx-5 mb-5 rounded-xl bg-secondary/50 px-3.5 py-2.5 text-sm text-muted-foreground">
                Geri çekilmiş talebe mesaj yazılamaz.
              </p>
            )}
          </section>
        </div>

        {/* Bilgiler */}
        <aside className="flex w-full flex-[1_1_280px] flex-col gap-4 rounded-2xl border border-border bg-card p-5 text-sm lg:max-w-[340px]">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Talep eden</span>
            <span className="flex items-center gap-2">
              <Avatar person={request.requester} size="sm" />
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">{personName(request.requester)}</span>
                {(request.requester.subtitle || request.requester.extension) && (
                  <span className="text-xs text-muted-foreground">
                    {[request.requester.subtitle, request.requester.extension && `Dahili ${request.requester.extension}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
              </span>
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Kimde</span>
            <span className="flex items-center justify-between gap-2">
              {request.assignee ? (
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar person={request.assignee} size="sm" tone="accent" />
                  <span className="truncate font-medium">{personName(request.assignee)}</span>
                </span>
              ) : (
                <span className="text-muted-foreground">Yönlendirilecek</span>
              )}
              {open && permissions.canWork && (
                <PersonPicker
                  people={people}
                  excludeIds={[request.requester.id, ...(request.assignee ? [request.assignee.id] : [])]}
                  label="Talebi başka birine yönlendir"
                  triggerLabel={
                    !request.assignee
                      ? "Ata"
                      : request.assignee.id === currentUserId
                        ? "Devret"
                        : "Değiştir"
                  }
                  disabled={busy}
                  onSelect={(person) => person && openAssign(person)}
                />
              )}
            </span>
          </div>

          <div className="flex flex-col gap-1.5 border-t border-border pt-4">
            <span className="text-xs text-muted-foreground">Aciliyet</span>
            {permissions.canWork && open ? (
              <select
                aria-label="Aciliyet"
                value={request.priority}
                disabled={busy}
                onChange={(event) =>
                  void act(() => changeRequestPriority(request.id, event.target.value as RequestPriority), "Aciliyet değişti")
                }
                className="h-9 rounded-md border border-input bg-background px-2 text-[13px] font-medium"
              >
                {REQUEST_PRIORITIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            ) : (
              <span className={cn("font-medium", request.priority === "HIGH" && "text-red-700 dark:text-red-300")}>
                {REQUEST_PRIORITY_LABELS[request.priority]}
              </span>
            )}
          </div>

          {permissions.canWork && open && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Hedef</span>
              <span>
                {formatDateTime(request.dueAt)}{" "}
                <span className={cn("text-xs", DUE_TONE_STYLES[due.tone])}>· {due.label}</span>
              </span>
            </div>
          )}

          {request.closedAt && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Kapanış</span>
              <span>{formatDateTime(request.closedAt)}</span>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
