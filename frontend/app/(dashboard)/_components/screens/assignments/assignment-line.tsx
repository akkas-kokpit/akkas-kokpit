"use client";

import { StickyNote } from "lucide-react";

import { fullName, statusOf, type Assignment } from "@/lib/assignments";
import { cn } from "@/lib/utils";

const STATUS_LABELS = {
  ACTIVE: "devam ediyor",
  UPCOMING: "planlandı",
  ENDED: "bitti",
} as const;

interface AssignmentLineProps {
  assignment: Assignment;
  timeLabel: string;
  now: Date;
  isSelected: boolean;
  onClick: () => void;
}

/** Kartta ve sabit araç listesinde tek bir atama satırı. Tıklayınca düzenleme açılır. */
export function AssignmentLine({
  assignment,
  timeLabel,
  now,
  isSelected,
  onClick,
}: AssignmentLineProps) {
  const status = statusOf(assignment, now);
  const name = fullName(assignment.user);

  return (
    <button
      type="button"
      onClick={onClick}
      title={assignment.note ? `Not: ${assignment.note}` : undefined}
      aria-label={`${name}, ${timeLabel}, ${STATUS_LABELS[status]}. Düzenlemek için seç.`}
      className={cn(
        "flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        isSelected && "bg-accent ring-1 ring-foreground/60",
        status === "ENDED" && "text-muted-foreground",
      )}
    >
      <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
      {assignment.note && (
        <StickyNote className="size-3 shrink-0 text-subtle" aria-hidden />
      )}
      <span className="shrink-0 font-mono text-xs text-muted-foreground">
        {timeLabel}
      </span>
    </button>
  );
}
