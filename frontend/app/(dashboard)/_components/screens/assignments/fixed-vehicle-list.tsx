"use client";

import {
  fullName,
  rangeLabel,
  splitIso,
  type Assignment,
} from "@/lib/assignments";
import { cn } from "@/lib/utils";
import type { Vehicle } from "@/lib/vehicles";

import { AssignmentLine } from "./assignment-line";
import { sinceLabel, timeWith } from "./day-availability";

interface FixedVehicleListProps {
  vehicles: Vehicle[];
  assignmentsByVehicle: Map<number, Assignment[]>;
  date: string;
  now: Date;
  readOnly: boolean;
  selectedVehicleId?: number;
  selectedAssignmentId?: number;
  onAssign: (vehicle: Vehicle) => void;
  onEdit: (assignment: Assignment) => void;
}

/** Süresiz atamada "3 Haziran'dan beri", aynı gün başladıysa "09:00'dan itibaren" */
function holderLabel(assignment: Assignment, date: string) {
  if (assignment.endedAt) return rangeLabel(assignment, date);

  const start = splitIso(assignment.startedAt);
  return start.date < date
    ? sinceLabel(assignment.startedAt)
    : `${timeWith(start.time, "from")} itibaren`;
}

export function FixedVehicleList({
  vehicles,
  assignmentsByVehicle,
  date,
  now,
  readOnly,
  selectedVehicleId,
  selectedAssignmentId,
  onAssign,
  onEdit,
}: FixedVehicleListProps) {
  if (vehicles.length === 0) {
    return (
      <p className="rounded-xl border border-border bg-card px-5 py-6 text-sm text-muted-foreground">
        Sabit araç yok.
      </p>
    );
  }

  return (
    <ul className="overflow-hidden rounded-xl border border-border bg-card">
      {vehicles.map((vehicle) => {
        const list = assignmentsByVehicle.get(vehicle.id) ?? [];
        const isSelected = selectedVehicleId === vehicle.id;

        return (
          <li
            key={vehicle.id}
            className={cn(
              "flex flex-col gap-2 border-b border-secondary px-5 py-3.5 last:border-b-0 sm:grid sm:grid-cols-[130px_minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-center sm:gap-4",
              isSelected && "bg-accent/40",
            )}
          >
            <span className="font-mono text-[13px] font-semibold tracking-[0.04em]">
              {vehicle.plate}
            </span>
            <span className="truncate text-sm text-muted-foreground">
              {vehicle.brandModel}
            </span>

            <div className="-mx-2 min-w-0">
              {list.length === 0 ? (
                <span className="px-2 text-sm text-subtle">
                  Kimseye atanmamış
                </span>
              ) : (
                <ul className="flex flex-col">
                  {list.map((assignment) => (
                    <li key={assignment.id}>
                      <AssignmentLine
                        assignment={assignment}
                        timeLabel={holderLabel(assignment, date)}
                        now={now}
                        isSelected={selectedAssignmentId === assignment.id}
                        onClick={() => onEdit(assignment)}
                      />
                      {assignment.kind === "TEMPORARY" && assignment.owner && (
                        <p className="px-2 pb-1 text-[11px] text-subtle">
                          Sonra {fullName(assignment.owner)} adına döner
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {readOnly ? (
              <span aria-hidden />
            ) : (
              <button
                type="button"
                onClick={() => onAssign(vehicle)}
                className="h-9 justify-self-end rounded-lg border border-input px-3.5 text-sm transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {list.length === 0 ? "Ata" : "Değiştir"}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
