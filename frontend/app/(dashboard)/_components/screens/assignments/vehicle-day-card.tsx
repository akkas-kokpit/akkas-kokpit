"use client";

import { fullName, rangeLabel, type Assignment } from "@/lib/assignments";
import { cn } from "@/lib/utils";
import type { Vehicle } from "@/lib/vehicles";

import { LocationTag } from "../vehicles/location-tones";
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
        "flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-2 transition-colors",
        kind === "free" ? "border-ring/70" : "border-border",
        isSelected && "border-foreground ring-1 ring-foreground",
      )}
    >
      {/* Üstte plaka ve bölge, altında model. Plaka kesilmez; bölge sığmazsa kısalır */}
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 items-start justify-between gap-1.5">
          <div className="shrink-0">
            <PlateBadge plate={vehicle.plate} />
          </div>
          <LocationTag
            location={vehicle.location}
            city={vehicle.city}
            className="mt-0.5 min-w-0 shrink"
          />
        </div>
        <span
          title={vehicle.brandModel}
          className="max-w-full truncate text-[11px] leading-4 text-muted-foreground"
        >
          {vehicle.brandModel}
        </span>
      </div>

      <div className="flex flex-col leading-tight">
        {/* Durum solda, tür sağda: model uzun olsa da tür hep görünür */}
        <div className="flex items-center justify-between gap-2">
          <span
            className={cn(
              "text-[13px] font-semibold tracking-tight",
              kind === "full" && "text-muted-foreground",
            )}
          >
            {headline}
          </span>
          <span className="shrink-0 rounded border border-border px-1.5 text-[10px] font-medium leading-4 text-muted-foreground">
            {vehicle.usageType === "FIXED" ? "Sabit" : "Değişken"}
          </span>
        </div>
        <span className="text-[11px] text-subtle">{detail}</span>
      </div>

      {nextAssignment && (
        <p className="rounded border border-warning-border bg-warning-muted px-1.5 py-0.5 text-[11px] leading-tight text-warning">
          {fromLabel(nextAssignment.startedAt)}{" "}
          {withDative(fullName(nextAssignment.user))} atanacak.
        </p>
      )}
      {assignments.length > 0 && (
        <ul className="-mx-2 flex min-w-0 flex-col">
          {assignments.map((assignment) => (
            <li
              key={assignment.id}
              // Kart dar: içerideki tarih/saat satırı kartı taşırmasın, alt satıra insin
              className="min-w-0 [&_*]:min-w-0 [&_*]:whitespace-normal [&_*]:break-words"
            >
              <AssignmentLine
                assignment={assignment}
                // Tarih ile saat ayrılmasın: satır sadece "–" işaretinden bölünsün
                timeLabel={rangeLabel(assignment, date).replace(
                  /(\d{2}\/\d{2}) (\d{2}:\d{2})/g,
                  "$1\u00A0$2",
                )}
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
          className="mt-auto h-7 rounded-md bg-primary text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Ata
        </button>
      )}
    </article>
  );
}