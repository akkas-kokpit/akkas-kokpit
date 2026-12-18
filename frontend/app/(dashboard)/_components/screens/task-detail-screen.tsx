"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CircleAlert,
  FileText,
  Image as ImageIcon,
  Paperclip,
  ListTree,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  addTaskComment,
  deleteTask,
  deleteTaskAttachment,
  deleteTaskComment,
  fetchProject,
  fetchTask,
  formatDueDate,
  moveTask,
  TASK_ATTACHMENT_MAX,
  TASK_COMMENT_MAX,
  TASK_DESCRIPTION_MAX,
  TASK_FILE_MAX_BYTES,
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  TASK_TITLE_MAX,
  updateTask,
  uploadTaskAttachment,
  type ProjectDetail,
  type TaskComment,
  type TaskDetail,
  type TaskEvent,
  type TaskPriority,
  type TaskStatus,
  type UpdateTaskInput,
} from "@/lib/projects";
import { formatDateTime, formatFileSize, formatRelative, personName } from "@/lib/requests";
import { cn } from "@/lib/utils";

import {
  Avatar,
  DueChip,
  LabelChip,
  LabelPicker,
  PersonPicker,
  PriorityIcon,
  TaskStatusBadge,
} from "./projects/project-ui";
import { NewTaskPanel } from "./projects/new-task-panel";

type FeedItem =
  | { kind: "comment"; at: string; comment: TaskComment }
  | { kind: "event"; at: string; event: TaskEvent };

type Confirm = {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  run: () => void;
};

/** Görev ayrıntısı: başlık, açıklama, alanlar, dosyalar, yorumlar ve geçmiş */
export function TaskDetailScreen() {
  const params = useParams<{ id: string; taskId: string }>();
  const projectId = Number(params.id);
  const taskId = Number(params.taskId);
  const router = useRouter();
  const { toasts, showToast, dismissToast } = useToasts();

  const [task, setTask] = useState<TaskDetail | null>(null);
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [showNewSubtask, setShowNewSubtask] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [editingDescription, setEditingDescription] = useState(false);
  const [descriptionDraft, setDescriptionDraft] = useState("");
  const [comment, setComment] = useState("");
  const [commentError, setCommentError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [taskData, projectData] = await Promise.all([fetchTask(taskId), fetchProject(projectId)]);
      if (taskData.projectId !== projectId) {
        setNotFound(true);
        return;
      }
      setTask(taskData);
      setProject(projectData);
      setNow(Date.now());
      setLoadError(null);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 422)) setNotFound(true);
      else setLoadError(err instanceof Error ? err.message : "İş paketi yüklenemedi.");
    }
  }, [taskId, projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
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

  const membersById = useMemo(
    () => new Map((project?.members ?? []).map((member) => [member.id, member])),
    [project],
  );
  const labelsById = useMemo(() => new Map((project?.labels ?? []).map((label) => [label.id, label])), [project]);

  async function act(run: () => Promise<TaskDetail>, success?: string): Promise<boolean> {
    setBusy(true);
    try {
      setTask(await run());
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
        <p className="font-medium">İş paketi bulunamadı</p>
        <p className="max-w-sm text-sm text-muted-foreground">İş paketi silinmiş ya da bu projenin üyesi olmayabilirsiniz.</p>
        <Link href="/projeler" className="text-sm font-semibold text-primary hover:underline">
          Projelere dön
        </Link>
      </div>
    );
  }

  if (!task || !project) {
    return loadError ? (
      <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        {loadError}
      </p>
    ) : (
      <p className="py-20 text-center text-sm text-muted-foreground">Yükleniyor…</p>
    );
  }

  const canEdit = task.permissions.canEdit;

  function save(input: UpdateTaskInput, success: string) {
    return act(() => updateTask(task!.id, input), success);
  }

  function changeStatus(status: TaskStatus) {
    if (status === task!.status) return;
    void act(() => moveTask(task!.id, status, null), `Durum: ${TASK_STATUS_LABELS[status]}`);
  }

  function sendComment() {
    const body = comment.trim();
    if (!body) {
      setCommentError("Önce bir yorum yazın.");
      return;
    }
    void act(() => addTaskComment(task!.id, body), "Yorum eklendi").then((ok) => ok && setComment(""));
  }

  async function uploadFiles(list: FileList) {
    let added = 0;
    for (const file of [...list]) {
      if (file.size > TASK_FILE_MAX_BYTES) {
        showToast({ kind: "error", title: `${file.name}: 10 MB'tan büyük.` });
        continue;
      }
      if (!(await act(() => uploadTaskAttachment(task!.id, file)))) break;
      added += 1;
    }
    if (added > 0) showToast({ kind: "success", title: added > 1 ? `${added} dosya eklendi` : "Dosya eklendi" });
  }

  /* ---------- Geçmiş ---------- */

  function nameOf(value: string | null): string {
    if (!value) return "kimseye";
    const person = membersById.get(Number(value));
    return person ? personName(person) : "eski bir üyeye";
  }

  function labelsOf(value: string | null): string {
    const names = (value ?? "")
      .split(",")
      .filter(Boolean)
      .map((id) => labelsById.get(Number(id))?.name)
      .filter(Boolean);
    return names.length > 0 ? names.join(", ") : "yok";
  }

  function eventText(event: TaskEvent): string | null {
    switch (event.type) {
      case "CREATED":
        return "iş paketini oluşturdu";
      case "STATUS_CHANGED":
        return `durumu “${TASK_STATUS_LABELS[event.toValue as TaskStatus] ?? event.toValue}” yaptı`;
      case "ASSIGNED":
        if (!event.toValue) return "atamayı kaldırdı";
        if (Number(event.toValue) === event.actor?.id) return "iş paketini üstlendi";
        return `iş paketini ${nameOf(event.toValue)} kişisine atadı`;
      case "PRIORITY_CHANGED":
        return `önceliği “${TASK_PRIORITY_LABELS[event.toValue as TaskPriority] ?? event.toValue}” yaptı`;
      case "START_DATE_CHANGED":
        return event.toValue ? `başlangıç tarihini ${formatDueDate(event.toValue)} yaptı` : "başlangıç tarihini kaldırdı";
      case "DUE_DATE_CHANGED":
        return event.toValue ? `son tarihi ${formatDueDate(event.toValue)} yaptı` : "son tarihi kaldırdı";
      case "TITLE_CHANGED":
        return `başlığı değiştirdi (eski: “${event.fromValue}”)`;
      case "DESCRIPTION_CHANGED":
        return "açıklamayı güncelledi";
      case "SUBTASK_ADDED":
        return `${event.toValue} alt iş paketini ekledi`;
      case "LABELS_CHANGED":
        return `etiketleri güncelledi: ${labelsOf(event.toValue)}`;
      case "ATTACHMENT_ADDED":
        return `“${event.toValue}” dosyasını ekledi`;
      case "ATTACHMENT_REMOVED":
        return `“${event.fromValue}” dosyasını sildi`;
      default:
        return null;
    }
  }

  const feed: FeedItem[] = [
    ...task.comments.map((item) => ({ kind: "comment" as const, at: item.createdAt, comment: item })),
    ...task.events.map((item) => ({ kind: "event" as const, at: item.createdAt, event: item })),
  ].sort((a, b) => a.at.localeCompare(b.at) || (a.kind === b.kind ? 0 : a.kind === "event" ? -1 : 1));

  const fieldClass =
    "w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="flex flex-col gap-5">
      <Toaster toasts={toasts} onDismiss={dismissToast} />
      {showNewSubtask && (
        <NewTaskPanel
          project={project}
          parent={{ id: task.id, code: task.code, title: task.title }}
          onClose={() => setShowNewSubtask(false)}
          onCreated={(created, failedFiles, again) => {
            void load();
            showToast({
              kind: failedFiles.length > 0 ? "error" : "success",
              title:
                failedFiles.length > 0
                  ? `${created.code} oluşturuldu; şu dosyalar yüklenemedi: ${failedFiles.join(", ")}`
                  : `${created.code} alt iş paketi oluşturuldu`,
            });
            if (!again) setShowNewSubtask(false);
          }}
        />
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ""}
        description={confirm?.description ?? ""}
        confirmLabel={confirm?.confirmLabel ?? "Onayla"}
        destructive={confirm?.destructive}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const run = confirm;
          setConfirm(null);
          run?.run();
        }}
      />

      <nav aria-label="Konum" className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
        <Link href={`/projeler/${project.id}`} className="inline-flex items-center gap-1.5 hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden />
          {project.name}
        </Link>
        {task.ancestors.map((item) => (
          <span key={item.id} className="inline-flex min-w-0 items-center gap-1.5">
            <span aria-hidden>/</span>
            <Link
              href={`/projeler/${project.id}/gorevler/${item.id}`}
              title={item.title}
              className="max-w-56 truncate hover:text-foreground"
            >
              <span className="font-mono text-xs">{item.code}</span> {item.title}
            </Link>
          </span>
        ))}
        <span aria-hidden>/</span>
        <span className="font-mono text-xs">{task.code}</span>
      </nav>

      {/* Başlık */}
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex min-w-0 flex-1 basis-[420px] flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">{task.code}</span>
            <TaskStatusBadge status={task.status} />
            <PriorityIcon priority={task.priority} showLabel />
            <DueChip task={task} />
          </div>
          {editingTitle ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const value = titleDraft.trim();
                if (!value) return;
                void save({ title: value }, "Başlık güncellendi").then((ok) => ok && setEditingTitle(false));
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                autoFocus
                aria-label="Başlık"
                value={titleDraft}
                maxLength={TASK_TITLE_MAX}
                onChange={(event) => setTitleDraft(event.target.value)}
                onKeyDown={(event) => event.key === "Escape" && setEditingTitle(false)}
                className={cn(fieldClass, "h-10 min-w-0 flex-1 text-base font-semibold")}
              />
              <Button type="submit" className="h-10 px-4" disabled={busy || !titleDraft.trim()}>
                Kaydet
              </Button>
              <Button type="button" variant="ghost" className="h-10" onClick={() => setEditingTitle(false)}>
                Vazgeç
              </Button>
            </form>
          ) : (
            <h1 className="group flex items-start gap-2 text-xl font-semibold leading-snug tracking-tight sm:text-2xl">
              <span className={cn(task.status === "CANCELLED" && "text-muted-foreground line-through")}>{task.title}</span>
              {canEdit && (
                <button
                  type="button"
                  aria-label="Başlığı düzenle"
                  onClick={() => {
                    setTitleDraft(task.title);
                    setEditingTitle(true);
                  }}
                  className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-60 hover:bg-secondary hover:text-foreground group-hover:opacity-100"
                >
                  <Pencil className="size-4" aria-hidden />
                </button>
              )}
            </h1>
          )}
          <p className="text-[13px] text-muted-foreground">
            <span className="font-medium text-foreground">{personName(task.reporter)}</span> açtı ·{" "}
            <span title={formatDateTime(task.createdAt)}>{formatRelative(task.createdAt, now)}</span>
            {task.completedAt && <> · {formatDateTime(task.completedAt)} tarihinde kapandı</>}
          </p>
        </div>

        {task.permissions.canDelete && (
          <Button
            variant="outline"
            className="h-10 px-3.5 text-destructive"
            disabled={busy}
            onClick={() =>
              setConfirm({
                title: "İş paketini sil",
                description:
                  task.descendantCount > 0
                    ? `“${task.title}” iş paketi ve ${task.descendantCount} alt iş paketi, yorumları ve dosyalarıyla birlikte kalıcı olarak silinecek. Bunun yerine durumunu “İptal” yapabilirsiniz.`
                    : `“${task.title}” iş paketi, yorumları ve dosyalarıyla birlikte kalıcı olarak silinecek. Bunun yerine durumunu “İptal” yapabilirsiniz.`,
                confirmLabel: "Sil",
                destructive: true,
                run: () => {
                  setBusy(true);
                  deleteTask(task.id)
                    .then(() => router.push(`/projeler/${project.id}`))
                    .catch((err) => {
                      setBusy(false);
                      showToast({ kind: "error", title: err instanceof Error ? err.message : "İş paketi silinemedi." });
                    });
                },
              })
            }
          >
            <Trash2 aria-hidden />
            Sil
          </Button>
        )}
      </header>

      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
          {/* Açıklama ve dosyalar */}
          <section aria-labelledby="task-desc" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 id="task-desc" className="text-sm font-semibold">
                Açıklama
              </h2>
              {canEdit && !editingDescription && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8"
                  onClick={() => {
                    setDescriptionDraft(task.description);
                    setEditingDescription(true);
                  }}
                >
                  <Pencil aria-hidden />
                  Düzenle
                </Button>
              )}
            </div>

            {editingDescription ? (
              <div className="flex flex-col gap-2">
                <textarea
                  autoFocus
                  aria-label="Açıklama"
                  rows={8}
                  value={descriptionDraft}
                  maxLength={TASK_DESCRIPTION_MAX}
                  onChange={(event) => setDescriptionDraft(event.target.value)}
                  className={cn(fieldClass, "resize-y py-2.5 leading-relaxed")}
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" className="h-9" onClick={() => setEditingDescription(false)}>
                    Vazgeç
                  </Button>
                  <Button
                    size="sm"
                    className="h-9 px-4"
                    disabled={busy}
                    onClick={() =>
                      void save({ description: descriptionDraft.trim() }, "Açıklama güncellendi").then(
                        (ok) => ok && setEditingDescription(false),
                      )
                    }
                  >
                    Kaydet
                  </Button>
                </div>
              </div>
            ) : task.description ? (
              <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{task.description}</p>
            ) : (
              <p className="text-sm text-muted-foreground">Açıklama yok.</p>
            )}

            {(task.attachments.length > 0 || canEdit) && (
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                {task.attachments.length > 0 && (
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {task.attachments.map((file) => (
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
                                run: () => void act(() => deleteTaskAttachment(file.id), "Dosya silindi"),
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
                {canEdit && task.attachments.length < TASK_ATTACHMENT_MAX && (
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

          {/* Alt görevler */}
          <section aria-labelledby="task-subtasks" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 id="task-subtasks" className="flex items-center gap-2 text-sm font-semibold">
                <ListTree className="size-4 text-muted-foreground" aria-hidden />
                Alt iş paketleri
                {task.subtaskCount > 0 && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {task.subtaskDoneCount}/{task.subtaskCount} kapandı
                  </span>
                )}
              </h2>
              {canEdit && (
                <Button variant="ghost" size="sm" className="h-8" onClick={() => setShowNewSubtask(true)}>
                  <Plus aria-hidden />
                  Alt iş paketi ekle
                </Button>
              )}
            </div>
            {task.subtaskCount > 0 && (
              <div
                role="progressbar"
                aria-label="Alt iş paketi ilerlemesi"
                aria-valuenow={Math.round((task.subtaskDoneCount / task.subtaskCount) * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-1.5 overflow-hidden rounded-full bg-secondary"
              >
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${(task.subtaskDoneCount / task.subtaskCount) * 100}%` }}
                />
              </div>
            )}
            {task.subtasks.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Alt iş paketi yok.{canEdit && " İşi parçalara bölmek için “Alt iş paketi ekle”yi kullanın."}
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-secondary rounded-xl border border-border">
                {task.subtasks.map((sub) => (
                  <li key={sub.id}>
                    <Link
                      href={`/projeler/${project.id}/gorevler/${sub.id}`}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-secondary/50"
                    >
                      <span className="font-mono text-xs text-muted-foreground">{sub.code}</span>
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate text-[13px] font-medium",
                          sub.status === "CANCELLED" && "text-muted-foreground line-through",
                        )}
                      >
                        {sub.title}
                      </span>
                      {sub.subtaskCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title="Alt iş paketleri">
                          <ListTree className="size-3.5" aria-hidden />
                          {sub.subtaskDoneCount}/{sub.subtaskCount}
                        </span>
                      )}
                      <PriorityIcon priority={sub.priority} />
                      <DueChip task={sub} />
                      <span className="w-28 truncate text-xs text-muted-foreground">
                        {sub.assignee ? personName(sub.assignee) : "Atanmadı"}
                      </span>
                      <TaskStatusBadge status={sub.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Yorumlar ve geçmiş */}
          <section aria-labelledby="task-feed" className="flex flex-col rounded-2xl border border-border bg-card">
            <h2 id="task-feed" className="border-b border-border px-5 py-3.5 text-base font-semibold">
              Yorumlar ve geçmiş
            </h2>

            <ol className="flex flex-col gap-4 px-5 py-5">
              {feed.map((item) =>
                item.kind === "comment" ? (
                  <li key={`c${item.comment.id}`} className="flex gap-3">
                    <Avatar person={item.comment.author} />
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-xl border border-border bg-secondary/30 px-3.5 py-3">
                      <div className="flex flex-wrap items-center gap-2 text-[13px]">
                        <strong className="font-semibold">{personName(item.comment.author)}</strong>
                        <span className="text-xs text-muted-foreground" title={formatDateTime(item.comment.createdAt)}>
                          {formatRelative(item.comment.createdAt, now)}
                        </span>
                        {item.comment.canDelete && (
                          <button
                            type="button"
                            aria-label="Yorumu sil"
                            disabled={busy}
                            onClick={() =>
                              setConfirm({
                                title: "Yorumu sil",
                                description: "Yorum kalıcı olarak silinecek.",
                                confirmLabel: "Sil",
                                destructive: true,
                                run: () => void act(() => deleteTaskComment(item.comment.id), "Yorum silindi"),
                              })
                            }
                            className="ml-auto flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                          >
                            <X className="size-3.5" aria-hidden />
                          </button>
                        )}
                      </div>
                      <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{item.comment.body}</p>
                    </div>
                  </li>
                ) : (
                  eventText(item.event) && (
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
                  )
                ),
              )}
            </ol>

            {canEdit ? (
              <div className="mx-5 mb-5 flex flex-col overflow-hidden rounded-xl border border-input">
                <label htmlFor="task-comment" className="sr-only">
                  Yorum
                </label>
                <textarea
                  id="task-comment"
                  rows={3}
                  value={comment}
                  maxLength={TASK_COMMENT_MAX}
                  onChange={(event) => {
                    setComment(event.target.value);
                    setCommentError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) sendComment();
                  }}
                  placeholder="Yorum yazın… (Ctrl+Enter ile gönderin)"
                  className="min-h-20 resize-y bg-background px-3.5 py-3 text-sm leading-relaxed outline-none placeholder:text-muted-foreground"
                />
                {commentError && (
                  <p role="alert" className="px-3.5 pb-2 text-xs text-destructive">
                    {commentError}
                  </p>
                )}
                <div className="flex items-center justify-between gap-2 border-t border-border bg-card px-3 py-2">
                  <span className="text-xs text-muted-foreground">İş paketini açan ve atanan kişi e-postayla bilgilendirilir.</span>
                  <Button size="sm" className="h-9 px-4 font-semibold" disabled={busy} onClick={sendComment}>
                    Gönder
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mx-5 mb-5 rounded-xl bg-secondary/50 px-3.5 py-2.5 text-sm text-muted-foreground">
                Proje arşivde; yorum yazılamaz.
              </p>
            )}
          </section>
        </div>

        {/* Alanlar */}
        <aside className="flex w-full flex-[1_1_280px] flex-col gap-4 rounded-2xl border border-border bg-card p-5 text-sm lg:max-w-[340px]">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Durum</span>
            {canEdit ? (
              <select
                value={task.status}
                disabled={busy}
                onChange={(event) => changeStatus(event.target.value as TaskStatus)}
                className="h-9 rounded-md border border-input bg-background px-2 text-[13px] font-medium"
              >
                {TASK_STATUSES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            ) : (
              <TaskStatusBadge status={task.status} className="w-fit" />
            )}
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Atanan</span>
            <span className="flex items-center justify-between gap-2">
              {task.assignee ? (
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar person={task.assignee} size="sm" tone="accent" />
                  <span className="truncate font-medium">{personName(task.assignee)}</span>
                </span>
              ) : (
                <span className="text-muted-foreground">Atanmadı</span>
              )}
              {canEdit && (
                <PersonPicker
                  people={project.members}
                  excludeIds={task.assignee ? [task.assignee.id] : []}
                  label="İş paketini ata"
                  triggerLabel={task.assignee ? "Değiştir" : "Ata"}
                  allowNone={Boolean(task.assignee)}
                  disabled={busy}
                  onSelect={(person) =>
                    void save(
                      { assigneeId: person?.id ?? null },
                      person ? `${personName(person)} kişisine atandı` : "Atama kaldırıldı",
                    )
                  }
                />
              )}
            </span>
          </div>

          <label className="flex flex-col gap-1.5 border-t border-border pt-4">
            <span className="text-xs text-muted-foreground">Öncelik</span>
            {canEdit ? (
              <select
                value={task.priority}
                disabled={busy}
                onChange={(event) => void save({ priority: event.target.value as TaskPriority }, "Öncelik değişti")}
                className="h-9 rounded-md border border-input bg-background px-2 text-[13px] font-medium"
              >
                {TASK_PRIORITIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            ) : (
              <PriorityIcon priority={task.priority} showLabel />
            )}
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Başlangıç</span>
            {canEdit ? (
              <span className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="Başlangıç tarihi"
                  value={task.startDate ?? ""}
                  max={task.dueDate ?? undefined}
                  disabled={busy}
                  onChange={(event) =>
                    void save({ startDate: event.target.value || null }, "Başlangıç tarihi güncellendi")
                  }
                  className="h-9 flex-1 rounded-md border border-input bg-background px-2 text-[13px]"
                />
                {task.startDate && (
                  <button
                    type="button"
                    aria-label="Başlangıç tarihini kaldır"
                    disabled={busy}
                    onClick={() => void save({ startDate: null }, "Başlangıç tarihi kaldırıldı")}
                    className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                )}
              </span>
            ) : task.startDate ? (
              <span className="text-[13px]">{formatDueDate(task.startDate)}</span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Son tarih</span>
            {canEdit ? (
              <span className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="Son tarih"
                  value={task.dueDate ?? ""}
                  min={task.startDate ?? undefined}
                  disabled={busy}
                  onChange={(event) => void save({ dueDate: event.target.value || null }, "Son tarih güncellendi")}
                  className="h-9 flex-1 rounded-md border border-input bg-background px-2 text-[13px]"
                />
                {task.dueDate && (
                  <button
                    type="button"
                    aria-label="Son tarihi kaldır"
                    disabled={busy}
                    onClick={() => void save({ dueDate: null }, "Son tarih kaldırıldı")}
                    className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                )}
              </span>
            ) : task.dueDate ? (
              <DueChip task={task} className="w-fit" />
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Etiketler</span>
              {canEdit && (
                <LabelPicker
                  labels={project.labels}
                  selected={task.labels.map((label) => label.id)}
                  disabled={busy}
                  triggerLabel="Düzenle"
                  onChange={(ids) => void save({ labelIds: ids }, "Etiketler güncellendi")}
                />
              )}
            </span>
            {task.labels.length > 0 ? (
              <span className="flex flex-wrap gap-1.5">
                {task.labels.map((label) => (
                  <LabelChip key={label.id} label={label} />
                ))}
              </span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </div>

          <div className="flex flex-col gap-1.5 border-t border-border pt-4">
            <span className="text-xs text-muted-foreground">Açan</span>
            <span className="flex items-center gap-2">
              <Avatar person={task.reporter} size="sm" />
              <span className="font-medium">{personName(task.reporter)}</span>
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
