"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Loader2,
  Pencil,
  Plus,
  Send,
  Trash2,
} from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { SidePanel } from "@/components/side-panel";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  deleteVisit,
  deleteVisitAttachment,
  fetchMyDay,
  formatClock,
  formatDayLabel,
  shiftDate,
  submitDay,
  todayIstanbul,
  uploadVisitAttachment,
  type MyDay,
  type SalesVisit,
} from "@/lib/sales-visits";
import { cn } from "@/lib/utils";

import { ContactLine } from "./sales-visits/contact-line";
import { MeetingTypeBadge } from "./sales-visits/meeting-type-badge";
import { ServiceChips } from "./sales-visits/service-chips";
import { VisitAttachments } from "./sales-visits/visit-attachments";
import { VisitFormPanel } from "./sales-visits/visit-form-panel";

type Panel = { mode: "create" } | { mode: "edit"; visitId: number } | null;

export function MySalesVisitsScreen() {
  const [today] = useState(todayIstanbul);
  const [date, setDate] = useState(today);
  const [day, setDay] = useState<MyDay | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [isSending, setIsSending] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { kind: "send" }
    | { kind: "delete"; visit: SalesVisit }
    | { kind: "discard" }
    | null
  >(null);
  /** Açık formda kaydedilmemiş değişiklik var mı */
  const [isFormDirty, setIsFormDirty] = useState(false);
  const { toasts, showToast, dismissToast } = useToasts();

  const load = useCallback(async () => {
    try {
      setDay(await fetchMyDay(date));
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Ziyaretler yüklenemedi.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [date]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const visits = day?.visits ?? [];
  const isDraft = day?.status === "DRAFT";
  const isToday = date === today;

  const selected =
    panel?.mode === "edit"
      ? visits.find((visit) => visit.id === panel.visitId)
      : undefined;

  function closePanel() {
    setPanel(null);
    setIsFormDirty(false);
  }

  /** Kaydedilmemiş değişiklik varsa önce sorar */
  function requestClosePanel() {
    if (isFormDirty) setConfirmAction({ kind: "discard" });
    else closePanel();
  }

  function changeDate(next: string) {
    if (next > today) return;
    setDate(next);
    setDay(null);
    setIsLoading(true);
    closePanel();
    setLoadError(null);
  }

  async function handleDone(message: string) {
    showToast({ kind: "success", title: message });
    closePanel();
    await load();
  }

  async function handleDelete(visit: SalesVisit) {
    setDeletingId(visit.id);

    try {
      await deleteVisit(visit.id);
      if (panel?.mode === "edit" && panel.visitId === visit.id) closePanel();
      showToast({
        kind: "success",
        title: `${visit.firmName} ziyareti silindi.`,
      });
      await load();
    } catch (err) {
      showToast({
        kind: "error",
        title: "Ziyaret silinemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeletingId(null);
    }
  }

  async function handleSend() {
    setIsSending(true);

    try {
      setDay(await submitDay(date));
      closePanel();
      showToast({
        kind: "success",
        title: "Günlük ziyaret raporun gönderildi.",
      });
    } catch (err) {
      showToast({
        kind: "error",
        title: "Rapor gönderilemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Başlık: dar ekranda düğmeler alta iner ve tam genişlik olur */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-4 sm:px-6">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Müşteri Ziyaret Raporum
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            {formatDayLabel(date)}
            {!isLoading && ` · ${visits.length} ziyaret`}
            {day && !isDraft && (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                Gönderildi
              </span>
            )}
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div
            role="group"
            aria-label="Gün seç"
            className="flex h-9 flex-1 items-center justify-between rounded-lg border border-border bg-popover p-0.5 sm:flex-none"
          >
            <button
              type="button"
              onClick={() => changeDate(shiftDate(date, -1))}
              aria-label="Önceki gün"
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => changeDate(today)}
              disabled={isToday}
              className={cn(
                "h-8 min-w-[84px] flex-1 rounded-md px-2 text-[13px] transition-colors sm:flex-none",
                isToday
                  ? "bg-accent font-medium text-accent-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {isToday ? "Bugün" : "Bugüne dön"}
            </button>
            <button
              type="button"
              onClick={() => changeDate(shiftDate(date, 1))}
              disabled={isToday}
              aria-label="Sonraki gün"
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>

          {isDraft && (
            <Button
              onClick={() => setPanel({ mode: "create" })}
              className="h-9 flex-1 gap-2 sm:flex-none"
            >
              <Plus className="size-4" aria-hidden />
              Ziyaret ekle
            </Button>
          )}
        </div>
      </header>

      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {loadError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{loadError}</span>
        </div>
      )}

      {/* Rapor durumu */}
      {day && isDraft && (
        <section
          aria-label="Rapor durumu"
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2",
            isDraft
              ? "border-warning-border bg-warning-muted"
              : "border-emerald-500/30 bg-emerald-500/10",
          )}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2.5 text-xs">
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                isDraft
                  ? "bg-warning/10 text-warning"
                  : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
              )}
            >
              {isDraft ? "Taslak" : "Gönderildi"}
            </span>
            <span
              className={
                isDraft
                  ? "text-warning"
                  : "text-emerald-700 dark:text-emerald-400"
              }
            >
              {isDraft
                ? visits.length === 0
                  ? "Bu gün için henüz ziyaret eklemedin."
                  : "Ziyaretlerin henüz gönderilmedi. Gün sonunda raporu gönder."
                : null}
            </span>
          </div>
          {isDraft && (
            <Button
              variant="outline"
              onClick={() => setConfirmAction({ kind: "send" })}
              disabled={visits.length === 0 || isSending}
              className="h-8 w-full gap-2 text-xs sm:w-auto"
            >
              {isSending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Send className="size-4" aria-hidden />
              )}
              {isSending ? "Gönderiliyor…" : "Günü kapat ve gönder"}
            </Button>
          )}
        </section>
      )}

      <section aria-label="Ziyaretler" className="flex min-w-0 flex-col gap-2">
        {isLoading ? (
          <div
            role="status"
            className="rounded-xl border border-border bg-card px-5 py-10 text-center text-sm text-muted-foreground"
          >
            <Loader2 className="mx-auto mb-2 size-5 animate-spin" aria-hidden />
            Ziyaretler yükleniyor…
          </div>
        ) : visits.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-input bg-card px-5 py-10 text-center">
            <p className="text-sm text-muted-foreground">
              Bu gün için kayıtlı ziyaret yok.
            </p>
            {isDraft && !panel && (
              <Button
                variant="outline"
                onClick={() => setPanel({ mode: "create" })}
                className="h-9 gap-2"
              >
                <Plus className="size-4" aria-hidden />
                İlk ziyareti ekle
              </Button>
            )}
          </div>
        ) : (
          visits.map((visit) => (
            <VisitCard
              key={visit.id}
              visit={visit}
              isSelected={selected?.id === visit.id}
              canEdit={isDraft}
              isDeleting={deletingId === visit.id}
              onEdit={() => setPanel({ mode: "edit", visitId: visit.id })}
              onDelete={() => setConfirmAction({ kind: "delete", visit })}
              onFilesChanged={load}
            />
          ))
        )}
      </section>

      {panel && (
        <SidePanel
          size="lg"
          label={panel.mode === "edit" ? "Ziyareti düzenle" : "Yeni ziyaret"}
          onClose={requestClosePanel}
        >
          <VisitFormPanel
            key={panel.mode === "edit" ? panel.visitId : "create"}
            date={date}
            visit={selected ?? null}
            onCancel={requestClosePanel}
            onDone={handleDone}
            onDirtyChange={setIsFormDirty}
          />
        </SidePanel>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.kind === "delete"
            ? "Ziyaret silinsin mi?"
            : confirmAction?.kind === "discard"
              ? "Kaydedilmemiş değişiklikler var"
              : "Rapor gönderilsin mi?"
        }
        description={
          confirmAction?.kind === "delete"
            ? `${confirmAction.visit.firmName} ziyareti kalıcı olarak silinecek.`
            : confirmAction?.kind === "discard"
              ? "Bu formda kaydetmediğin bilgiler var. Çıkarsan yazdıkların kaybolacak."
              : `${visits.length} ziyaret yöneticine gönderilecek. Gönderdikten sonra bu günün ziyaretlerini değiştiremezsin.`
        }
        confirmLabel={
          confirmAction?.kind === "delete"
            ? "Sil"
            : confirmAction?.kind === "discard"
              ? "Kaydetmeden çık"
              : "Gönder"
        }
        cancelLabel={
          confirmAction?.kind === "discard" ? "Forma dön" : undefined
        }
        destructive={
          confirmAction?.kind === "delete" || confirmAction?.kind === "discard"
        }
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          const action = confirmAction;
          setConfirmAction(null);
          if (action?.kind === "delete") void handleDelete(action.visit);
          if (action?.kind === "send") void handleSend();
          if (action?.kind === "discard") closePanel();
        }}
      />
    </div>
  );
}

interface VisitCardProps {
  visit: SalesVisit;
  isSelected: boolean;
  canEdit: boolean;
  isDeleting: boolean;
  onEdit: () => void;
  onDelete: () => void;
  /** Dosya eklenince / silinince listeyi yenilemek için */
  onFilesChanged: () => void | Promise<void>;
}

function VisitCard({
  visit,
  isSelected,
  canEdit,
  isDeleting,
  onEdit,
  onDelete,
  onFilesChanged,
}: VisitCardProps) {
  const meta = [
    visit.contactName,
    visit.contactTitle,
    visit.employeeCount !== null ? `${visit.employeeCount} çalışan` : null,
  ].filter(Boolean);
  const hasText = Boolean(visit.notes || visit.potentialJobs);
  const [isExpanded, setIsExpanded] = useState(false);
  const detailsId = `visit-details-${visit.id}`;

  return (
    <article
      className={cn(
        "overflow-hidden rounded-xl border bg-card transition-colors",
        isSelected ? "border-ring ring-1 ring-ring" : "border-border",
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-border px-3 py-2 sm:px-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="shrink-0 rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums">
            {formatClock(visit.visitedAt)}
          </span>
          <MeetingTypeBadge meetingType={visit.meetingType} />
          <div className="flex min-w-0 basis-full flex-col sm:flex-1 sm:basis-auto">
            <h2 className="truncate text-[13px] font-medium">
              {visit.firmName}
            </h2>
            {meta.length > 0 && (
              <p className="truncate text-[11px] text-subtle">
                {meta.join(" · ")}
              </p>
            )}
          </div>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => setIsExpanded((v) => !v)}
            aria-expanded={isExpanded}
            aria-controls={detailsId}
          >
            {isExpanded ? "Daralt" : "Ayrıntılar"}
            <ChevronDown
              className={cn(
                "size-3.5 transition-transform",
                isExpanded && "rotate-180",
              )}
              aria-hidden
            />
          </Button>
          {canEdit && (
            <>
              <Button
                variant="ghost"
                className="size-7 p-0"
                onClick={onEdit}
                aria-label={`${visit.firmName} ziyaretini düzenle`}
              >
                <Pencil className="size-3.5" aria-hidden />
              </Button>
              <Button
                variant="ghost"
                className="size-7 p-0 text-muted-foreground hover:text-destructive"
                onClick={onDelete}
                disabled={isDeleting}
                aria-label={`${visit.firmName} ziyaretini sil`}
              >
                {isDeleting ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                ) : (
                  <Trash2 className="size-3.5" aria-hidden />
                )}
              </Button>
            </>
          )}
        </div>
      </header>

      <div id={detailsId} className="flex flex-col gap-2 px-3 py-2 text-xs sm:px-4">
        {isExpanded && <ContactLine visit={visit} />}

        {hasText && (
          <div
            className={cn(
              "grid gap-2 sm:grid-cols-2",
              !isExpanded && "cursor-pointer",
            )}
            onClick={!isExpanded ? () => setIsExpanded(true) : undefined}
          >
            <TextBlock
              title="Ziyaret notları"
              text={visit.notes}
              clamped={!isExpanded}
            />
            <TextBlock
              title="Çıkabilecek işler"
              text={visit.potentialJobs}
              clamped={!isExpanded}
            />
          </div>
        )}

        <ServiceChips
          services={visit.services}
          otherService={visit.otherService}
        />

        {/* Dosya her zaman eklenebilir (teklif sonradan hazırlanabilir); silme yalnızca taslakta */}
        <VisitAttachments
          attachments={visit.attachments ?? []}
          onUpload={async (file) => {
            await uploadVisitAttachment(visit.id, file);
          }}
          onDelete={
            canEdit
              ? async (id) => {
                  await deleteVisitAttachment(id);
                }
              : undefined
          }
          onChanged={onFilesChanged}
        />
      </div>
    </article>
  );
}

function TextBlock({
  title,
  text,
  clamped = false,
}: {
  title: string;
  text: string | null;
  clamped?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md bg-secondary/40 px-2.5 py-1.5">
      <h3 className="text-[11px] font-medium text-subtle">{title}</h3>
      <p
        className={cn(
          "break-words text-xs leading-normal",
          clamped ? "line-clamp-1" : "whitespace-pre-line",
        )}
      >
        {text || "—"}
      </p>
    </div>
  );
}
