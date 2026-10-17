"use client";

import { fullName, rangeLabel, type Assignment } from "@/lib/assignments";
import { cn } from "@/lib/utils";
import type { Vehicle } from "@/lib/vehicles";

import { AssignmentLine } from "./assignment-line";
import { PlateBadge } from "./plate-badge";
import {
  fromLabel,
  withDative,
  type DayAvailability,
} from "./day-availability";

interface VehicleDayCardProps {
  vehicle: Vehicle;
  date: string;
  assignments: Assignment[];
  availability: DayAvailability;
  now: Date;
  readOnly: boolean;
  isSelected: boolean;
  selectedAssignmentId?: number;
  onAssign: (startTime: string, endTime?: string) => void;
  onEdit: (assignment: Assignment) => void;
  /** Seçili günden sonraki ilk atama (varsa) */
  nextAssignment?: Assignment;
}

export function VehicleDayCard({
  vehicle,
  date,
  assignments,
  availability,
  now,
  readOnly,
  isSelected,
  selectedAssignmentId,
  onAssign,
  onEdit,
  nextAssignment,
}: VehicleDayCardProps) {
  const { kind, headline, detail, suggestion } = availability;

  return (
    <article
      aria-label={`${vehicle.plate}, ${headline}`}
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-lg border bg-card p-3 transition-colors",
        kind === "free" ? "border-ring/70" : "border-border",
        isSelected && "border-foreground ring-1 ring-foreground",
      )}
    >
      <div className="flex min-w-0 flex-col items-start gap-1">
        <div className="flex items-center gap-1.5">
          <PlateBadge plate={vehicle.plate} />
          <span className="text-[11px] font-medium text-muted-foreground">
            {vehicle.usageType === "FIXED" ? "Sabit" : "Değişken"}
          </span>
        </div>
        <span
          title={vehicle.brandModel}
          className="w-full truncate text-xs text-muted-foreground"
        >
          {vehicle.brandModel}
        </span>
      </div>

      <div className="flex flex-col">
        <span
          className={cn(
            "text-[15px] font-semibold tracking-tight",
            kind === "full" && "text-muted-foreground",
          )}
        >
          {headline}
        </span>
        <span className="text-[11px] text-subtle">{detail}</span>
      </div>

      {nextAssignment && (
        <p className="rounded-md border border-warning-border bg-warning-muted px-2 py-1.5 text-[11px] leading-snug text-warning">
          {fromLabel(nextAssignment.startedAt)}{" "}
          {withDative(fullName(nextAssignment.user))} atanacak.
        </p>
      )}

      {assignments.length > 0 && (
        <ul className="-mx-2 flex flex-col">
          {assignments.map((assignment) => (
            <li key={assignment.id}>
              <AssignmentLine
                assignment={assignment}
                timeLabel={rangeLabel(assignment, date)}
                now={now}
                isSelected={selectedAssignmentId === assignment.id}
                onClick={() => onEdit(assignment)}
              />
            </li>
          ))}
        </ul>
      )}

      {!readOnly && suggestion && (
        <button
          type="button"
          onClick={() => onAssign(suggestion.startTime, suggestion.endTime)}
          aria-label={`${vehicle.plate} ata`}
          className="mt-auto h-8 rounded-md bg-primary text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Ata
        </button>
      )}
    </article>
  );
}
