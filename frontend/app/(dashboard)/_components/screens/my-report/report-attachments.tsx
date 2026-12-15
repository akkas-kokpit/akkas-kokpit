"use client";

import { useRef, useState } from "react";
import {
  CircleAlert,
  Download,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  Paperclip,
  X,
} from "lucide-react";

import {
  ATTACHMENT_MAX_COUNT,
  fileExtension,
  formatFileSize,
  validateAttachment,
  type ReportAttachment,
} from "@/lib/work-reports";
import { cn } from "@/lib/utils";

const SPREADSHEET_EXTENSIONS = new Set(["xls", "xlsx", "csv"]);
const ARCHIVE_EXTENSIONS = new Set(["zip", "rar", "7z"]);

function iconFor(attachment: ReportAttachment) {
  const extension = fileExtension(attachment.fileName);

  if (attachment.mimeType.startsWith("image/")) return FileImage;
  if (SPREADSHEET_EXTENSIONS.has(extension)) return FileSpreadsheet;
  if (ARCHIVE_EXTENSIONS.has(extension)) return FileArchive;
  return FileText;
}

const chipButtonClass =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 sm:size-6";

/**
 * Dosyaları sırayla yükler, kurala uymayanları atlar ve hatayı tutar.
 * "Dosya ekle" düğmesi ve sürükle-bırak aynı yerden yükler.
 */
export function useAttachmentUploader(
  currentCount: number,
  onUpload: (file: File) => Promise<void>,
  onUploadLink?: (url: string) => Promise<void>,
) {
  const [uploadingCount, setUploadingCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function addFiles(files: File[]) {
    if (files.length === 0) return;

    setError(null);
    let count = currentCount;

    for (const file of files) {
      const problem = validateAttachment(file, count);

      if (problem) {
        setError(problem);
        continue;
      }

      setUploadingCount((value) => value + 1);

      try {
        await onUpload(file);
        count += 1;
      } catch (err) {
        setError(
          err instanceof Error ? err.message : `"${file.name}" yüklenemedi.`,
        );
      } finally {
        setUploadingCount((value) => value - 1);
      }
    }
  }

  /**
   * Yapıştırılan link resimse dosya olarak eklenir. Resim değilse (sıradan
   * bir site linki) sessizce geçilir; link metinde kalır.
   */
  async function addLink(url: string) {
    if (!onUploadLink || currentCount >= ATTACHMENT_MAX_COUNT) return;

    setError(null);
    setUploadingCount((value) => value + 1);

    try {
      await onUploadLink(url);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== "NOT_AN_IMAGE") {
        setError(err instanceof Error ? err.message : "Resim eklenemedi.");
      }
    } finally {
      setUploadingCount((value) => value - 1);
    }
  }

  return { addFiles, addLink, uploadingCount, error };
}

/** Editörün araç çubuğundaki "Dosya ekle" düğmesi */
export function AttachButton({
  onFiles,
  busy = false,
  disabled = false,
}: {
  onFiles: (files: File[]) => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const label = disabled
    ? `En fazla ${ATTACHMENT_MAX_COUNT} dosya eklenebilir`
    : "Dosya ekle";

  return (
    <>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => inputRef.current?.click()}
        disabled={disabled || busy}
        aria-label={label}
        title={label}
        className="inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 sm:h-9 sm:min-w-9"
      >
        {busy ? (
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
        ) : (
          <Paperclip className="size-4" aria-hidden />
        )}
        <span className="hidden sm:inline">
          {busy ? "Yükleniyor..." : "Dosya ekle"}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        tabIndex={-1}
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          onFiles(files);
        }}
      />
    </>
  );
}

interface ReportAttachmentsProps {
  attachments: ReportAttachment[];
  /** Verilirse dosyalar silinebilir; verilmezse yalnızca açılır/indirilir. */
  onDelete?: (id: number) => Promise<void>;
  uploadingCount?: number;
  error?: string | null;
}

/** Dosyaları küçük etiketler halinde listeler. */
export function ReportAttachments({
  attachments,
  onDelete,
  uploadingCount = 0,
  error = null,
}: ReportAttachmentsProps) {
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const editable = Boolean(onDelete);
  const shownError = error ?? deleteError;

  async function handleDelete(id: number) {
    if (!onDelete) return;

    setDeleteError(null);
    setDeletingId(id);

    try {
      await onDelete(id);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Dosya silinemedi.");
    } finally {
      setDeletingId(null);
    }
  }

  if (attachments.length === 0 && uploadingCount === 0 && !shownError) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2">
      {!editable && attachments.length > 0 && (
        <span className="flex items-center gap-2 text-sm font-medium">
          <Paperclip className="size-4" aria-hidden />
          Ekler
          <span className="font-normal text-subtle">
            ({attachments.length})
          </span>
        </span>
      )}

      {(attachments.length > 0 || uploadingCount > 0) && (
        <ul aria-label="Ekler" className="flex flex-wrap gap-2">
          {attachments.map((attachment) => {
            const Icon = iconFor(attachment);
            const isDeleting = deletingId === attachment.id;

            return (
              <li
                key={attachment.id}
                className="flex max-w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-background py-1 pr-1 pl-2.5 text-sm"
              >
                <Icon
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden
                />
                <a
                  href={attachment.url}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 max-w-[180px] truncate hover:underline sm:max-w-[240px]"
                >
                  {attachment.fileName}
                </a>
                <span className="shrink-0 text-xs text-subtle tabular-nums">
                  {formatFileSize(attachment.size)}
                </span>

                {editable ? (
                  <button
                    type="button"
                    onClick={() => void handleDelete(attachment.id)}
                    disabled={isDeleting}
                    aria-label={`${attachment.fileName} dosyasını kaldır`}
                    title="Kaldır"
                    className={chipButtonClass}
                  >
                    {isDeleting ? (
                      <LoaderCircle
                        className="size-3.5 animate-spin"
                        aria-hidden
                      />
                    ) : (
                      <X className="size-3.5" aria-hidden />
                    )}
                  </button>
                ) : (
                  <a
                    href={attachment.url}
                    download={attachment.fileName}
                    aria-label={`${attachment.fileName} dosyasını indir`}
                    title="İndir"
                    className={chipButtonClass}
                  >
                    <Download className="size-3.5" aria-hidden />
                  </a>
                )}
              </li>
            );
          })}

          {uploadingCount > 0 && (
            <li className="flex items-center gap-2 rounded-lg border border-dashed border-border px-2.5 py-1.5 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden />
              {uploadingCount} dosya yükleniyor...
            </li>
          )}
        </ul>
      )}

      {shownError && (
        <div
          role="alert"
          className={cn(
            "flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning",
          )}
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{shownError}</span>
        </div>
      )}
    </div>
  );
}