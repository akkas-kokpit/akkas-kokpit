import { useEffect, useRef } from "react";
import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  FileDown,
  Trash2,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import type { CheckupData } from "@/lib/checkups";
import { CHECKUP_SECTIONS, getSectionProgress } from "@/lib/checkup-completion";
import { cn } from "@/lib/utils";

import type { Completion } from "./checkup-defaults";

// ===============================================================
// Üst başlık + doluluk çubuğu
// ===============================================================

export function CheckupHeader({
  title,
  completion,
  onBack,
}: {
  title: string;
  completion: Completion;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={onBack}
          className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Firma listesi
        </button>
        <h1 className="text-[26px] font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">Firma Bilgi Formu</p>
      </div>

      <div className="flex w-full max-w-[320px] flex-col gap-2">
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="font-medium">Form doluluğu</span>
          <span className="tabular-nums text-muted-foreground">
            {completion.answered}/{completion.total} soru · %{completion.percent}
          </span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-secondary"
          role="progressbar"
          aria-valuenow={completion.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Form doluluğu"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-300"
            style={{ width: `${completion.percent}%` }}
          />
        </div>
      </div>
    </div>
  );
}

// ===============================================================
// Sol menü (bölümler)
// ===============================================================

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function CheckupSidebar({
  values,
  percent,
  isDirty,
  activeSection,
}: {
  values: CheckupData;
  percent: number;
  isDirty: boolean;
  activeSection: string;
}) {
  return (
    <nav
      aria-label="Form bölümleri"
      className="sticky top-28 hidden max-h-[calc(100vh-13rem)] w-[230px] shrink-0 flex-col gap-1 overflow-y-auto rounded-xl border border-border bg-card p-2 lg:flex"
    >
      <div className="mb-1 flex flex-col gap-2 border-b border-border px-3 pb-3 pt-2">
        <span className="truncate text-sm font-semibold" title={values.companyName || undefined}>
          {values.companyName.trim() || "Yeni firma"}
        </span>
        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary" aria-hidden>
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className="text-xs tabular-nums text-muted-foreground">%{percent}</span>
        </div>
        {isDirty && (
          <span className="text-xs text-muted-foreground">Kaydedilmemiş değişiklikler var</span>
        )}
      </div>

      {CHECKUP_SECTIONS.map((section) => {
        const isQuality = section.id === "bolum-kalite";
        const progress = getSectionProgress(values, section.fields);
        const isComplete = !isQuality && progress.answered === progress.total;
        const isActive = activeSection === section.id;

        return (
          <button
            key={section.id}
            type="button"
            onClick={() => scrollToSection(section.id)}
            aria-current={isActive ? "true" : undefined}
            className={cn(
              "flex min-h-10 items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] transition-colors",
              isActive
                ? "bg-accent font-medium text-accent-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <span>{section.title}</span>
            {isComplete ? (
              <CircleCheck className="size-4 shrink-0 text-primary" aria-label="Tamamlandı" />
            ) : (
              <span className="shrink-0 text-xs tabular-nums text-subtle">
                {isQuality
                  ? `${values.qualityCertificates.length} belge`
                  : `${progress.answered}/${progress.total}`}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

// ===============================================================
// Alt bar (sil / durum / kaydet)
// ===============================================================

export function CheckupFooter({
  showDelete,
  isDeleting,
  isSaving,
  isDirty,
  savedAt,
  isExportingPdf,
  onDelete,
  onDownloadPdf,
  onBack,
}: {
  showDelete: boolean;
  isDeleting: boolean;
  isSaving: boolean;
  isDirty: boolean;
  savedAt: Date | null;
  isExportingPdf: boolean;
  onDelete: () => void;
  onDownloadPdf: () => void;
  onBack: () => void;
}) {
  return (
    <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-3 border-t border-border bg-background/95 px-1 py-4 backdrop-blur">
      {showDelete && (
        <Button
          type="button"
          variant="outline"
          onClick={onDelete}
          disabled={isDeleting || isSaving}
          className="h-10 gap-2 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
        >
          <Trash2 className="size-4" aria-hidden />
          {isDeleting ? "Siliniyor..." : "Firmayı sil"}
        </Button>
      )}

      <div
        role="status"
        aria-live="polite"
        className="flex min-w-[180px] flex-1 items-center justify-end gap-2 text-sm"
      >
        {isSaving ? (
          <span className="text-muted-foreground">Kaydediliyor...</span>
        ) : isDirty ? (
          <span className="flex items-center gap-2 text-muted-foreground">
            <span className="size-2 rounded-full bg-amber-500" aria-hidden />
            Kaydedilmemiş değişiklikler var
          </span>
        ) : savedAt ? (
          <span className="flex items-center gap-1.5 font-medium text-green-700">
            <CircleCheck className="size-4" aria-hidden />
            Kaydedildi ·{" "}
            {savedAt.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}
          </span>
        ) : null}
      </div>

      <Button
        type="button"
        variant="outline"
        onClick={onDownloadPdf}
        disabled={isExportingPdf}
        className="h-10 gap-2"
      >
        <FileDown className="size-4" aria-hidden />
        {isExportingPdf ? "Hazırlanıyor..." : "PDF indir"}
      </Button>
      <Button type="button" variant="outline" onClick={onBack} className="h-10">
        Listeye dön
      </Button>
      <Button type="submit" disabled={isSaving} className="h-10 min-w-[120px]">
        {isSaving ? "Kaydediliyor..." : "Kaydet"}
      </Button>
    </div>
  );
}

// ===============================================================
// Uyarı kutusu ve bildirim
// ===============================================================

export function FormAlert({ message, onClose }: { message: string; onClose: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="flex-1">{message}</span>
      <button type="button" onClick={onClose} aria-label="Uyarıyı kapat">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/** Sağ üstte çıkan, birkaç saniye sonra kendiliğinden kapanan bildirim */
export function SaveToast({
  message,
  onClose,
  duration = 4000,
}: {
  message: string;
  onClose: () => void;
  duration?: number;
}) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const timer = window.setTimeout(() => onCloseRef.current(), duration);
    return () => window.clearTimeout(timer);
  }, [message, duration]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-6 top-24 z-50 flex max-w-[calc(100%-48px)] items-start gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800 shadow-lg"
    >
      <CircleCheck className="mt-0.5 size-5 shrink-0 text-green-600" aria-hidden />
      <span className="flex-1 font-medium">{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Bildirimi kapat"
        className="text-green-700 hover:text-green-900"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}