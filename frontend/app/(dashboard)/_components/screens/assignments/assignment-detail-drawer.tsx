"use client";

import { useEffect, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { UserPlus } from "lucide-react";
import {
  Hourglass,
  KeyRound,
  Pencil,
  Plus,
  Tag,
  Undo2,
  User,
  UserCheck,
  Users,
  X,
} from "lucide-react";

import {
  END_REASON_LABELS,
  formatShort,
  fullName,
  statusOf,
  type Assignment,
  type AssignmentStatus,
} from "@/lib/assignments";
import { cn } from "@/lib/utils";

import { PlateBadge } from "./plate-badge";
import { NoteHistoryButton } from "../note-history-dialog";
import { formatPhone } from "@/lib/phone";

const STATUS_STYLES: Record<
  AssignmentStatus,
  { label: string; className: string }
> = {
  ACTIVE: {
    label: "Devam ediyor",
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300",
  },
  UPCOMING: {
    label: "Planlandı",
    className:
      "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300",
  },
  ENDED: {
    label: "Bitti",
    className: "border-border bg-muted text-muted-foreground",
  },
};

const dateTimeFormatter = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Istanbul",
});

/** "17 Eki 2026 13:45" */
function formatLong(value: string) {
  return dateTimeFormatter.format(new Date(value));
}

/** "4 sa 15 dk", "2 gün 3 sa" */
function formatDuration(ms: number) {
  const totalMinutes = Math.max(0, Math.round(ms / 60_000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  const parts = [
    days > 0 && `${days} gün`,
    hours > 0 && `${hours} sa`,
    days === 0 && minutes > 0 && `${minutes} dk`,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(" ") : "1 dk'dan az";
}

function durationLabel(assignment: Assignment, now: Date) {
  const start = Date.parse(assignment.startedAt);
  if (assignment.endedAt) {
    return formatDuration(Date.parse(assignment.endedAt) - start);
  }
  if (start > now.getTime()) return "Süresiz";
  return `${formatDuration(now.getTime() - start)} (sürüyor)`;
}

type Step = {
  key: string;
  title: string;
  detail: string;
  done: boolean;
  tone: "accent" | "success" | "muted";
  Icon: ComponentType<{ className?: string }>;
};

function buildSteps(assignment: Assignment, now: Date): Step[] {
  const status = statusOf(assignment, now);
  const started = status !== "UPCOMING";
  const ended = status === "ENDED";

  const steps: Step[] = [
    {
      key: "created",
      title: "Atama oluşturuldu",
      detail: `${formatLong(assignment.createdAt)} · ${fullName(assignment.assignedBy)}`,
      done: true,
      tone: "accent",
      Icon: Plus,
    },
    {
      key: "start",
      title: started ? "Teslim edildi" : "Teslim edilecek",
      detail: formatLong(assignment.startedAt),
      done: started,
      tone: "success",
      Icon: KeyRound,
    },
  ];

  if (assignment.endedAt) {
    steps.push({
      key: "end",
      title: ended
        ? assignment.endReason
          ? END_REASON_LABELS[assignment.endReason]
          : "İade edildi"
        : "İade edilecek",
      detail: `${formatLong(assignment.endedAt)}${ended && assignment.endedBy ? ` · ${fullName(assignment.endedBy)}` : ""
        }`,
      done: ended,
      tone: "muted",
      Icon: Undo2,
    });
  } else {
    steps.push({
      key: "end",
      title: "Süresiz",
      detail: "Başka birine verilene kadar bu kişide kalır",
      done: false,
      tone: "muted",
      Icon: Undo2,
    });
  }

  return steps;
}

const TONE_CLASSES: Record<Step["tone"], string> = {
  accent: "bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-300",
  success:
    "bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300",
  muted: "bg-muted text-muted-foreground",
};

function Field({
  icon: Icon,
  label,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden />
        {label}
      </span>
      <div className="min-w-0 text-sm">{children}</div>
    </div>
  );
}

interface AssignmentDetailDrawerProps {
  assignment: Assignment;
  now: Date;
  /** Geçmiş gün: işlem butonları gizlenir */
  readOnly: boolean;
  onClose: () => void;
  onEdit: (assignment: Assignment) => void;
  onRequestEnd: (assignment: Assignment) => void;
  onRequestCancel: (assignment: Assignment) => void;
}

/** Atamanın detayı: sağdan açılan panel */
export function AssignmentDetailDrawer({
  assignment,
  now,
  readOnly,
  onClose,
  onEdit,
  onRequestEnd,
  onRequestCancel,
}: AssignmentDetailDrawerProps) {
  // Escape ile kapanır
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const status = statusOf(assignment, now);
  const statusStyle = STATUS_STYLES[status];
  const isTemporary = assignment.kind === "TEMPORARY";
  const isFixed = assignment.vehicle.usageType === "FIXED";
  /** Sabit aracın asıl sahibi: geri alma seçenekleri düzenleme formunda */
  const isFixedOwnerRecord = isFixed && !isTemporary;

  const canEndNow = status === "ACTIVE" && !isFixedOwnerRecord;
  const canCancel = status === "UPCOMING";
  const canEdit = status !== "ENDED";

  const steps = buildSteps(assignment, now);

  return createPortal(
    <div className="fixed inset-0 z-[90] flex justify-end">
      <button
        type="button"
        aria-label="Detayı kapat"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-black/40 animate-in fade-in"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="assignment-detail-title"
        className="vehicle-compact-scale relative flex h-full w-full max-w-[440px] md:max-w-[350px] flex-col border-l border-border bg-card shadow-2xl animate-in slide-in-from-right"
      >
        {/* Başlık */}
        <header className="flex items-start justify-between gap-3 border-b border-border px-6 py-5">
          <div className="flex min-w-0 flex-col gap-2">
            <h2 id="assignment-detail-title" className="sr-only">
              {assignment.vehicle.plate} ataması
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <PlateBadge plate={assignment.vehicle.plate} />
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
                  statusStyle.className,
                )}
              >
                <span
                  aria-hidden
                  className="size-1.5 rounded-full bg-current"
                />
                {statusStyle.label}
              </span>
            </div>
            <p className="truncate text-sm text-muted-foreground">
              {assignment.vehicle.brandModel} ·{" "}
              {isFixed ? "Sabit araç" : "Değişken araç"}
            </p>
          </div>

          <button
            type="button"
            autoFocus
            onClick={onClose}
            aria-label="Kapat"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </button>
        </header>

        {/* İçerik */}
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-2 gap-x-5 gap-y-4">
            <Field icon={User} label="Kişi">
              <p className="truncate font-semibold">
                {fullName(assignment.user)}
              </p>
              {assignment.user.phone && (
                <a
                  href={`tel:${assignment.user.phone.replace(/\s+/g, "")}`}
                  className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                >
                  {formatPhone(assignment.user.phone)}
                </a>
              )}
            </Field>

            <Field icon={UserCheck} label="Atayan">
              <p className="truncate">{fullName(assignment.assignedBy)}</p>
            </Field>

            <Field icon={KeyRound} label="Teslim">
              <p>{formatLong(assignment.startedAt)}</p>
            </Field>

            <Field icon={Undo2} label="İade">
              <p>
                {assignment.endedAt
                  ? formatLong(assignment.endedAt)
                  : "Süresiz"}
              </p>
            </Field>

            <Field icon={Hourglass} label="Süre">
              <p>{durationLabel(assignment, now)}</p>
            </Field>

            <Field icon={Tag} label="Tür">
              <p>{isTemporary ? "Geçici atama" : "Normal atama"}</p>
              {isTemporary && assignment.owner && (
                <p className="text-xs text-muted-foreground">
                  Asıl sahibi: {fullName(assignment.owner)}
                </p>
              )}
            </Field>

            <Field icon={Users} label="Ne için">
              {assignment.teams && assignment.teams.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {assignment.teams.map((t) => (
                    <span
                      key={t.id}
                      className="rounded border border-accent bg-accent/50 px-1.5 py-px text-xs text-primary"
                    >
                      {t.name}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-subtle">Belirtilmemiş</p>
              )}
            </Field>

            <Field icon={UserPlus} label="İlave kişi">
              {(assignment.passengers?.length ?? 0) +
                (assignment.pastPassengers?.length ?? 0) >
                0 ? (
                <div className="flex flex-col">
                  {(assignment.passengers ?? []).map((p) => (
                    <p key={p.id} className="truncate">
                      {fullName(p)}
                    </p>
                  ))}
                  {/* Çıkarılan ilave kişiler: araçta bulundukları saat silinmez */}
                  {(assignment.pastPassengers ?? []).map((p) => (
                    <p
                      key={`past-${p.id}-${p.until}`}
                      className="truncate text-muted-foreground"
                      title={`${formatShort(p.until)} itibarıyla araçtan çıkarıldı`}
                    >
                      {fullName(p)}
                      <span className="ml-1.5 text-xs">
                        çıkış {formatShort(p.until)}
                      </span>
                    </p>
                  ))}
                </div>
              ) : (
                <p className="text-subtle">Yok</p>
              )}
            </Field>
          </div>

          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs text-muted-foreground">Açıklama (Bölge)</h3>
              <NoteHistoryButton vehicle={assignment.vehicle} />
            </div>
            <div className="rounded-lg border border-border bg-background px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap">
              {assignment.note || (
                <span className="text-subtle">Açıklama girilmemiş.</span>
              )}
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-xs text-muted-foreground">Zaman çizelgesi</h3>
            <ol className="rounded-lg border border-border px-4 py-4">
              {steps.map((step, index) => {
                const isLast = index === steps.length - 1;
                return (
                  <li key={step.key} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <span
                        className={cn(
                          "flex size-7 shrink-0 items-center justify-center rounded-full",
                          step.done
                            ? TONE_CLASSES[step.tone]
                            : "border border-dashed border-input text-subtle",
                        )}
                      >
                        <step.Icon className="size-3.5" aria-hidden />
                      </span>
                      {!isLast && (
                        <span
                          aria-hidden
                          className={cn(
                            "my-1 w-px flex-1",
                            steps[index + 1].done
                              ? "bg-border"
                              : "border-l border-dashed border-input",
                          )}
                        />
                      )}
                    </div>
                    <div
                      className={cn("flex flex-col pt-0.5", !isLast && "pb-4")}
                    >
                      <span
                        className={cn(
                          "text-sm",
                          step.done ? "font-semibold" : "text-muted-foreground",
                        )}
                      >
                        {step.title}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {step.detail}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>

        {/* Alt işlemler */}
        {!readOnly && (canEdit || canEndNow || canCancel) && (
          <footer className="flex justify-end gap-2 border-t border-border px-6 py-4">
            {canEdit && (
              <button
                type="button"
                onClick={() => onEdit(assignment)}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-input px-4 text-sm transition-colors hover:bg-accent"
              >
                <Pencil className="size-4" aria-hidden />
                Düzenle
              </button>
            )}
            {canEndNow && (
              <button
                type="button"
                onClick={() => onRequestEnd(assignment)}
                className="h-10 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-red-700"
              >
                Şimdi bitir
              </button>
            )}
            {canCancel && (
              <button
                type="button"
                onClick={() => onRequestCancel(assignment)}
                className="h-10 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-red-700"
              >
                İptal et
              </button>
            )}
          </footer>
        )}
      </aside>
    </div>,
    document.body,
  );
}