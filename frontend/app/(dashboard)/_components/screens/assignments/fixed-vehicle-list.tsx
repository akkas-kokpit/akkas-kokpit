"use client";

import {
  fullName,
  rangeLabel,
  splitIso,
  statusOf,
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

/** Tüm satırlar aynı sütun genişliklerini kullanır, böylece alt alta hizalanır */
const ROW_GRID =
  "sm:grid sm:grid-cols-[120px_minmax(0,1fr)_minmax(0,2fr)_220px] sm:items-center sm:gap-4";

const BUTTON =
  "h-9 whitespace-nowrap rounded-lg border border-input px-3.5 text-sm transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** Süresiz atamada "3 Haziran'dan beri", aynı gün başladıysa "09:00'dan itibaren" */
function holderLabel(assignment: Assignment, date: string) {
  if (assignment.endedAt) return rangeLabel(assignment, date);

  const start = splitIso(assignment.startedAt);
  return start.date < date
    ? sinceLabel(assignment.startedAt)
    : `${timeWith(start.time, "from")} itibaren`;
}

/** Değişken araçta "Değiştir": şu an süren atama, yoksa günün son ataması */
function currentAssignment(list: Assignment[], now: Date) {
  return (
    list.find((a) => statusOf(a, now) === "ACTIVE") ??
    list.find((a) => statusOf(a, now) === "UPCOMING") ??
    list[list.length - 1]
  );
}

/** Atanmış araçlar listesi: dolu değişken araçlar ve sabit araçlar */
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
        Listelenecek araç yok.
      </p>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {/* Sütun başlıkları */}
      <div
        aria-hidden
        className={cn(
          "hidden border-b border-border px-5 py-2.5 text-xs font-medium text-muted-foreground",
          ROW_GRID,
        )}
      >
        <span>Araç</span>
        <span>Plaka</span>
        <span className="flex justify-between">
          <span>Kişi</span>
          <span>Saat</span>
        </span>
        <span />
      </div>

      <ul>
        {vehicles.map((vehicle) => {
          const list = assignmentsByVehicle.get(vehicle.id) ?? [];
          const isSelected = selectedVehicleId === vehicle.id;
          const isFixed = vehicle.usageType === "FIXED";

          /** Şu an süren atama (yoksa sıradaki ya da son atama) */
          const current =
            list.length > 0 ? currentAssignment(list, now) : undefined;

          // Değişken araçta "Değiştir": mevcut atama açılır (bitir / iptal / süre)
          function handleChange() {
            if (current) onEdit(current);
            else onAssign(vehicle);
          }

          return (
            <li
              key={vehicle.id}
              className={cn(
                "flex flex-col gap-2 border-b border-secondary px-5 py-3.5 last:border-b-0",
                ROW_GRID,
                isSelected && "bg-accent/40",
              )}
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm text-muted-foreground">
                  {vehicle.brandModel}
                </span>
                <span className="text-[11px] text-subtle">
                  {isFixed ? "Sabit araç" : "Değişken araç"}
                </span>
              </span>

              <span className="font-mono text-[13px] font-semibold tracking-[0.04em]">
                {vehicle.plate}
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
                        {assignment.kind === "TEMPORARY" &&
                          assignment.owner && (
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
              ) : list.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onAssign(vehicle)}
                  className={cn(BUTTON, "justify-self-end")}
                >
                  Ata
                </button>
              ) : isFixed ? (
                // Sabit araç: başkasına ver ya da geri al (bugünlük / tamamen)
                <div className="flex gap-2 justify-self-end">
                  <button
                    type="button"
                    onClick={() => current && onEdit(current)}
                    className={BUTTON}
                  >
                    Atamayı iptal et
                  </button>
                  <button
                    type="button"
                    onClick={() => onAssign(vehicle)}
                    className={BUTTON}
                  >
                    Başkasına ver
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleChange}
                  className={cn(BUTTON, "justify-self-end")}
                >
                  Değiştir
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
