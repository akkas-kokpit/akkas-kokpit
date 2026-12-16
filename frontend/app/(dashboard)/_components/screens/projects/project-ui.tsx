"use client";

import { useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronsUp,
  ChevronUp,
  Equal,
  ChevronDown as ChevronLow,
  Tag,
} from "lucide-react";

import { cn } from "@/lib/utils";
import {
  dueTone,
  DUE_TONE_STYLES,
  formatDueDate,
  LABEL_STYLES,
  TASK_PRIORITY_LABELS,
  TASK_PRIORITY_STYLES,
  TASK_STATUS_LABELS,
  TASK_STATUS_STYLES,
  type ProjectLabel,
  type TaskListItem,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/projects";

/* Kişi seçici ve avatar Talepler ile ortak */
export { Avatar, PersonCell, PersonPicker } from "../requests/request-ui";

/** Görev durumu rozeti */
export function TaskStatusBadge({ status, className }: { status: TaskStatus; className?: string }) {
  const style = TASK_STATUS_STYLES[status];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold",
        style.badge,
        className,
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", style.dot)} />
      {TASK_STATUS_LABELS[status]}
    </span>
  );
}

const PRIORITY_ICONS = {
  LOW: ChevronLow,
  NORMAL: Equal,
  HIGH: ChevronUp,
  URGENT: ChevronsUp,
} as const;

/** Öncelik simgesi (yanında adı isteğe bağlı) */
export function PriorityIcon({
  priority,
  showLabel = false,
  className,
}: {
  priority: TaskPriority;
  showLabel?: boolean;
  className?: string;
}) {
  const Icon = PRIORITY_ICONS[priority];

  return (
    <span
      title={`Öncelik: ${TASK_PRIORITY_LABELS[priority]}`}
      className={cn("inline-flex items-center gap-1 text-xs font-medium", TASK_PRIORITY_STYLES[priority], className)}
    >
      <Icon className="size-4" aria-hidden />
      {showLabel ? TASK_PRIORITY_LABELS[priority] : <span className="sr-only">{TASK_PRIORITY_LABELS[priority]}</span>}
    </span>
  );
}

/** Etiket */
export function LabelChip({ label, className }: { label: Pick<ProjectLabel, "name" | "color">; className?: string }) {
  const style = LABEL_STYLES[label.color] ?? LABEL_STYLES.slate;

  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center truncate rounded-md px-1.5 py-0.5 text-[11px] font-semibold",
        style.chip,
        className,
      )}
    >
      {label.name}
    </span>
  );
}

/** Son tarih: geçtiyse kırmızı, bugünse ve yakınsa turuncu */
export function DueChip({ task, className }: { task: Pick<TaskListItem, "status" | "dueDate">; className?: string }) {
  if (!task.dueDate) return null;
  const tone = dueTone(task);

  return (
    <span
      title={tone === "overdue" ? "Son tarih geçti" : tone === "today" ? "Son tarih bugün" : "Son tarih"}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold",
        DUE_TONE_STYLES[tone],
        className,
      )}
    >
      <CalendarDays className="size-3" aria-hidden />
      {tone === "today" ? "Bugün" : formatDueDate(task.dueDate)}
    </span>
  );
}

/**
 * Çoklu etiket seçici (açılır liste). Seçim değişince hemen onChange çağrılır.
 */
export function LabelPicker({
  labels,
  selected,
  onChange,
  disabled,
  triggerLabel = "Etiket",
}: {
  labels: ProjectLabel[];
  selected: number[];
  onChange: (ids: number[]) => void;
  disabled?: boolean;
  triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle(id: number) {
    onChange(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[13px] font-semibold text-primary hover:bg-secondary disabled:opacity-50"
      >
        <Tag className="size-3.5" aria-hidden />
        {triggerLabel}
        <ChevronDown className="size-3.5" aria-hidden />
      </button>
      {open && (
        <ul
          role="listbox"
          aria-multiselectable
          aria-label="Etiketler"
          className="absolute right-0 top-full z-30 mt-1 max-h-72 w-56 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-lg"
        >
          {labels.length === 0 ? (
            <li className="px-2.5 py-3 text-sm text-muted-foreground">
              Bu projede etiket yok. Proje yöneticisi Ayarlar’dan ekleyebilir.
            </li>
          ) : (
            labels.map((label) => {
              const checked = selected.includes(label.id);
              return (
                <li key={label.id} role="option" aria-selected={checked}>
                  <button
                    type="button"
                    onClick={() => toggle(label.id)}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-secondary"
                  >
                    <span
                      className={cn(
                        "flex size-4 shrink-0 items-center justify-center rounded border",
                        checked ? "border-primary bg-primary text-primary-foreground" : "border-input",
                      )}
                    >
                      {checked && <Check className="size-3" aria-hidden />}
                    </span>
                    <LabelChip label={label} />
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
