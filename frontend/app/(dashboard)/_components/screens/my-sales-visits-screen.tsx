"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Pencil,
  Plus,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  deleteVisit,
  fetchMyDay,
  formatClock,
  formatDayLabel,
  shiftDate,
  submitDay,
  todayIstanbul,
  type MyDay,
  type SalesVisit,
} from "@/lib/sales-visits";
import { cn } from "@/lib/utils";

import { ContactLine } from "./sales-visits/contact-line";
import { ServiceChips } from "./sales-visits/service-chips";
import { VisitFormPanel } from "./sales-visits/visit-form-panel";

type Panel = { mode: "create" } | { mode: "edit"; visitId: number } | null;

export function MySalesVisitsScreen() {
  const [today] = useState(todayIstanbul);
  const [date, setDate] = useState(today);
  const [day, setDay] = useState<MyDay | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [isSending, setIsSending] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    { kind: "send" } | { kind: "delete"; visit: SalesVisit } | null
  >(null);

  const load = useCallback(async () => {
    try {
      setDay(await fetchMyDay(date));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ziyaretler yüklenemedi.");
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

  function changeDate(next: string) {
    if (next > today) return;
    setDate(next);
    setDay(null);
    setIsLoading(true);
    setPanel(null);
    setNotice(null);
    setError(null);
  }

  function openPanel(next: Panel) {
    setNotice(null);
    setError(null);
    setPanel(next);
  }

  async function handleDone(message: string) {
    setNotice(message);
    setPanel(null);
    await load();
  }

  async function handleDelete(visit: SalesVisit) {
    setNotice(null);
    setError(null);
    setDeletingId(visit.id);

    try {
      await deleteVisit(visit.id);
      if (panel?.mode === "edit" && panel.visitId === visit.id) setPanel(null);
      setNotice(`${visit.firmName} ziyareti silindi.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ziyaret silinemedi.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleSend() {
    setNotice(null);
    setError(null);
    setIsSending(true);

    try {
      setDay(await submitDay(date));
      setPanel(null);
      setNotice("Günlük ziyaret raporun gönderildi.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rapor gönderilemedi.");
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight">
            Müşteri Ziyaret Raporum
          </h1>
          <p className="text-sm text-muted-foreground">
            {formatDayLabel(date)}
            {!isLoading && ` · ${visits.length} ziyaret`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex h-10 items-center rounded-lg border border-border bg-popover">
            <button
              type="button"
              onClick={() => changeDate(shiftDate(date, -1))}
              aria-label="Önceki gün"
              className="flex size-10 items-center justify-center text-muted-foreground hover:text-foreground"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => changeDate(today)}
              disabled={isToday}
              className="min-w-[72px] px-1 text-sm font-medium disabled:cursor-default"
            >
              {isToday ? "Bugün" : "Bugüne dön"}
            </button>
            <button
              type="button"
              onClick={() => changeDate(shiftDate(date, 1))}
              disabled={isToday}
              aria-label="Sonraki gün"
              className="flex size-10 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>

          {isDraft && (
            <Button
              onClick={() => openPanel({ mode: "create" })}
              className="h-10 gap-2"
            >
              <Plus className="size-4" aria-hidden />
              Ziyaret ekle
            </Button>
          )}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-border bg-card px-4 py-3 text-sm"
        >
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Bildirimi kapat"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Uyarıyı kapat"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {day && (
        <section
          aria-label="Rapor durumu"
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3",
            isDraft
              ? "border-warning-border bg-warning-muted"
              : "border-emerald-200 bg-emerald-50",
          )}
        >
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span
              className={cn(
                "rounded-md px-2 py-0.5 text-xs font-semibold",
                isDraft
                  ? "bg-warning/10 text-warning"
                  : "bg-emerald-100 text-emerald-800",
              )}
            >
              {isDraft ? "Taslak" : "Gönderildi"}
            </span>
            <span className={isDraft ? "text-warning" : "text-emerald-900"}>
              {isDraft
                ? visits.length === 0
                  ? "Bu gün için henüz ziyaret eklemedin."
                  : "Ziyaretlerin henüz gönderilmedi. Gün sonunda raporu gönder."
                : `Rapor ${day.submittedAt ? formatClock(day.submittedAt) : ""} saatinde gönderildi.`}
            </span>
          </div>
          {isDraft && (
            <Button
              variant="outline"
              onClick={() => setConfirmAction({ kind: "send" })}
              disabled={visits.length === 0 || isSending}
              className="h-10 gap-2"
            >
              <Send className="size-4" aria-hidden />
              {isSending ? "Gönderiliyor..." : "Günü kapat ve gönder"}
            </Button>
          )}
        </section>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <section
          aria-label="Ziyaretler"
          className="flex min-w-0 flex-[999_1_560px] flex-col gap-3"
        >
          {isLoading ? (
            <p className="rounded-xl border border-border bg-card px-5 py-10 text-center text-sm text-muted-foreground">
              Ziyaretler yükleniyor...
            </p>
          ) : visits.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-input bg-card px-5 py-10 text-center">
              <p className="text-sm text-muted-foreground">
                Bu gün için kayıtlı ziyaret yok.
              </p>
              {isDraft && !panel && (
                <Button
                  variant="outline"
                  onClick={() => openPanel({ mode: "create" })}
                  className="h-10 gap-2"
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
                onEdit={() => openPanel({ mode: "edit", visitId: visit.id })}
                onDelete={() => setConfirmAction({ kind: "delete", visit })}
              />
            ))
          )}
        </section>

        {panel && (
          <aside className="order-first min-w-0 flex-[1_1_360px] lg:order-none">
            <VisitFormPanel
              key={panel.mode === "edit" ? panel.visitId : "create"}
              date={date}
              visit={selected ?? null}
              onCancel={() => setPanel(null)}
              onDone={handleDone}
            />
          </aside>
        )}
      </div>
      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.kind === "delete"
            ? "Ziyaret silinsin mi?"
            : "Rapor gönderilsin mi?"
        }
        description={
          confirmAction?.kind === "delete"
            ? `${confirmAction.visit.firmName} ziyareti kalıcı olarak silinecek.`
            : `${visits.length} ziyaret yöneticine gönderilecek. Gönderdikten sonra bu günün ziyaretlerini değiştiremezsin.`
        }
        confirmLabel={confirmAction?.kind === "delete" ? "Sil" : "Gönder"}
        destructive={confirmAction?.kind === "delete"}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          const action = confirmAction;
          setConfirmAction(null);
          if (action?.kind === "delete") void handleDelete(action.visit);
          if (action?.kind === "send") void handleSend();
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
}

function VisitCard({
  visit,
  isSelected,
  canEdit,
  isDeleting,
  onEdit,
  onDelete,
}: VisitCardProps) {
  const meta = [
    visit.contactName,
    visit.contactTitle,
    visit.employeeCount !== null ? `${visit.employeeCount} çalışan` : null,
  ].filter(Boolean);

  return (
    <article
      className={cn(
        "flex flex-col gap-4 rounded-xl border bg-card p-5",
        isSelected ? "border-ring" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3.5">
          <span className="mt-0.5 rounded-md bg-secondary px-2 py-0.5 font-mono text-[13px] font-medium">
            {formatClock(visit.visitedAt)}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="text-base font-semibold">{visit.firmName}</h2>
            <p className="text-sm text-muted-foreground">{meta.join(" · ")}</p>
          </div>
        </div>

        {canEdit && (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon-lg"
              onClick={onEdit}
              aria-label={`${visit.firmName} ziyaretini düzenle`}
            >
              <Pencil aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon-lg"
              onClick={onDelete}
              disabled={isDeleting}
              aria-label={`${visit.firmName} ziyaretini sil`}
            >
              <Trash2 aria-hidden />
            </Button>
          </div>
        )}
      </div>

      <ContactLine visit={visit} />

      {(visit.notes || visit.potentialJobs) && (
        <div className="grid gap-4 border-t border-secondary pt-4 sm:grid-cols-2">
          <TextBlock title="Ziyaret notları" text={visit.notes} />
          <TextBlock title="Çıkabilecek işler" text={visit.potentialJobs} />
        </div>
      )}

      <ServiceChips services={visit.services} />
    </article>
  );
}

function TextBlock({ title, text }: { title: string; text: string | null }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold text-subtle">{title}</h3>
      <p className="text-sm leading-relaxed whitespace-pre-line">
        {text ?? "—"}
      </p>
    </div>
  );
}
