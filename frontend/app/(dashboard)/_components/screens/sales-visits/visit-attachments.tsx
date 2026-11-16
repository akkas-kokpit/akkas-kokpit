"use client";

import { useRef, useState } from "react";
import { CircleAlert, LoaderCircle, Paperclip, X } from "lucide-react";

import {
  validateVisitFile,
  type SalesVisitAttachment,
} from "@/lib/sales-visits";
import { formatFileSize } from "@/lib/work-reports";
import { cn } from "@/lib/utils";

/** Listede gösterilecek dosya: yüklenmiş (url var) ya da kaydedilmeyi bekleyen */
export type FileChipItem = {
  key: string;
  name: string;
  size: number;
  url?: string;
};

/** Gizli dosya seçicisiyle "Dosya ekle" düğmesi */
export function AddFileButton({
  onFiles,
  busy = false,
  disabled = false,
  className,
}: {
  onFiles: (files: File[]) => void;
  busy?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const title = "Teklif, fotoğraf ya da belge ekle (dosya başına en fazla 10 MB)";

  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || busy}
        title={title}
        className={cn(
          "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50",
          className,
        )}
      >
        {busy ? (
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
        ) : (
          <Paperclip className="size-3.5" aria-hidden />
        )}
        {busy ? "Yükleniyor..." : "Dosya ekle"}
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

/**
 * Dosyaları küçük etiketler olarak gösterir; onRemove verilirse kaldırılabilir.
 * layout: "wrap" sığmayınca alt satıra geçer (yanındaki düğmeyle aynı akışta),
 * "row" tek satırda kalır ve yana kayar (formun alt çubuğu büyümesin).
 */
export function FileChips({
  items,
  onRemove,
  removingKey = null,
  layout = "block",
}: {
  items: FileChipItem[];
  onRemove?: (key: string) => void;
  removingKey?: string | null;
  layout?: "block" | "wrap" | "row";
}) {
  if (items.length === 0) return null;
  const isRow = layout === "row";

  return (
    <ul
      aria-label="Dosyalar"
      className={cn(
        layout === "wrap" && "contents",
        layout === "block" && "flex min-w-0 flex-wrap gap-1.5",
        isRow && "flex min-w-0 flex-nowrap gap-1.5",
      )}
    >
      {items.map((item) => (
        <li
          key={item.key}
          className={cn(
            "flex min-w-0 items-center gap-1 rounded-md border bg-background py-0.5 pr-0.5 pl-1.5 text-[11px]",
            isRow ? "shrink-0" : "max-w-full",
            item.url ? "border-border" : "border-dashed border-input",
          )}
          title={item.url ? item.name : `${item.name} (kaydedince yüklenecek)`}
        >
          <Paperclip className="size-3 shrink-0 text-muted-foreground" aria-hidden />
          {item.url ? (
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              className={cn(
                "min-w-0 truncate font-medium hover:underline",
                isRow ? "max-w-[110px]" : "max-w-[160px]",
              )}
            >
              {item.name}
            </a>
          ) : (
            <span
              className={cn(
                "min-w-0 truncate",
                isRow ? "max-w-[110px]" : "max-w-[160px]",
              )}
            >
              {item.name}
            </span>
          )}
          <span className="shrink-0 text-subtle tabular-nums">
            {formatFileSize(item.size)}
          </span>
          {onRemove ? (
            <button
              type="button"
              onClick={() => onRemove(item.key)}
              disabled={removingKey === item.key}
              aria-label={`${item.name} dosyasını kaldır`}
              title="Kaldır"
              className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
            >
              {removingKey === item.key ? (
                <LoaderCircle className="size-3 animate-spin" aria-hidden />
              ) : (
                <X className="size-3" aria-hidden />
              )}
            </button>
          ) : (
            <span className="w-0.5" />
          )}
        </li>
      ))}
    </ul>
  );
}

export function toChipItems(files: SalesVisitAttachment[]): FileChipItem[] {
  return files.map((file) => ({
    key: String(file.id),
    name: file.fileName,
    size: file.size,
    url: file.url,
  }));
}

/**
 * Kartta: ziyaretin dosyaları ve "Dosya ekle".
 * onUpload verilmezse yalnızca liste gösterilir; onDelete verilirse silinebilir.
 */
export function VisitAttachments({
  attachments,
  onUpload,
  onDelete,
  onChanged,
}: {
  attachments: SalesVisitAttachment[];
  onUpload?: (file: File) => Promise<void>;
  onDelete?: (id: number) => Promise<void>;
  /** Yükleme ya da silme bitince (listeyi yenilemek için) */
  onChanged?: () => void | Promise<void>;
}) {
  const [uploadingCount, setUploadingCount] = useState(0);
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function addFiles(files: File[]) {
    if (!onUpload || files.length === 0) return;
    setError(null);
    let changed = false;

    for (const file of files) {
      const problem = validateVisitFile(file);
      if (problem) {
        setError(problem);
        continue;
      }
      setUploadingCount((value) => value + 1);
      try {
        await onUpload(file);
        changed = true;
      } catch (err) {
        setError(
          err instanceof Error ? err.message : `"${file.name}" yüklenemedi.`,
        );
      } finally {
        setUploadingCount((value) => value - 1);
      }
    }

    if (changed) await onChanged?.();
  }

  async function remove(key: string) {
    if (!onDelete) return;
    setError(null);
    setRemovingKey(key);
    try {
      await onDelete(Number(key));
      await onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dosya silinemedi.");
    } finally {
      setRemovingKey(null);
    }
  }

  if (attachments.length === 0 && !onUpload) return null;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <FileChips
          items={toChipItems(attachments)}
          onRemove={onDelete ? (key) => void remove(key) : undefined}
          removingKey={removingKey}
          layout="wrap"
        />
        {onUpload && (
          <AddFileButton
            onFiles={(files) => void addFiles(files)}
            busy={uploadingCount > 0}
            className="h-6 px-1.5 text-[11px]"
          />
        )}
      </div>
      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-[11px] text-warning">
          <CircleAlert className="size-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      )}
    </div>
  );
}
