"use client";

import { useMemo, useState, type FormEvent } from "react";
import { CircleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  createAssignment,
  formatShort,
  fullName,
  removeAssignment,
  splitIso,
  statusOf,
  toIso,
  updateAssignment,
  type Assignment,
} from "@/lib/assignments";
import { addDays } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import type { Person } from "@/lib/users";
import type { Vehicle } from "@/lib/vehicles";

export type FormTarget =
  | {
      mode: "create";
      vehicleId: number;
      startDate: string;
      startTime: string;
      endTime?: string;
    }
  | { mode: "edit"; assignment: Assignment };

interface AssignmentFormPanelProps {
  target: FormTarget;
  vehicles: Vehicle[];
  people: Person[];
  now: Date;
  onCancel: () => void;
  onDone: (message: string) => void | Promise<void>;
}

function addMinutes(date: string, time: string, minutes: number) {
  const shifted = new Date(Date.parse(toIso(date, time)) + minutes * 60_000);
  return splitIso(shifted);
}

function defaultEnd(date: string, time: string) {
  const [h] = time.split(":").map(Number);
  return h < 17 ? { date, time: "18:00" } : addMinutes(date, time, 120);
}

export function AssignmentFormPanel({
  target,
  vehicles,
  people,
  now,
  onCancel,
  onDone,
}: AssignmentFormPanelProps) {
  const existing = target.mode === "edit" ? target.assignment : null;
  const status = existing ? statusOf(existing, now) : "UPCOMING";
  const isEnded = status === "ENDED";
  const isActive = status === "ACTIVE";

  const initialStart = existing
    ? splitIso(existing.startedAt)
    : {
        date: target.mode === "create" ? target.startDate : "",
        time: target.mode === "create" ? target.startTime : "",
      };

  const initialVehicleId = existing
    ? existing.vehicle.id
    : target.mode === "create"
      ? target.vehicleId
      : 0;

  const initialVehicle = vehicles.find((v) => v.id === initialVehicleId);
  const initialOpenEnded = existing
    ? existing.endedAt === null
    : initialVehicle?.usageType === "FIXED";
  const initialEnd = existing?.endedAt
    ? splitIso(existing.endedAt)
    : target.mode === "create" && target.endTime
      ? { date: initialStart.date, time: target.endTime }
      : defaultEnd(initialStart.date, initialStart.time);

  const [vehicleId, setVehicleId] = useState(initialVehicleId);
  const [userId, setUserId] = useState(
    existing ? String(existing.user.id) : "",
  );
  const [startDate, setStartDate] = useState(initialStart.date);
  const [startTime, setStartTime] = useState(initialStart.time);
  const [endDate, setEndDate] = useState(initialEnd.date);
  const [endTime, setEndTime] = useState(initialEnd.time);
  const [openEnded, setOpenEnded] = useState(initialOpenEnded);
  const [note, setNote] = useState(existing?.note ?? "");

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const vehicle = vehicles.find((v) => v.id === vehicleId);
  const isFixed = vehicle?.usageType === "FIXED";
  const effectiveOpenEnded = isFixed && openEnded;

  const activePeople = useMemo(
    () => people.filter((p) => p.isActive || p.id === existing?.user.id),
    [people, existing],
  );

  const startIso = startDate && startTime ? toIso(startDate, startTime) : null;
  const endIso =
    !effectiveOpenEnded && endDate && endTime ? toIso(endDate, endTime) : null;

  const presets = [
    { label: "Gün sonu 18:00", date: startDate, time: "18:00" },
    {
      label: "+2 saat",
      ...(startDate && startTime
        ? addMinutes(startDate, startTime, 120)
        : { date: "", time: "" }),
    },
    {
      label: "Yarın 18:00",
      date: startDate ? addDays(startDate, 1) : "",
      time: "18:00",
    },
  ];

  const canSubmit =
    !isEnded &&
    !isSubmitting &&
    vehicleId > 0 &&
    userId !== "" &&
    !!startIso &&
    (effectiveOpenEnded || !!endIso);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !startIso) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const person = activePeople.find((p) => String(p.id) === userId);

      if (existing) {
        await updateAssignment(existing.id, {
          ...(isActive ? {} : { userId: Number(userId), startedAt: startIso }),
          endedAt: endIso,
          note: note.trim() || null,
        });
        await onDone("Atama güncellendi.");
      } else {
        const result = await createAssignment({
          vehicleId,
          userId: Number(userId),
          startedAt: startIso,
          endedAt: endIso,
          note: note.trim() || null,
        });

        const released = result.released.length
          ? ` Sona eren süresiz atama: ${result.released
              .map((r) => `${r.vehicle.plate} – ${fullName(r.user)}`)
              .join(", ")}.`
          : "";

        await onDone(
          `${vehicle?.plate} ${person ? fullName(person) : ""} adına atandı.${released}`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Atama kaydedilemedi.");
      setIsSubmitting(false);
    }
  }

  async function handleRemove() {
    if (!existing) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const result = await removeAssignment(existing.id);
      await onDone(
        result === "deleted"
          ? "Atama iptal edildi."
          : `Atama şimdi bitirildi, ${existing.vehicle.plate} boşa çıktı.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "İşlem tamamlanamadı.");
      setIsSubmitting(false);
    }
  }

  const inputClass =
    "h-11 rounded-lg border border-input bg-background px-2.5 text-sm [color-scheme:dark] disabled:opacity-50";

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex flex-col gap-4 rounded-xl border border-ring/60 bg-card p-[22px]"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">
          {existing
            ? isEnded
              ? "Bitmiş atama"
              : "Atamayı düzenle"
            : "Yeni atama"}
        </h2>
        {existing && (
          <p className="text-xs text-subtle">
            {fullName(existing.assignedBy)} tarafından,{" "}
            {formatShort(existing.createdAt)}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="assign-vehicle">Araç</Label>
        <select
          id="assign-vehicle"
          value={vehicleId}
          disabled={!!existing}
          onChange={(e) => {
            const next = Number(e.target.value);
            setVehicleId(next);
            setOpenEnded(
              vehicles.find((v) => v.id === next)?.usageType === "FIXED",
            );
          }}
          className={cn(inputClass, "text-[15px]")}
        >
          {vehicles.map((v) => (
            <option key={v.id} value={v.id}>
              {v.plate}, {v.brandModel}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="assign-user">Kişi</Label>
        <select
          id="assign-user"
          value={userId}
          disabled={isEnded || isActive}
          onChange={(e) => setUserId(e.target.value)}
          className={cn(inputClass, "text-[15px]")}
        >
          <option value="" disabled>
            Kişi seç
          </option>
          {activePeople.map((p) => (
            <option key={p.id} value={p.id}>
              {fullName(p)}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="flex flex-col gap-2" disabled={isEnded || isActive}>
        <legend className="mb-2 text-sm font-medium">Teslim</legend>
        <div className="flex gap-2">
          <input
            type="date"
            aria-label="Teslim tarihi"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className={cn(inputClass, "min-w-0 flex-1")}
          />
          <input
            type="time"
            aria-label="Teslim saati"
            value={startTime}
            step={300}
            onChange={(e) => setStartTime(e.target.value)}
            className={cn(inputClass, "w-[104px]")}
          />
        </div>
        {isActive && (
          <p className="text-xs text-subtle">
            Atama başladığı için kişi ve teslim zamanı değiştirilemez.
          </p>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2" disabled={isEnded}>
        <legend className="mb-2 text-sm font-medium">İade</legend>

        {isFixed && (
          <label className="flex items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={openEnded}
              onChange={(e) => setOpenEnded(e.target.checked)}
              className="size-4 accent-[var(--primary)]"
            />
            Süresiz (sabit araç bu kişide kalsın)
          </label>
        )}

        {!effectiveOpenEnded && (
          <>
            <div className="flex gap-2">
              <input
                type="date"
                aria-label="İade tarihi"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={cn(inputClass, "min-w-0 flex-1")}
              />
              <input
                type="time"
                aria-label="İade saati"
                value={endTime}
                step={300}
                onChange={(e) => setEndTime(e.target.value)}
                className={cn(inputClass, "w-[104px]")}
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {presets.map((preset) => {
                const isSelected =
                  preset.date === endDate && preset.time === endTime;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={!preset.date}
                    onClick={() => {
                      setEndDate(preset.date);
                      setEndTime(preset.time);
                    }}
                    aria-pressed={isSelected}
                    className={cn(
                      "h-[30px] rounded-full border px-2.5 text-xs transition-colors disabled:opacity-40",
                      isSelected
                        ? "border-foreground bg-accent text-foreground"
                        : "border-input text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </fieldset>

      <div className="flex flex-col gap-2">
        <Label htmlFor="assign-note">
          Not <span className="font-normal text-subtle">(isteğe bağlı)</span>
        </Label>
        <textarea
          id="assign-note"
          rows={2}
          maxLength={500}
          value={note}
          disabled={isEnded}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Örneğin: Ataşehir saha ziyareti, anahtar güvenlikte."
          className="resize-y rounded-lg border border-input bg-background px-3 py-2.5 text-sm leading-normal placeholder:text-subtle disabled:opacity-50"
        />
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {isEnded ? (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            className="h-11"
          >
            Kapat
          </Button>
        </div>
      ) : (
        <div className="flex justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSubmitting}
            className="h-11"
          >
            Vazgeç
          </Button>
          <Button
            type="submit"
            disabled={!canSubmit}
            className="h-11 font-semibold"
          >
            {isSubmitting
              ? "Kaydediliyor..."
              : existing
                ? "Değişiklikleri kaydet"
                : "Atamayı kaydet"}
          </Button>
        </div>
      )}

      {existing && !isEnded && (
        <div className="border-t border-border pt-4">
          {confirmRemove ? (
            <div
              role="alertdialog"
              aria-label="Onay"
              className="flex flex-col gap-3 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3"
            >
              <p className="text-[13px] leading-normal text-warning">
                {isActive
                  ? "Atama şu an bitirilecek ve araç boşa çıkacak. Devam edilsin mi?"
                  : "Atama tamamen silinecek. Devam edilsin mi?"}
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmRemove(false)}
                  disabled={isSubmitting}
                  className="h-8"
                >
                  Vazgeç
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleRemove}
                  disabled={isSubmitting}
                  className="h-8 font-semibold"
                >
                  {isActive ? "Şimdi bitir" : "Atamayı iptal et"}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirmRemove(true)}
              className="h-10 text-muted-foreground"
            >
              {isActive ? "Atamayı şimdi bitir" : "Atamayı iptal et"}
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
