"use client";

import { Check, CircleAlert } from "lucide-react";

import { OFFER_STATUS_LABELS, OFFER_STATUS_STYLES, type OfferStatus } from "@/lib/offers";
import { cn } from "@/lib/utils";

/** Teklif durumu rozeti */
export function OfferStatusBadge({ status, className }: { status: OfferStatus; className?: string }) {
  const style = OFFER_STATUS_STYLES[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold",
        style.badge,
        className,
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", style.dot)} />
      {OFFER_STATUS_LABELS[status]}
    </span>
  );
}

/** Kırmızı hata kutusu */
export function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      {children}
    </p>
  );
}

/** Form alanlarının ortak görünümü */
export const fieldClass =
  "w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Etiket + alan + hata/açıklama */
export function Field({
  id,
  label,
  required,
  error,
  hint,
  children,
}: {
  id: string;
  label: React.ReactNode;
  required?: boolean;
  error?: string | null;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label} {required && <span className="text-destructive">*</span>}
      </label>
      {children}
      {error ? (
        <span className="text-xs text-destructive">{error}</span>
      ) : (
        hint && <span className="text-xs text-muted-foreground">{hint}</span>
      )}
    </div>
  );
}

/** Seçim kartının sağ üstündeki işaret: seçiliyse dolu, değilse boş daire */
export function SelectedMark({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute top-2.5 right-2.5 flex size-5 items-center justify-center rounded-full border-2",
        selected ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background",
      )}
    >
      {selected && <Check className="size-3" strokeWidth={3} />}
    </span>
  );
}
