"use client";

import { useState, type FormEvent } from "react";
import { CircleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getFieldErrors } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  createVehicle,
  updateVehicle,
  USAGE_LABELS,
  type Vehicle,
  type VehicleUsage,
} from "@/lib/vehicles";

const USAGE_OPTIONS: { value: VehicleUsage; hint: string }[] = [
  { value: "POOL", hint: "Gün gün, saatli olarak farklı kişilere verilir." },
  { value: "FIXED", hint: "Sürekli aynı kişide durur." },
];

interface VehicleFormPanelProps {
  vehicle: Vehicle | null;
  onCancel: () => void;
  onDone: (message: string) => void | Promise<void>;
}

export function VehicleFormPanel({
  vehicle,
  onCancel,
  onDone,
}: VehicleFormPanelProps) {
  const isEdit = vehicle !== null;

  const [plate, setPlate] = useState(vehicle?.plate ?? "");
  const [brandModel, setBrandModel] = useState(vehicle?.brandModel ?? "");
  const [usageType, setUsageType] = useState<VehicleUsage>(
    vehicle?.usageType ?? "FIXED",
  );
  const [isActive, setIsActive] = useState(vehicle?.isActive ?? true);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const canSubmit = plate.trim() && brandModel.trim() && !isSubmitting;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;

    setError(null);
    setFieldErrors({});
    setIsSubmitting(true);

    try {
      if (vehicle) {
        const updated = await updateVehicle(vehicle.id, {
          brandModel: brandModel.trim(),
          usageType,
          isActive,
        });
        await onDone(`${updated.plate} güncellendi.`);
      } else {
        const created = await createVehicle({
          plate,
          brandModel: brandModel.trim(),
          usageType,
        });
        await onDone(`${created.plate} plakalı ${created.brandModel} eklendi.`);
      }
    } catch (err) {
      setFieldErrors(getFieldErrors(err));
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex flex-col gap-[18px] rounded-xl border border-ring/60 bg-card p-6"
    >
      <h2 className="text-lg font-semibold">
        {isEdit ? `${vehicle.plate} düzenle` : "Yeni araç"}
      </h2>

      {!isEdit && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="plate">Plaka</Label>
          <Input
            id="plate"
            placeholder="34 ABC 123"
            value={plate}
            onChange={(e) => setPlate(e.target.value)}
            aria-invalid={!!fieldErrors.plate}
            className="h-11 bg-background font-mono uppercase"
          />
          {fieldErrors.plate && (
            <p className="text-[13px] text-warning">{fieldErrors.plate}</p>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="brand-model">Marka ve model</Label>
        <Input
          id="brand-model"
          placeholder="Hyundai i20"
          value={brandModel}
          onChange={(e) => setBrandModel(e.target.value)}
          aria-invalid={!!fieldErrors.brandModel}
          className="h-11 bg-background"
        />
        {fieldErrors.brandModel && (
          <p className="text-[13px] text-warning">{fieldErrors.brandModel}</p>
        )}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Kullanım türü</legend>
        {USAGE_OPTIONS.map((option) => (
          <label
            key={option.value}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring",
              usageType === option.value
                ? "border-ring bg-secondary"
                : "border-border hover:border-ring",
            )}
          >
            <input
              type="radio"
              name="usage-type"
              value={option.value}
              checked={usageType === option.value}
              onChange={() => setUsageType(option.value)}
              className="mt-1 accent-[var(--primary)]"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">
                {USAGE_LABELS[option.value]}
              </span>
              <span className="text-[13px] text-muted-foreground">
                {option.hint}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {isEdit && (
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="size-4 accent-[var(--primary)]"
          />
          Araç aktif
        </label>
      )}

      {error && Object.keys(fieldErrors).length === 0 && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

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
            : isEdit
              ? "Değişiklikleri kaydet"
              : "Aracı ekle"}
        </Button>
      </div>
    </form>
  );
}
