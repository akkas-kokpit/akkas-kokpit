"use client";

import { Clock, StickyNote } from "lucide-react";
import { UserPlus } from "lucide-react";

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
  /** inline: isim ve saat yan yana (kart). stacked: isim üstte, saat altta (liste) */
  layout?: "inline" | "stacked";
  /** Ekipler ayrı sütunda gösteriliyorsa satırdaki ekip etiketi gizlenir */
  hideTeams?: boolean;
}

/** Kartta ve sabit araç listesinde tek bir atama satırı. Tıklayınca düzenleme açılır. */
export function AssignmentLine({
  assignment,
  timeLabel,
  now,
  isSelected,
  onClick,
  layout = "inline",
  hideTeams = false,
}: AssignmentLineProps) {
  const status = statusOf(assignment, now);
  const name = fullName(assignment.user);
  const isTemporary = assignment.kind === "TEMPORARY";
  const teamNames = (assignment.teams ?? []).map((t) => t.name).join(", ");
  /** Araçla birlikte giden ilave kişiler: ismin altında ayrı satırda görünür */
  const passengerNames = (assignment.passengers ?? []).map(fullName).join(", ");
  const passengerLine = passengerNames && (
    <span className="flex min-w-0 items-center gap-1 text-xs font-medium text-primary">
      <UserPlus className="size-3 shrink-0" aria-hidden />
      <span className="truncate">{passengerNames}</span>
    </span>
  );

  return (
    <button
      type="button"
      onClick={onClick}
      title={
        [
          isTemporary && assignment.owner
            ? `Asıl sahibi: ${fullName(assignment.owner)}`
            : null,
          assignment.note ? `Not: ${assignment.note}` : null,
          teamNames ? `Ne için: ${teamNames}` : null,
          passengerNames ? `İlave: ${passengerNames}` : null,
        ]
          .filter(Boolean)
          .join("\n") || undefined
      }
      aria-label={`${name}${passengerNames ? ` ve ${passengerNames}` : ""}, ${timeLabel}${isTemporary ? ", geçici" : ""}, ${STATUS_LABELS[status]}. Düzenlemek için seç.`}
      className={cn(
        "flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        isSelected && "bg-accent ring-1 ring-foreground/60",
        status === "ENDED" && "text-muted-foreground",
      )}
    >
      {layout === "stacked" ? (
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium">{name}</span>
            {isTemporary && (
              <span className="shrink-0 rounded border border-input px-1.5 py-px text-[11px] text-muted-foreground">
                geçici
              </span>
            )}
            {teamNames && !hideTeams && (
              <span className="min-w-0 truncate rounded border border-accent bg-accent/50 px-1.5 py-px text-[11px] text-primary">
                {teamNames}
              </span>
            )}
          </span>
          {passengerLine}
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            <Clock className="size-3 shrink-0" aria-hidden />
            {timeLabel}
          </span>
        </span>
      ) : (
        <>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{name}</span>
            {passengerLine}
          </span>
          {isTemporary && (
            <span className="shrink-0 rounded border border-input px-1.5 py-px text-[11px] text-muted-foreground">
              geçici
            </span>
          )}
          {teamNames && !hideTeams && (
            <span className="max-w-[90px] shrink truncate rounded border border-accent bg-accent/50 px-1.5 py-px text-[11px] text-primary">
              {teamNames}
            </span>
          )}
          {assignment.note && (
            <StickyNote className="size-3 shrink-0 text-subtle" aria-hidden />
          )}
          <span className="shrink-0 font-mono text-xs text-muted-foreground">
            {timeLabel}
          </span>
        </>
      )}
    </button>
  );
}