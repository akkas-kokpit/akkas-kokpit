"use client";

import { useRef, useState, type ClipboardEvent } from "react";
import { CircleAlert, FileText, Paperclip, Trash2, X } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { getFieldErrors } from "@/lib/api";
import {
  createTask,
  TASK_ATTACHMENT_MAX,
  TASK_DESCRIPTION_MAX,
  TASK_FILE_MAX_BYTES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TITLE_MAX,
  uploadTaskAttachment,
  type ProjectDetail,
  type ProjectPerson,
  type TaskDetail,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/projects";
import { formatFileSize, personName } from "@/lib/requests";
import { cn } from "@/lib/utils";

import { Avatar, LabelChip, LabelPicker, PersonPicker } from "./project-ui";

/** Sunucunun da engellediği, program gibi çalışabilen dosya türleri */
const BLOCKED_EXTENSIONS = new Set([
  "exe", "msi", "msp", "bat", "cmd", "com", "scr", "pif", "cpl", "ps1", "psm1",
  "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta", "jar", "lnk", "reg", "dll",
  "sys", "inf", "gadget", "application", "sh", "app", "apk",
]);

/**
 * Yeni görev (sağdan açılan panel). Panodaki sütunun "+" düğmesinden
 * açılırsa durum o sütun olarak gelir.
 */
export function NewTaskPanel({
  project,
  initialStatus = "TODO",
  parent = null,
  onClose,
  onCreated,
}: {
  project: ProjectDetail;
  initialStatus?: TaskStatus;
  /** Alt görev açılıyorsa üst görev */
  parent?: { id: number; code: string; title: string } | null;
  onClose: () => void;
  onCreated: (task: TaskDetail, failedFiles: string[], again: boolean) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<TaskStatus>(initialStatus);
  const [priority, setPriority] = useState<TaskPriority>("NORMAL");
  const [assignee, setAssignee] = useState<ProjectPerson | null>(null);
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [labelIds, setLabelIds] = useState<number[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  /** "Kaydet ve yeni görev" ile mi gönderildi */
  const againRef = useRef(false);

  const titleError = serverErrors["title"] ?? (tried && !title.trim() ? "Başlık zorunludur." : null);

  function addFiles(list: FileList | File[]) {
    const problems: string[] = [];
    const accepted: File[] = [];

    for (const file of list) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      if (BLOCKED_EXTENSIONS.has(ext)) problems.push(`${file.name}: bu dosya türü eklenemez.`);
      else if (file.size > TASK_FILE_MAX_BYTES) problems.push(`${file.name}: 10 MB'tan büyük.`);
      else accepted.push(file);
    }

    setFiles((current) => {
      const room = TASK_ATTACHMENT_MAX - current.length;
      if (accepted.length > room) problems.push(`En fazla ${TASK_ATTACHMENT_MAX} dosya eklenebilir.`);
      return [...current, ...accepted.slice(0, Math.max(0, room))];
    });
    setFileError(problems.length > 0 ? problems.join(" ") : null);
  }

  /** Ctrl+V ile ekran görüntüsü yapıştırma */
  function onPaste(event: ClipboardEvent<HTMLElement>) {
    const images = [...event.clipboardData.files].filter((file) => file.type.startsWith("image/"));
    if (images.length === 0) return;
    event.preventDefault();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    addFiles(
      images.map(
        (file, index) =>
          new File([file], `ekran-goruntusu-${stamp}${index ? `-${index + 1}` : ""}.png`, { type: file.type }),
      ),
    );
  }

  function reset() {
    setTitle("");
    setDescription("");
    setAssignee(null);
    setStartDate("");
    setDueDate("");
    setLabelIds([]);
    setFiles([]);
    setTried(false);
    titleRef.current?.focus();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const again = againRef.current;
    againRef.current = false;
    setTried(true);
    setServerErrors({});
    setError(null);

    if (!title.trim()) return;
    if (startDate && dueDate && startDate > dueDate) {
      setServerErrors({ startDate: "Başlangıç tarihi son tarihten sonra olamaz." });
      return;
    }

    setIsSaving(true);
    try {
      const created = await createTask(project.id, {
        title: title.trim(),
        description: description.trim(),
        status,
        priority,
        assigneeId: assignee?.id ?? null,
        startDate: startDate || null,
        dueDate: dueDate || null,
        labelIds,
        parentId: parent?.id ?? null,
      });

      const failedFiles: string[] = [];
      let latest = created;
      for (const file of files) {
        try {
          latest = await uploadTaskAttachment(created.id, file);
        } catch {
          failedFiles.push(file.name);
        }
      }

      onCreated(latest, failedFiles, again);
      if (again) reset();
    } catch (err) {
      setServerErrors(getFieldErrors(err));
      setError(err instanceof Error ? err.message : "İş paketi oluşturulamadı.");
    } finally {
      setIsSaving(false);
    }
  }

  const fieldClass =
    "w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <SidePanel label={parent ? "Yeni alt iş paketi" : "Yeni iş paketi"} onClose={onClose}>
      <form onSubmit={submit} onPaste={onPaste} noValidate className="flex min-h-full flex-col">
        <div className="border-b border-border px-6 pt-6 pb-4 pr-14">
          <h2 className="text-lg font-semibold">{parent ? "Yeni alt iş paketi" : "Yeni iş paketi"}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            <span className="font-mono">{project.key}</span> · {project.name}
          </p>
          {parent && (
            <p className="mt-1.5 truncate text-sm">
              <span className="text-muted-foreground">Üst iş paketi: </span>
              <span className="font-mono text-xs">{parent.code}</span> · {parent.title}
            </p>
          )}
        </div>

        <div className="flex flex-1 flex-col gap-5 px-6 py-5">
          {error && (
            <p role="alert" className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="task-title" className="text-sm font-medium">
              Başlık <span className="text-destructive">*</span>
            </label>
            <input
              id="task-title"
              ref={titleRef}
              autoFocus
              value={title}
              maxLength={TASK_TITLE_MAX}
              onChange={(event) => setTitle(event.target.value)}
              aria-invalid={Boolean(titleError)}
              placeholder="ör. Giriş sayfasına “Şifremi unuttum” ekle"
              className={cn(fieldClass, "h-10", titleError ? "border-destructive" : "border-input")}
            />
            {titleError && <span className="text-xs text-destructive">{titleError}</span>}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="task-desc" className="text-sm font-medium">
              Açıklama
            </label>
            <textarea
              id="task-desc"
              rows={5}
              value={description}
              maxLength={TASK_DESCRIPTION_MAX}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Yapılacak iş, kabul kriterleri, bağlantılar… (isteğe bağlı)"
              className={cn(fieldClass, "resize-y border-input py-2.5 leading-relaxed")}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Durum</span>
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as TaskStatus)}
                className={cn(fieldClass, "h-10 border-input")}
              >
                {TASK_STATUSES.filter((item) => item.value !== "CANCELLED").map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Başlangıç</span>
              <input
                type="date"
                value={startDate}
                max={dueDate || undefined}
                onChange={(event) => setStartDate(event.target.value)}
                className={cn(fieldClass, "h-10", serverErrors["startDate"] ? "border-destructive" : "border-input")}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Son tarih</span>
              <input
                type="date"
                value={dueDate}
                min={startDate || undefined}
                onChange={(event) => setDueDate(event.target.value)}
                className={cn(fieldClass, "h-10", serverErrors["dueDate"] ? "border-destructive" : "border-input")}
              />
              {serverErrors["dueDate"] && <span className="text-xs text-destructive">{serverErrors["dueDate"]}</span>}
            </label>
            {serverErrors["startDate"] && (
              <span className="text-xs text-destructive sm:col-span-3">{serverErrors["startDate"]}</span>
            )}
          </div>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">Öncelik</legend>
            <div className="flex gap-1 rounded-lg bg-secondary/60 p-1">
              {TASK_PRIORITIES.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={priority === item.value}
                  onClick={() => setPriority(item.value)}
                  className={cn(
                    "h-9 flex-1 rounded-md text-[13px] font-semibold transition-colors",
                    priority === item.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                    priority === item.value && item.value === "URGENT" && "text-red-700 dark:text-red-300",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <span id="task-assignee-label" className="text-sm font-medium">
              Atanan
            </span>
            {assignee ? (
              <div aria-labelledby="task-assignee-label" className="flex items-center gap-2.5 rounded-lg border border-input bg-background py-1.5 pr-1.5 pl-2.5">
                <Avatar person={assignee} size="sm" tone="accent" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{personName(assignee)}</span>
                  {assignee.subtitle && <span className="truncate text-xs text-muted-foreground">{assignee.subtitle}</span>}
                </span>
                <button
                  type="button"
                  onClick={() => setAssignee(null)}
                  aria-label="Seçimi kaldır"
                  className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>
            ) : (
              <PersonPicker
                people={project.members}
                label="İş paketini kime atayacağınızı seçin"
                placeholder="Proje üyelerinden birini yazın…"
                onSelect={(person) => person && setAssignee(person)}
              />
            )}
            {serverErrors["assigneeId"] ? (
              <span className="text-xs text-destructive">{serverErrors["assigneeId"]}</span>
            ) : (
              !assignee && <span className="text-xs text-muted-foreground">Boş bırakılabilir; sonra atanır.</span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Etiketler</span>
              <LabelPicker labels={project.labels} selected={labelIds} onChange={setLabelIds} triggerLabel="Seç" />
            </div>
            {labelIds.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {project.labels
                  .filter((label) => labelIds.includes(label.id))
                  .map((label) => (
                    <LabelChip key={label.id} label={label} />
                  ))}
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">İsteğe bağlı.</span>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Dosya</span>
              <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => fileInputRef.current?.click()}>
                <Paperclip aria-hidden />
                Dosya ekle
              </Button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(event) => {
                if (event.target.files) addFiles(event.target.files);
                event.target.value = "";
              }}
            />
            {files.length === 0 ? (
              <span className="text-xs text-muted-foreground">
                İsteğe bağlı. Ekran görüntüsünü Ctrl+V ile de yapıştırabilirsiniz.
              </span>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {files.map((file, index) => (
                  <li key={`${file.name}-${index}`} className="flex items-center gap-3 rounded-lg border border-border py-1.5 pr-1.5 pl-3">
                    <FileText className="size-4 text-muted-foreground" aria-hidden />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] font-medium">{file.name}</span>
                      <span className="text-xs text-muted-foreground">{formatFileSize(file.size)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setFiles((list) => list.filter((_, i) => i !== index))}
                      aria-label={`${file.name} dosyasını kaldır`}
                      className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {fileError && <span className="text-xs text-destructive">{fileError}</span>}
          </div>
        </div>

        <div className="sticky bottom-0 flex flex-wrap justify-end gap-2.5 border-t border-border bg-card px-6 py-4">
          <Button type="button" variant="outline" className="h-10 px-4" onClick={onClose} disabled={isSaving}>
            Vazgeç
          </Button>
          <Button
            type="submit"
            variant="outline"
            className="h-10 px-4"
            disabled={isSaving}
            onClick={() => {
              againRef.current = true;
            }}
          >
            Kaydet ve yeni iş paketi
          </Button>
          <Button type="submit" className="h-10 px-5 font-semibold" disabled={isSaving}>
            {isSaving ? "Kaydediliyor…" : "İş paketini oluştur"}
          </Button>
        </div>
      </form>
    </SidePanel>
  );
}
