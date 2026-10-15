"use client";

import { useId, useState, type ChangeEvent, type DragEvent } from "react";
import {
  CircleAlert,
  Download,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  Paperclip,
  Trash2,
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

const iconButtonClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 sm:size-9";

interface ReportAttachmentsProps {
  attachments: ReportAttachment[];
  editable?: boolean;
  onUpload?: (file: File) => Promise<void>;
  onDelete?: (id: number) => Promise<void>;
}

export function ReportAttachments({
  attachments,
  editable = false,
  onUpload,
  onDelete,
}: ReportAttachmentsProps) {
  const inputId = useId();
  const [uploadingCount, setUploadingCount] = useState(0);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isFull = attachments.length >= ATTACHMENT_MAX_COUNT;

  async function addFiles(files: File[]) {
    if (!onUpload || files.length === 0) return;

    setError(null);
    let count = attachments.length;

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

  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void addFiles(files);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (!isFull) void addFiles(Array.from(event.dataTransfer.files));
  }

  async function handleDelete(id: number) {
    if (!onDelete) return;

    setError(null);
    setDeletingId(id);

    try {
      await onDelete(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dosya silinemedi.");
    } finally {
      setDeletingId(null);
    }
  }

  if (!editable && attachments.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-2 text-sm font-medium">
        <Paperclip className="size-4" aria-hidden />
        Ekler
        {attachments.length > 0 && (
          <span className="font-normal text-subtle">
            ({attachments.length})
          </span>
        )}
      </span>

      {attachments.length > 0 && (
        <ul className="flex flex-col gap-2">
          {attachments.map((attachment) => {
            const Icon = iconFor(attachment);
            const isDeleting = deletingId === attachment.id;

            return (
              <li
                key={attachment.id}
                className="flex items-center gap-3 rounded-xl border border-border bg-background px-3 py-1.5 sm:py-2"
              >
                <Icon
                  className="size-5 shrink-0 text-muted-foreground"
                  aria-hidden
                />
                <a
                  href={attachment.url}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 flex-1 truncate text-sm hover:underline"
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
                    className={iconButtonClass}
                  >
                    {isDeleting ? (
                      <LoaderCircle
                        className="size-4 animate-spin"
                        aria-hidden
                      />
                    ) : (
                      <Trash2 className="size-4" aria-hidden />
                    )}
                  </button>
                ) : (
                  <a
                    href={attachment.url}
                    download={attachment.fileName}
                    aria-label={`${attachment.fileName} dosyasını indir`}
                    title="İndir"
                    className={iconButtonClass}
                  >
                    <Download className="size-4" aria-hidden />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editable && !isFull && (
        <label
          htmlFor={inputId}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={cn(
            "flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed border-input px-4 py-5 text-center text-sm text-muted-foreground transition-colors hover:border-ring hover:text-foreground has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring",
            isDragging && "border-ring bg-secondary/40 text-foreground",
          )}
        >
          <input
            id={inputId}
            type="file"
            multiple
            onChange={handleInput}
            className="sr-only"
          />
          {uploadingCount > 0 ? (
            <span className="flex items-center gap-2">
              <LoaderCircle className="size-4 animate-spin" aria-hidden />
              Yükleniyor...
            </span>
          ) : (
            <span>
              <span className="hidden sm:inline">
                Dosyaları buraya sürükle ya da{" "}
              </span>
              <span className="font-medium text-foreground underline underline-offset-4">
                <span className="sm:hidden">Dosya seç</span>
                <span className="hidden sm:inline">bilgisayardan seç</span>
              </span>
            </span>
          )}
          <span className="text-xs text-subtle">
            Her tür dosya (program dosyaları hariç) · dosya başına en fazla 10
            MB · en fazla {ATTACHMENT_MAX_COUNT} dosya
          </span>
        </label>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}