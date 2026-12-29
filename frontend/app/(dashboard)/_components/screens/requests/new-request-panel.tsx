"use client";

import { useRef, useState, type ClipboardEvent } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, FileText, Paperclip, Trash2, X } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { getFieldErrors } from "@/lib/api";
import {
  createRequest,
  formatFileSize,
  personName,
  REQUEST_ATTACHMENT_MAX,
  REQUEST_BODY_MAX,
  REQUEST_FILE_MAX_BYTES,
  REQUEST_PRIORITIES,
  REQUEST_TITLE_MAX,
  uploadRequestAttachment,
  type RequestDetail,
  type RequestPerson,
  type RequestPriority,
} from "@/lib/requests";
import { cn } from "@/lib/utils";

import { Avatar, PersonPicker } from "./request-ui";

/** Sunucunun da engellediği, program gibi çalışabilen dosya türleri */
const BLOCKED_EXTENSIONS = new Set([
  "exe", "msi", "msp", "bat", "cmd", "com", "scr", "pif", "cpl", "ps1", "psm1",
  "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta", "jar", "lnk", "reg", "dll",
  "sys", "inf", "gadget", "application", "sh", "app", "apk",
]);

type Result = { request: RequestDetail; failedFiles: string[] };

/**
 * Yeni talep (sağdan açılan panel): kime, başlık, açıklama, aciliyet, dosya.
 * Kişi seçilmezse talep "Talepleri yönet" yetkisi olanlara düşer.
 */
export function NewRequestPanel({
  people,
  onClose,
  onCreated,
}: {
  people: RequestPerson[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const user = useSessionUser();

  const [assignee, setAssignee] = useState<RequestPerson | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<RequestPriority>("NORMAL");
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const titleError =
    serverErrors["title"] ?? (tried && !title.trim() ? "Başlık zorunludur." : null);
  const descriptionError =
    serverErrors["description"] ?? (tried && !description.trim() ? "Açıklama zorunludur." : null);

  function addFiles(list: FileList | File[]) {
    const problems: string[] = [];
    const accepted: File[] = [];

    for (const file of list) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      if (BLOCKED_EXTENSIONS.has(ext)) problems.push(`${file.name}: bu dosya türü eklenemez.`);
      else if (file.size > REQUEST_FILE_MAX_BYTES) problems.push(`${file.name}: 10 MB'tan büyük.`);
      else accepted.push(file);
    }

    setFiles((current) => {
      const room = REQUEST_ATTACHMENT_MAX - current.length;
      if (accepted.length > room) problems.push(`En fazla ${REQUEST_ATTACHMENT_MAX} dosya eklenebilir.`);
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
          new File([file], `ekran-goruntusu-${stamp}${index ? `-${index + 1}` : ""}.png`, {
            type: file.type,
          }),
      ),
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    setServerErrors({});
    setError(null);

    if (!title.trim() || !description.trim()) return;

    setIsSaving(true);
    try {
      const created = await createRequest({
        title: title.trim(),
        description: description.trim(),
        priority,
        assigneeId: assignee?.id ?? null,
      });

      const failedFiles: string[] = [];
      for (const file of files) {
        try {
          await uploadRequestAttachment(created.id, file);
        } catch {
          failedFiles.push(file.name);
        }
      }

      setResult({ request: created, failedFiles });
      onCreated();
    } catch (err) {
      setServerErrors(getFieldErrors(err));
      setError(err instanceof Error ? err.message : "Talep gönderilemedi.");
    } finally {
      setIsSaving(false);
    }
  }

  function startOver() {
    setResult(null);
    setAssignee(null);
    setTitle("");
    setDescription("");
    setPriority("NORMAL");
    setFiles([]);
    setTried(false);
  }

  const fieldClass =
    "w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <SidePanel label="Yeni talep" onClose={onClose} zoom={0.75}>
      {result ? (
        <div className="flex flex-col items-center gap-4 px-6 py-14 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
            <CircleCheck className="size-7" aria-hidden />
          </span>
          <h2 className="text-xl font-semibold">Talebiniz gönderildi</h2>
          <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
            Talep numaranız <strong className="font-mono text-foreground">{result.request.number}</strong>.{" "}
            {result.request.assignee
              ? `${personName(result.request.assignee)} kişisine iletildi.`
              : "Talepleri yöneten kişilere iletildi; doğru kişiye yönlendirilecek."}{" "}
            Gelişmeler e-postayla bildirilir.
          </p>

          {result.failedFiles.length > 0 && (
            <p className="flex max-w-sm items-start gap-2 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-left text-sm text-warning">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              Şu dosyalar yüklenemedi: {result.failedFiles.join(", ")}. Talep sayfasından tekrar ekleyebilirsiniz.
            </p>
          )}

          <div className="mt-2 flex flex-wrap justify-center gap-2.5">
            <Button variant="outline" className="h-10 px-4" onClick={startOver}>
              Yeni talep aç
            </Button>
            <Link
              href={`/talepler/${result.request.id}`}
              className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/80"
            >
              Talebi görüntüle
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} onPaste={onPaste} noValidate className="flex min-h-full flex-col">
          <div className="border-b border-border px-6 pt-6 pb-4 pr-14">
            <h2 className="text-lg font-semibold">Yeni talep</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Bilgisayar, yazılım, bir sayfada düzenleme ya da başka bir ihtiyaç.
            </p>
          </div>

          <div className="flex flex-1 flex-col gap-5 px-6 py-5">
            {error && (
              <p role="alert" className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                {error}
              </p>
            )}

            {/* Kime */}
            <div className="flex flex-col gap-1.5">
              <span id="req-to-label" className="text-sm font-medium">
                Kime
              </span>
              {assignee ? (
                <div aria-labelledby="req-to-label" className="flex items-center gap-2.5 rounded-lg border border-input bg-background py-1.5 pr-1.5 pl-2.5">
                  <Avatar person={assignee} size="sm" tone="accent" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">{personName(assignee)}</span>
                    {assignee.subtitle && (
                      <span className="truncate text-xs text-muted-foreground">{assignee.subtitle}</span>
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
              ) : (
                <PersonPicker
                  people={people}
                  excludeIds={[user.id]}
                  label="Talebi kime göndereceğinizi seçin"
                  placeholder="İsim yazın…"
                  onSelect={(person) => person && setAssignee(person)}
                />
              )}
              {serverErrors["assigneeId"] ? (
                <span className="text-xs text-destructive">{serverErrors["assigneeId"]}</span>
              ) : (
                !assignee && (
                  <span className="text-xs text-muted-foreground">
                    Kimin ilgileneceğini bilmiyorsanız boş bırakın; talebiniz doğru kişiye yönlendirilir.
                  </span>
                )
              )}
            </div>

            {/* Başlık */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="req-title" className="text-sm font-medium">
                Başlık <span className="text-destructive">*</span>
              </label>
              <input
                id="req-title"
                value={title}
                maxLength={REQUEST_TITLE_MAX}
                onChange={(event) => setTitle(event.target.value)}
                aria-invalid={Boolean(titleError)}
                placeholder="ör. Yeni dizüstü bilgisayar"
                className={cn(fieldClass, "h-10", titleError ? "border-destructive" : "border-input")}
              />
              {titleError && <span className="text-xs text-destructive">{titleError}</span>}
            </div>

            {/* Açıklama */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="req-desc" className="text-sm font-medium">
                Açıklama <span className="text-destructive">*</span>
              </label>
              <textarea
                id="req-desc"
                rows={6}
                value={description}
                maxLength={REQUEST_BODY_MAX}
                onChange={(event) => setDescription(event.target.value)}
                aria-invalid={Boolean(descriptionError)}
                placeholder="Ne istiyorsunuz ve neden gerekli? Bir sayfayla ilgiliyse hangi sayfa olduğunu yazın."
                className={cn(fieldClass, "resize-y py-2.5 leading-relaxed", descriptionError ? "border-destructive" : "border-input")}
              />
              {descriptionError && <span className="text-xs text-destructive">{descriptionError}</span>}
            </div>

            {/* Aciliyet */}
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">Aciliyet</legend>
              <div className="flex gap-1 rounded-lg bg-secondary/60 p-1">
                {REQUEST_PRIORITIES.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={priority === item.value}
                    onClick={() => setPriority(item.value)}
                    className={cn(
                      "flex h-12 flex-1 flex-col items-center justify-center rounded-md transition-colors",
                      priority === item.value
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span className={cn("text-[13px] font-semibold", priority === item.value && item.value === "HIGH" && "text-red-700 dark:text-red-300")}>
                      {item.label}
                    </span>
                    <span className="text-[11px]">{item.hint}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            {/* Dosyalar */}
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

          <div className="sticky bottom-0 flex justify-end gap-2.5 border-t border-border bg-card px-6 py-4">
            <Button type="button" variant="outline" className="h-10 px-4" onClick={onClose} disabled={isSaving}>
              Vazgeç
            </Button>
            <Button type="submit" className="h-10 px-5 font-semibold" disabled={isSaving}>
              {isSaving ? "Gönderiliyor…" : "Talebi gönder"}
            </Button>
          </div>
        </form>
      )}
    </SidePanel>
  );
}
