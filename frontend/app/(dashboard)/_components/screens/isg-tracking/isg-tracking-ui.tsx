"use client";

import { useState, type ReactNode } from "react";
import { CircleAlert, CircleCheck, FileText, Loader2, Upload, X } from "lucide-react";

import {
  ISG_FILE_ACCEPT,
  ISG_FILE_MAX_SIZE,
  dueHint,
  openIsgFile,
  uploadIsgFile,
  type DueStatus,
  type IsgFileInfo,
  type IsgFileKind,
} from "@/lib/isg-tracking";
import { cn } from "@/lib/utils";

import { dateLabel, readableError } from "@/app/(dashboard)/_components/assets/asset-ui";

/* İSG Takip ekranında ortak kullanılan küçük parçalar. */

export { dateLabel, readableError };

export type Notice = { id: number; kind: "success" | "error"; text: string };

export type NotifyFn = (kind: Notice["kind"], text: string) => void;

/* ------------------------------ Durum rozeti ------------------------------ */

const DUE_BADGE_CLASS: Record<DueStatus, string> = {
  NONE: "bg-secondary text-muted-foreground",
  OK: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  SOON: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  OVERDUE: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};

/** Satır arka planı: geçmişse kırmızı, yaklaşıyorsa sarı */
export const DUE_ROW_CLASS: Record<DueStatus, string> = {
  NONE: "",
  OK: "",
  SOON: "bg-amber-50/70 dark:bg-amber-950/20",
  OVERDUE: "bg-red-50/70 dark:bg-red-950/20",
};

export function worstStatus(...statuses: DueStatus[]): DueStatus {
  if (statuses.includes("OVERDUE")) return "OVERDUE";
  if (statuses.includes("SOON")) return "SOON";
  return statuses.includes("OK") ? "OK" : "NONE";
}

export function StatusBadge({ status, children }: { status: DueStatus; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
        DUE_BADGE_CLASS[status],
      )}
    >
      {children}
    </span>
  );
}

const DEFAULT_DUE_LABELS: Record<DueStatus, string> = {
  NONE: "Süresiz",
  OK: "Geçerli",
  SOON: "Yaklaşıyor",
  OVERDUE: "Süresi geçti",
};

/** Tarih + durum rozeti + kalan gün: bitiş / sonraki tarih sütunları için */
export function DueDate({
  value,
  status,
  emptyText = "—",
  labels = DEFAULT_DUE_LABELS,
}: {
  value: string | null;
  status: DueStatus;
  emptyText?: string;
  labels?: Partial<Record<DueStatus, string>>;
}) {
  if (!value) return <span className="text-sm text-muted-foreground">{emptyText}</span>;
  const label = labels[status] ?? DEFAULT_DUE_LABELS[status];
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="text-sm tabular-nums">{dateLabel(value)}</span>
      <span className="flex flex-wrap items-center gap-1.5">
        <StatusBadge status={status}>{label}</StatusBadge>
        {status !== "OK" && <span className="text-xs text-muted-foreground">{dueHint(value)}</span>}
      </span>
    </div>
  );
}

/* --------------------------------- Dosya --------------------------------- */

/** Dosya seçimini kontrol eder; uygunsa null döner */
export function fileProblem(file: File): string | null {
  if (!/\.(pdf|jpe?g|png)$/i.test(file.name)) return "Yalnızca PDF, JPG ve PNG dosyaları yüklenebilir.";
  if (file.size > ISG_FILE_MAX_SIZE) return "Dosya 10 MB'tan büyük olamaz.";
  return null;
}

/**
 * Kayda bağlı dosya: varsa açma bağlantısı, yetkisi olana yükle / değiştir.
 * Yükleme bitince onUploaded ile liste yenilenir.
 */
export function FileCell({
  kind,
  id,
  file,
  canManage,
  emptyText = "Yok",
  uploadLabel = "Yükle",
  notify,
  onUploaded,
}: {
  kind: IsgFileKind;
  id: number;
  file: IsgFileInfo | null;
  canManage: boolean;
  emptyText?: string;
  uploadLabel?: string;
  notify: NotifyFn;
  onUploaded: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function upload(selected: File | undefined) {
    if (!selected) return;
    const problem = fileProblem(selected);
    if (problem) {
      notify("error", problem);
      return;
    }
    setBusy(true);
    try {
      await uploadIsgFile(kind, id, selected);
      notify("success", file ? "Dosya değiştirildi." : "Dosya yüklendi.");
      onUploaded();
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {file ? (
        <button
          type="button"
          title={file.fileName}
          onClick={() => openIsgFile(kind, id, file.fileName).catch((e) => notify("error", readableError(e)))}
          className="inline-flex max-w-44 items-center gap-1 truncate text-sm font-medium text-primary hover:underline"
        >
          <FileText className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{file.fileName}</span>
        </button>
      ) : (
        <span className="text-sm text-muted-foreground">{emptyText}</span>
      )}
      {canManage && (
        <label
          title={file ? "Dosyayı değiştir" : uploadLabel}
          className={cn(
            "inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-border bg-background px-2 text-xs font-medium hover:bg-secondary",
            busy && "pointer-events-none opacity-60",
          )}
        >
          {busy ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <Upload className="size-3" aria-hidden />}
          {file ? "Değiştir" : uploadLabel}
          <input
            type="file"
            className="sr-only"
            accept={ISG_FILE_ACCEPT}
            disabled={busy}
            onChange={(e) => {
              void upload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      )}
    </div>
  );
}

/** Form içinde dosya seçimi (kayıt kaydedildikten sonra yüklenir) */
export function FilePicker({
  label,
  file,
  existing,
  disabled,
  onChange,
}: {
  label: string;
  file: File | null;
  existing?: IsgFileInfo | null;
  disabled?: boolean;
  onChange: (file: File | null) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <label
          className={cn(
            "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium hover:bg-secondary",
            disabled && "pointer-events-none opacity-60",
          )}
        >
          <Upload className="size-3.5" aria-hidden />
          {file || existing ? "Başka dosya seç" : "Dosya seç"}
          <input
            type="file"
            className="sr-only"
            accept={ISG_FILE_ACCEPT}
            disabled={disabled}
            onChange={(e) => {
              onChange(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
        </label>
        {file ? (
          <span className="inline-flex items-center gap-1 text-sm">
            <span className="max-w-56 truncate">{file.name}</span>
            <button
              type="button"
              aria-label="Seçilen dosyayı kaldır"
              onClick={() => onChange(null)}
              className="rounded p-0.5 text-muted-foreground hover:bg-secondary"
            >
              <X className="size-3.5" />
            </button>
          </span>
        ) : existing ? (
          <span className="max-w-56 truncate text-sm text-muted-foreground">Mevcut: {existing.fileName}</span>
        ) : (
          <span className="text-xs text-muted-foreground">PDF, JPG ya da PNG, en fazla 10 MB</span>
        )}
      </div>
    </div>
  );
}

/* ------------------------------- Bildirim ------------------------------- */

export function NoticeBar({ notice, onClose }: { notice: Notice | null; onClose: () => void }) {
  if (!notice) return null;
  const isError = notice.kind === "error";
  return (
    <div
      role={isError ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
        isError
          ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
      )}
    >
      {isError ? (
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      ) : (
        <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
      )}
      <span className="flex-1">{notice.text}</span>
      <button type="button" aria-label="Kapat" onClick={onClose} className="rounded p-0.5 hover:bg-black/5">
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/* ------------------------------ Form alanları ------------------------------ */

export function Field({
  label,
  required,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  required?: boolean;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("flex flex-col gap-1.5 text-sm font-medium", className)}>
      <span>
        {label}
        {required && <span className="text-destructive"> *</span>}
      </span>
      {children}
      {error ? (
        <span className="text-xs font-normal text-destructive">{error}</span>
      ) : hint ? (
        <span className="text-xs font-normal text-muted-foreground">{hint}</span>
      ) : null}
    </label>
  );
}

/** Boş metni null'a çevirir */
export function nullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** Tablo boşken / yüklenirken */
export function EmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-muted-foreground">
        {children}
      </td>
    </tr>
  );
}

export const thClass =
  "whitespace-nowrap px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground";
export const tdClass = "px-3 py-2.5 align-top";
export const iconButtonClass =
  "inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50";
