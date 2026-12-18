"use client";

import { Clock, Lock, Pencil, Undo2, Wrench } from "lucide-react";

import {
  formatShort,
  fullName,
  rangeLabel,
  serviceHoldEnd,
  statusOf,
  type Assignment,
  type ServiceHold,
} from "@/lib/assignments";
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

/** Mavi kare buton: "Sahibine döndür" (atamadan ayrı dursun diye farklı renk) */
const RETURN_BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-md border border-sky-300 bg-sky-50 text-sky-700 transition-colors hover:bg-sky-100 focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:outline-none dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300 dark:hover:bg-sky-900";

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
  /** Geçici geri alınmış sabit araç: "Sahibine döndür" (onay sorar) */
  onReturnNow?: (pendingReturn: Assignment) => void;
  /** Dönüş satırına basınca: dönüş günü, açıklama, "kullanılamaz" düzenleme */
  onEditReturn?: (pendingReturn: Assignment) => void;
  /** Araç serviste (tamir, bakım): atamadan bağımsız kayıt */
  serviceHold?: ServiceHold;
  /** 🔧 "Servise al" (sadece boş araçta) */
  onSendToService?: () => void;
  /** "Servisten döndü" (onay sorar) */
  onEndService?: (hold: ServiceHold) => void;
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
  onReturnNow,
  onEditReturn,
  serviceHold,
  onSendToService,
  onEndService,
}: VehicleDayCardProps) {
  const { kind, headline, detail, suggestion } = availability;

  /** Geçici geri alınmış sabit araç: sıradaki atama sahibine dönüş kaydı */
  const pendingReturn =
    nextAssignment?.resumedFromId && nextAssignment.kind === "REGULAR"
      ? nextAssignment
      : undefined;
  /**
   * İki durum, iki renk:
   * - onHold (kırmızı-turuncu, kilitli): tamir, bakım, muayene. Dönüşe kadar atanamaz.
   * - geri alınmış ama kilitsiz (amber): izinli, raporlu ya da başka sebep. Arada verilebilir.
   */
  /** Servis kaydı da kilitler: kimseye atanmamış boş araç tamirde olabilir */
  const onHold = !!serviceHold || !!pendingReturn?.vehicleUnavailable;
  const holdLabel = serviceHold
    ? serviceHold.reason || "Serviste"
    : pendingReturn?.note || (onHold ? "Kullanılamaz" : "Geri alındı");
  const serviceEnd = serviceHold ? serviceHoldEnd(serviceHold) : null;

  return (
    <article
      aria-label={`${vehicle.plate}, ${onHold ? holdLabel : headline}`}
      className={cn(
        "flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-2 transition-colors",
        onHold
          ? "border-2 border-red-400 bg-red-50/60 dark:border-red-800 dark:bg-red-950/30"
          : pendingReturn
            ? "border-amber-300 bg-amber-50/40 dark:border-amber-800 dark:bg-amber-950/20"
            : kind === "free"
              ? "border-ring/70"
              : "border-border",
        isSelected && "border-foreground ring-1 ring-foreground",
      )}
    >
      {/* Üstte plaka ve bölge, altında model. Plaka kesilmez; bölge sığmazsa kısalır */}
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 items-start justify-between gap-1.5">
          <div className="flex shrink-0 items-center gap-1">
            <PlateBadge plate={vehicle.plate} />
            {onHold && (
              <span
                title={`Kilitli: ${holdLabel}`}
                className="flex size-5 items-center justify-center rounded bg-red-600 text-white"
              >
                <Lock className="size-3" aria-hidden />
              </span>
            )}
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
          {onHold ? (
            // Kilitli: tamir, bakım, muayene
            <span
              title={holdLabel}
              className="inline-flex min-w-0 items-center gap-1 rounded border border-red-300 bg-red-100 px-1.5 text-[12px] font-semibold leading-5 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
            >
              <Lock className="size-3 shrink-0" aria-hidden />
              <span className="truncate">{holdLabel}</span>
              <Wrench className="size-3 shrink-0" aria-hidden />
            </span>
          ) : pendingReturn ? (
            // Kilitsiz: izinli, raporlu ya da başka sebep
            <span
              title={holdLabel}
              className="inline-flex min-w-0 items-center gap-1 rounded border border-amber-300 bg-amber-100 px-1.5 text-[12px] font-semibold leading-5 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300"
            >
              <Clock className="size-3 shrink-0" aria-hidden />
              <span className="truncate">{holdLabel}</span>
            </span>
          ) : (
            <span
              className={cn(
                "text-[13px] font-semibold tracking-tight",
                kind === "full" && "text-muted-foreground",
              )}
            >
              {headline}
            </span>
          )}
          <span className="shrink-0 rounded border border-border px-1.5 text-[10px] font-medium leading-4 text-muted-foreground">
            {vehicle.usageType === "FIXED" ? "Sabit" : "Değişken"}
          </span>
        </div>
        <span className="text-[11px] text-subtle">
          {serviceHold
            ? serviceEnd
              ? `Dönüş: ${formatShort(serviceEnd)}`
              : "Dönüş tarihi belli değil"
            : onHold
              ? "Dönüşe kadar atanamaz"
              : pendingReturn
                ? "Dönüşe kadar başkasına verilebilir"
                : detail}
        </span>
      </div>

      {pendingReturn ? (
        // Sahibine dönüş: tek satır, küçük
        <button
          type="button"
          disabled={readOnly || !onEditReturn}
          onClick={() => onEditReturn?.(pendingReturn)}
          title={readOnly ? undefined : "Dönüşü düzenle: tarih, açıklama, tamirde"}
          className="group -mx-1 flex min-w-0 items-start gap-1 rounded px-1 py-0.5 text-left text-[11px] leading-tight text-muted-foreground transition-colors enabled:hover:bg-accent/60 disabled:cursor-default"
        >
          <Undo2 className="mt-px size-3 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden />
          {/* İki satır: isim kesilse de tarih hep görünür */}
          <span className="flex min-w-0 flex-col">
            <span className="truncate">
              {withDative(fullName(pendingReturn.user))} dönecek
            </span>
            <span className="tabular-nums text-subtle">
              {formatShort(pendingReturn.startedAt)}
            </span>
          </span>
          {!readOnly && onEditReturn && (
            <Pencil
              className="ml-auto mt-px size-3 shrink-0 text-subtle opacity-60 group-hover:opacity-100"
              aria-hidden
            />
          )}
        </button>
      ) : (
        nextAssignment && (
          // Planlı atama: basınca detayı açılır (tarihi düzeltmek ya da iptal etmek için)
          <button
            type="button"
            onClick={() => onEdit(nextAssignment)}
            title="Planlı atamayı aç: düzenle ya da iptal et"
            className={cn(
              "group flex items-start gap-1 rounded border border-warning-border bg-warning-muted px-1.5 py-0.5 text-left text-[11px] leading-tight text-warning transition-colors hover:brightness-95",
              selectedAssignmentId === nextAssignment.id && "ring-1 ring-warning",
            )}
          >
            <span className="min-w-0 flex-1">
              {fromLabel(nextAssignment.startedAt)}{" "}
              {withDative(fullName(nextAssignment.user))} atanacak.
            </span>
            <Pencil
              className="mt-px size-3 shrink-0 opacity-60 group-hover:opacity-100"
              aria-hidden
            />
          </button>
        )
      )}

      {assignments.length > 0 && (
        <ul className="-mx-2 flex min-w-0 flex-col">
          {assignments.map((assignment) => (
            <li key={assignment.id} className="min-w-0">
              {statusOf(assignment, now) === "ENDED" ? (
                // Bitmiş atama: küçük tek satır (geçmiş bilgi, dikkat çekmesin)
                <button
                  type="button"
                  onClick={() => onEdit(assignment)}
                  title={`${fullName(assignment.user)} · ${rangeLabel(assignment, date)}`}
                  className={cn(
                    "flex w-full min-w-0 items-center gap-1.5 rounded px-2 py-0.5 text-left text-[11px] leading-tight text-subtle transition-colors hover:bg-accent/50",
                    selectedAssignmentId === assignment.id && "bg-accent",
                  )}
                >
                  <span className="min-w-0 truncate text-muted-foreground">
                    {fullName(assignment.user)}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {rangeLabel(assignment, date)}
                  </span>
                </button>
              ) : (
                <AssignmentLine
                  assignment={assignment}
                  timeLabel={rangeLabel(assignment, date)}
                  now={now}
                  isSelected={selectedAssignmentId === assignment.id}
                  onClick={() => onEdit(assignment)}
                  layout="stacked"
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {!readOnly && serviceHold && (
        // Serviste: "Ata" kilitli. Servisten dönünce "Servisten döndü" ile açılır.
        <div className="mt-auto flex gap-1.5">
          <button
            type="button"
            disabled
            aria-disabled
            title={`Araç ${holdLabel.toLocaleLowerCase("tr-TR")}, servisten dönene kadar atanamaz`}
            className="flex h-7 flex-1 cursor-not-allowed items-center justify-center gap-1 rounded-md border border-red-200 bg-red-100/70 text-xs font-semibold text-red-700/70 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300/70"
          >
            <Lock className="size-3" aria-hidden />
            Ata
          </button>
          {onEndService && (
            <button
              type="button"
              onClick={() => onEndService(serviceHold)}
              title="Servisten döndü: kilidi kaldır"
              className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-sky-300 bg-sky-50 px-2 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300 dark:hover:bg-sky-900"
            >
              <Undo2 className="size-3.5" aria-hidden />
              Döndü
            </button>
          )}
        </div>
      )}

      {!readOnly && !serviceHold && onHold && pendingReturn && (
        // Tamirdeki araç: "Ata" kilitli, basılamaz. Tamir erken biterse sahibine döndürülür.
        <div className="mt-auto flex gap-1.5">
          <button
            type="button"
            disabled
            aria-disabled
            title={`Araç ${holdLabel.toLocaleLowerCase("tr-TR")}, dönüşe kadar atanamaz`}
            className="flex h-7 flex-1 cursor-not-allowed items-center justify-center gap-1 rounded-md border border-red-200 bg-red-100/70 text-xs font-semibold text-red-700/70 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300/70"
          >
            <Lock className="size-3" aria-hidden />
            Ata
          </button>
          {onReturnNow && (
            <button
              type="button"
              onClick={() => onReturnNow(pendingReturn)}
              title="Sahibine döndür"
              aria-label={`${vehicle.plate} şimdi sahibine döndür`}
              className={RETURN_BUTTON}
            >
              <Undo2 className="size-3.5" aria-hidden />
            </button>
          )}
        </div>
      )}

      {!readOnly && !onHold && suggestion && (
        <div className="mt-auto flex gap-1.5">
          <button
            type="button"
            onClick={() => onAssign(suggestion.startTime, suggestion.endTime)}
            aria-label={`${vehicle.plate} ata`}
            className="h-7 flex-1 rounded-md bg-primary text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            Ata
          </button>
          {pendingReturn && onReturnNow && (
            <button
              type="button"
              onClick={() => onReturnNow(pendingReturn)}
              title="Sahibine döndür"
              aria-label={`${vehicle.plate} şimdi sahibine döndür`}
              className={RETURN_BUTTON}
            >
              <Undo2 className="size-3.5" aria-hidden />
            </button>
          )}
          {/* Boş araç: tamir / bakım için servise al */}
          {!pendingReturn && onSendToService && (
            <button
              type="button"
              onClick={onSendToService}
              title="Servise al (tamir, bakım, muayene)"
              aria-label={`${vehicle.plate} servise al`}
              className="flex size-7 shrink-0 items-center justify-center rounded-md border border-input text-muted-foreground transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:hover:border-red-800 dark:hover:bg-red-950 dark:hover:text-red-300"
            >
              <Wrench className="size-3.5" aria-hidden />
            </button>
          )}
        </div>
      )}
    </article>
  );
}