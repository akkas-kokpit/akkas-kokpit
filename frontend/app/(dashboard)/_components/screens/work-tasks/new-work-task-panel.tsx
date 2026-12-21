"use client";

import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { CircleAlert, FileText, Paperclip, Trash2, X } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { getFieldErrors } from "@/lib/api";
import {
  TASK_ATTACHMENT_MAX,
  TASK_DESCRIPTION_MAX,
  TASK_FILE_MAX_BYTES,
  TASK_PRIORITIES,
  TASK_TITLE_MAX,
  type TaskPriority,
} from "@/lib/projects";
import { formatFileSize, personName } from "@/lib/requests";
import { cn } from "@/lib/utils";
import {
  createWorkTask,
  fetchWorkTaskAssignees,
  uploadWorkTaskAttachment,
  type WorkTaskAssigneeOption,
  type WorkTaskDetail,
} from "@/lib/work-tasks";

import { Avatar, PersonPicker } from "../projects/project-ui";

/** Sunucunun da engellediği, program gibi çalışabilen dosya türleri */
const BLOCKED_EXTENSIONS = new Set([
  "exe", "msi", "msp", "bat", "cmd", "com", "scr", "pif", "cpl", "ps1", "psm1",
  "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta", "jar", "lnk", "reg", "dll",
  "sys", "inf", "gadget", "application", "sh", "app", "apk",
]);

/** Kişi seçicide unvanın yerine ekip adları görünür */
function withTeams(person: WorkTaskAssigneeOption) {
  return { ...person, subtitle: person.teams.length > 0 ? person.teams.join(", ") : person.subtitle };
}

/**
 * Yeni görev (sağdan açılan panel). Ekip yöneticisi yalnız kendi ekiplerinin
 * üyelerini, "Bütün görevleri yönet" izni olan herkesi seçebilir; liste
 * sunucudan bu kurala göre gelir.
 */
export function NewWorkTaskPanel({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (task: WorkTaskDetail, failedFiles: string[], again: boolean) => void;
}) {
  const [people, setPeople] = useState<WorkTaskAssigneeOption[] | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("NORMAL");
  const [assignee, setAssignee] = useState<WorkTaskAssigneeOption | null>(null);
  const [dueDate, setDueDate] = useState("");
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

  useEffect(() => {
    fetchWorkTaskAssignees()
      .then(setPeople)
      .catch((err) => setError(err instanceof Error ? err.message : "Kişiler yüklenemedi."));
  }, []);

  const titleError = serverErrors["title"] ?? (tried && !title.trim() ? "Başlık zorunludur." : null);
  const assigneeError = serverErrors["assigneeId"] ?? (tried && !assignee ? "Görevi kime atayacağınızı seçin." : null);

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

  /** "Kaydet ve yeni görev": aynı kişiye arka arkaya görev girmek için kişi kalır */
  function reset() {
    setTitle("");
    setDescription("");
    setDueDate("");
    setPriority("NORMAL");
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

    if (!title.trim() || !assignee) return;

    setIsSaving(true);
    try {
      const created = await createWorkTask({
        title: title.trim(),
        description: description.trim(),
        priority,
        assigneeId: assignee.id,
        dueDate: dueDate || null,
      });

      const failedFiles: string[] = [];
      let latest = created;
      for (const file of files) {
        try {
          latest = await uploadWorkTaskAttachment(created.id, file);
        } catch {
          failedFiles.push(file.name);
        }
      }

      onCreated(latest, failedFiles, again);
      if (again) reset();
    } catch (err) {
      setServerErrors(getFieldErrors(err));
      setError(err instanceof Error ? err.message : "Görev oluşturulamadı.");
    } finally {
      setIsSaving(false);
    }
  }

  const fieldClass =
    "w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <SidePanel label="Yeni görev" onClose={onClose}>
      <form onSubmit={submit} onPaste={onPaste} noValidate className="flex min-h-full flex-col">
        <div className="border-b border-border px-6 pt-6 pb-4 pr-14">
          <h2 className="text-lg font-semibold">Yeni görev</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Görev atadığınız kişiye e-postayla bildirilir.</p>
        </div>

        <div className="flex flex-1 flex-col gap-5 px-6 py-5">
          {error && (
            <p role="alert" className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}

          <div className="flex flex-col gap-1.5">
            <span id="work-task-assignee-label" className="text-sm font-medium">
              Kime <span className="text-destructive">*</span>
            </span>
            {assignee ? (
              <div aria-labelledby="work-task-assignee-label" className="flex items-center gap-2.5 rounded-lg border border-input bg-background py-1.5 pr-1.5 pl-2.5">
                <Avatar person={assignee} size="sm" tone="accent" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{personName(assignee)}</span>
                  {assignee.teams.length > 0 && (
                    <span className="truncate text-xs text-muted-foreground">{assignee.teams.join(", ")}</span>
                  )}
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
            ) : people === null ? (
              <p className="text-sm text-muted-foreground">Kişiler yükleniyor…</p>
            ) : people.length === 0 ? (
              <p className="text-sm text-muted-foreground">Görev atayabileceğiniz kişi yok: yönettiğiniz ekiplerde üye bulunmuyor.</p>
            ) : (
              <PersonPicker
                people={people.map(withTeams)}
                label="Görevi kime atayacağınızı seçin"
                placeholder="Ad yazın…"
                onSelect={(person) => {
                  const found = person && people.find((item) => item.id === person.id);
                  if (found) setAssignee(found);
                }}
              />
            )}
            {assigneeError && <span className="text-xs text-destructive">{assigneeError}</span>}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="work-task-title" className="text-sm font-medium">
              Başlık <span className="text-destructive">*</span>
            </label>
            <input
              id="work-task-title"
              ref={titleRef}
              value={title}
              maxLength={TASK_TITLE_MAX}
              onChange={(event) => setTitle(event.target.value)}
              aria-invalid={Boolean(titleError)}
              placeholder="ör. Aralık teklif listesini güncelle"
              className={cn(fieldClass, "h-10", titleError ? "border-destructive" : "border-input")}
            />
            {titleError && <span className="text-xs text-destructive">{titleError}</span>}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="work-task-desc" className="text-sm font-medium">
              Açıklama
            </label>
            <textarea
              id="work-task-desc"
              rows={5}
              value={description}
              maxLength={TASK_DESCRIPTION_MAX}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Yapılacak iş, beklenen sonuç… (isteğe bağlı)"
              className={cn(fieldClass, "resize-y border-input py-2.5 leading-relaxed")}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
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
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Son tarih</span>
              <input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className={cn(fieldClass, "h-10", serverErrors["dueDate"] ? "border-destructive" : "border-input")}
              />
              {serverErrors["dueDate"] && <span className="text-xs text-destructive">{serverErrors["dueDate"]}</span>}
            </label>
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
            Kaydet ve yeni görev
          </Button>
          <Button type="submit" className="h-10 px-5 font-semibold" disabled={isSaving}>
            {isSaving ? "Kaydediliyor…" : "Görevi ata"}
          </Button>
        </div>
      </form>
    </SidePanel>
  );
}
