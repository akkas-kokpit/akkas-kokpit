"use client";

import { Eye } from "lucide-react";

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
import { PlateBadge } from "./plate-badge";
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
  /** "Değiştir" / "Atamayı iptal et": düzenleme formu */
  onEdit: (assignment: Assignment) => void;
  /** Detay ikonu ya da kişiye basınca: detay paneli */
  onView: (assignment: Assignment) => void;
  /** "Şimdi bitir": onay toast'ını açar */
  onRequestEnd: (assignment: Assignment) => void;
  /** "İptal et" (başlamamış atama): onay toast'ını açar */
  onRequestCancel: (assignment: Assignment) => void;
}

const ROW_GRID =
  "sm:grid sm:grid-cols-[minmax(170px,1fr)_minmax(0,1.3fr)_minmax(0,1.5fr)_260px] sm:items-center sm:gap-4";

const BUTTON =
  "h-7 whitespace-nowrap rounded-md border border-input px-2.5 text-xs transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50";

/** Kırmızı çerçeveli: "Şimdi bitir" / "İptal et" */
const BUTTON_DANGER =
  "h-7 w-[88px] whitespace-nowrap rounded-md border border-red-300 px-2.5 text-center text-xs font-medium text-red-600 transition-colors hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:outline-none disabled:opacity-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950";

/** Kare ikon butonu: "Detay" */
const ICON_BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-md border border-input text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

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
  onView,
  onRequestEnd,
  onRequestCancel,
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
          "hidden border-b border-border px-4 py-1.5 text-[11px] font-medium text-muted-foreground",
          ROW_GRID,
        )}
      >
        <span>Araç</span>
        <span>Kişi</span>
        <span>Açıklama (Bölge)</span>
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

          /** "Şimdi bitir" sadece şu an devam eden atamada çıkar */
          const canEndNow = !!current && statusOf(current, now) === "ACTIVE";
          /** "İptal et" sadece henüz başlamamış atamada çıkar */
          const canCancel = !!current && statusOf(current, now) === "UPCOMING";

          /** Satırın en sağındaki "Detay" ikonu */
          const detailButton = current && (
            <button
              type="button"
              onClick={() => onView(current)}
              aria-label={`${vehicle.plate} atama detayı`}
              title="Detay"
              className={ICON_BUTTON}
            >
              <Eye className="size-3.5" aria-hidden />
            </button>
          );

          // Değişken araçta "Değiştir": mevcut atama açılır (süre / kişi)
          function handleChange() {
            if (current) onEdit(current);
            else onAssign(vehicle);
          }

          return (
            <li
              key={vehicle.id}
              className={cn(
                "flex flex-col gap-1.5 border-b border-secondary px-4 py-1.5 last:border-b-0",
                ROW_GRID,
                isSelected && "bg-accent/40",
              )}
            >
              {/* Plaka ve model yan yana: satır tek sıra kalsın */}
              <div className="flex min-w-0 items-center gap-2">
                <PlateBadge plate={vehicle.plate} />
                <span
                  title={vehicle.brandModel}
                  className="min-w-0 truncate text-xs text-muted-foreground"
                >
                  {vehicle.brandModel}
                  <span className="text-subtle">
                    {" · "}
                    {isFixed ? "Sabit" : "Değişken"}
                  </span>
                </span>
              </div>

              <div className="-mx-2 min-w-0">
                {list.length === 0 ? (
                  <span className="px-2 text-xs text-subtle">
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
                          onClick={() => onView(assignment)}
                          layout="stacked"
                        />
                        {assignment.kind === "TEMPORARY" &&
                          assignment.owner && (
                            <p className="px-2 text-[11px] leading-tight text-subtle">
                              Sonra {fullName(assignment.owner)} adına döner
                            </p>
                          )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <span
                title={current?.note ?? undefined}
                className="min-w-0 truncate text-xs text-muted-foreground"
              >
                {current?.note ? (
                  current.note
                ) : (
                  <span className="text-subtle">—</span>
                )}
              </span>

              {readOnly ? (
                // Geçmiş gün: sadece detay
                <div className="flex justify-self-end">{detailButton}</div>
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
                  {detailButton}
                </div>
              ) : (
                // Değişken araç: "Değiştir" + durumuna göre "Şimdi bitir" ya da "İptal et"
                <div className="flex gap-2 justify-self-end">
                  <button
                    type="button"
                    onClick={handleChange}
                    className={BUTTON}
                  >
                    Değiştir
                  </button>
                  {canEndNow && current && (
                    <button
                      type="button"
                      onClick={() => onRequestEnd(current)}
                      className={BUTTON_DANGER}
                    >
                      Şimdi bitir
                    </button>
                  )}
                  {canCancel && current && (
                    <button
                      type="button"
                      onClick={() => onRequestCancel(current)}
                      className={BUTTON_DANGER}
                    >
                      İptal et
                    </button>
                  )}
                  {detailButton}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}