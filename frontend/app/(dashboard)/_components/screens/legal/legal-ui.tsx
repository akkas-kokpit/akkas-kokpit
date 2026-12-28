"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, Upload } from "lucide-react";

import {
  CASE_STATUS_LABELS,
  DOCUMENT_TYPE_LABELS,
  FOLLOW_STATE_LABELS,
  LEGAL_FILE_ACCEPT,
  RISK_LABELS,
  clientKey,
  legalFileProblem,
  type LegalCaseStatus,
  type LegalCompany,
  type LegalDocumentType,
  type LegalFollowState,
  type LegalRisk,
} from "@/lib/legal";
import { cn } from "@/lib/utils";

import { Badge, buttonClass, inputClass, primaryButtonClass } from "@/app/(dashboard)/_components/assets/asset-ui";
import { readableError, type Notice, type NotifyFn } from "@/app/(dashboard)/_components/screens/isg-tracking/isg-tracking-ui";

/* Hukuk Takip ekranlarında ortak kullanılan parçalar. Genel olanlar İSG Takip'ten gelir. */

export {
  DUE_ROW_CLASS,
  DueDate,
  EmptyRow,
  Field,
  NoticeBar,
  StatusBadge,
  dateLabel,
  iconButtonClass,
  nullable,
  readableError,
  tdClass,
  thClass,
  worstStatus,
  type NotifyFn,
} from "@/app/(dashboard)/_components/screens/isg-tracking/isg-tracking-ui";

const NOTICE_DURATION = 4000;

/** Sayfa üstü bildirim; başarı mesajı kendiliğinden kapanır */
export function useNotice(): { notice: Notice | null; notify: NotifyFn; clear: () => void } {
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeId = useRef(0);
  const notify = useCallback<NotifyFn>((kind, text) => {
    setNotice({ id: ++noticeId.current, kind, text });
  }, []);
  const clear = useCallback(() => setNotice(null), []);

  useEffect(() => {
    if (notice?.kind !== "success") return;
    const timer = window.setTimeout(clear, NOTICE_DURATION);
    return () => window.clearTimeout(timer);
  }, [notice, clear]);

  return { notice, notify, clear };
}

const STATUS_CLASS: Record<LegalCaseStatus, string> = {
  PREPARATION: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  PENDING: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  DECIDED: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  APPEAL: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300",
  CASSATION: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300",
  FINALIZED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  CLOSED: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
};

export function CaseStatusBadge({ status }: { status: LegalCaseStatus }) {
  return <Badge className={STATUS_CLASS[status]}>{CASE_STATUS_LABELS[status]}</Badge>;
}

const RISK_CLASS: Record<LegalRisk, string> = {
  LOW: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  MEDIUM: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  HIGH: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};

/** Pasife düşmüş dosyanın satırı ve etiketi */
export const PASSIVE_ROW_CLASS =
  "bg-zinc-300/80 text-zinc-600 hover:bg-zinc-300 dark:bg-zinc-700/70 dark:text-zinc-300 dark:hover:bg-zinc-700";

export function PassiveBadge() {
  return <Badge className="bg-zinc-500 text-white">Pasif</Badge>;
}

export function FollowStateBadge({ state }: { state: LegalFollowState }) {
  return (
    <Badge className="bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300">
      {FOLLOW_STATE_LABELS[state]}
    </Badge>
  );
}

/** Dosyanın sahibi seçilirken: grup firmaları ve dosyası takip edilen müşteriler */
export function OwnerOptions({ companies, clients }: { companies: LegalCompany[]; clients: string[] }) {
  return (
    <>
      <optgroup label="Firmalarımız">
        {companies.map((company) => (
          <option key={company.id} value={company.id}>
            {company.name}
          </option>
        ))}
      </optgroup>
      {clients.length > 0 && (
        <optgroup label="Müşterilerimiz">
          {clients.map((name) => (
            <option key={name} value={clientKey(name)}>
              {name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

export function RiskBadge({ risk }: { risk: LegalRisk }) {
  return <Badge className={RISK_CLASS[risk]}>{RISK_LABELS[risk]} risk</Badge>;
}

/** Pencerelerin alt düğmeleri */
export function SubmitButtons({ busy, label, onClose }: { busy: boolean; label: string; onClose: () => void }) {
  return (
    <>
      <button type="button" className={buttonClass} disabled={busy} onClick={onClose}>
        Vazgeç
      </button>
      <button type="submit" className={primaryButtonClass} disabled={busy}>
        {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {label}
      </button>
    </>
  );
}

/** { A: "a" } etiketlerinden <option> listesi */
export function LabelOptions({ labels }: { labels: Record<string, string> }) {
  return Object.entries(labels).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));
}

/* -------------------------- Ayrıntı sayfası parçaları -------------------------- */

export function Info({ label, value, sub }: { label: string; value: string | null; sub?: string | null | false }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words font-medium">{value ?? "—"}</dd>
      {sub && <dd className="text-xs text-muted-foreground">{sub}</dd>}
    </div>
  );
}

export function Panel({
  title,
  action,
  empty,
  footer,
  className,
  children,
}: {
  title: string;
  action?: ReactNode;
  /** Kayıt yoksa gösterilecek yazı */
  empty: string | false;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("rounded-xl border border-border bg-card", className)}>
      <div className="flex min-h-13 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {empty ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="max-h-96 divide-y divide-border overflow-y-auto">{children}</ul>
      )}
      {footer && <div className="border-t border-border bg-secondary/30 px-4 py-2.5">{footer}</div>}
    </section>
  );
}

export function Row({ actions, children }: { actions?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-2 px-4 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">{children}</div>
      {actions}
    </li>
  );
}

/** Belge türü seçilir, dosya seçilince hemen yüklenir */
export function DocumentUpload<T>({
  upload,
  onUploaded,
  onError,
  initialType = "PETITION",
}: {
  upload: (type: LegalDocumentType, file: File) => Promise<T>;
  onUploaded: (item: T) => void;
  onError: (message: string) => void;
  initialType?: LegalDocumentType;
}) {
  const [type, setType] = useState<LegalDocumentType>(initialType);
  const [busy, setBusy] = useState(false);

  async function pick(file: File | undefined) {
    if (!file) return;
    const problem = legalFileProblem(file);
    if (problem) return onError(problem);
    setBusy(true);
    try {
      onUploaded(await upload(type, file));
    } catch (error) {
      onError(readableError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="Belge türü"
        className={cn(inputClass, "h-8 w-40")}
        value={type}
        disabled={busy}
        onChange={(e) => setType(e.target.value as LegalDocumentType)}
      >
        <LabelOptions labels={DOCUMENT_TYPE_LABELS} />
      </select>
      <label className={cn(buttonClass, "h-8 cursor-pointer", busy && "pointer-events-none opacity-60")}>
        {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Upload className="size-3.5" aria-hidden />}
        Yükle
        <input
          type="file"
          className="sr-only"
          accept={LEGAL_FILE_ACCEPT}
          disabled={busy}
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
    </div>
  );
}
