"use client";

import { rangeLabel, type Assignment } from "@/lib/assignments";
import { cn } from "@/lib/utils";
import type { Vehicle } from "@/lib/vehicles";

import { AssignmentLine } from "./assignment-line";
import type { DayAvailability } from "./day-availability";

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
        <span className="inline-flex h-6 shrink-0 items-stretch overflow-hidden rounded-[4px] border border-black/20 bg-[#F4F4F5] text-[#0E0E10]">
          <span aria-hidden className="w-1.5 shrink-0 bg-[#1E4FD8]" />
          <span className="flex items-center px-1.5 font-mono text-xs font-semibold tracking-[0.06em] whitespace-nowrap">
            {vehicle.plate}
          </span>
        </span>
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
          className={cn(
            "mt-auto h-8 rounded-md text-[13px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            kind === "free"
              ? "bg-primary text-primary-foreground hover:bg-primary/90"
              : "border border-input text-foreground hover:bg-accent",
          )}
        >
          {suggestion.label}
        </button>
      )}
    </article>
  );
}
