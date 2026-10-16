"use client";

import { useState, type FormEvent } from "react";
import { CircleAlert, X } from "lucide-react";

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

const USAGE_OPTIONS: {
  value: VehicleUsage | null;
  label: string;
  hint: string;
}[] = [
  {
    value: null,
    label: "Sonra belirle",
    hint: "Tür şimdilik boş kalır, listeden sonradan seçilir.",
  },
  {
    value: "POOL",
    label: USAGE_LABELS.POOL,
    hint: "Gün gün, saatli olarak farklı kişilere verilir.",
  },
  {
    value: "FIXED",
    label: USAGE_LABELS.FIXED,
    hint: "Sürekli aynı kişide durur.",
  },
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
  // Yeni araçta varsayılan: sonra belirle
  const [usageType, setUsageType] = useState<VehicleUsage | null>(
    vehicle?.usageType ?? null,
  );
  const [isActive, setIsActive] = useState(vehicle?.isActive ?? true);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Türü zaten belirlenmiş bir aracı tekrar "belirlenmedi"ye çekmeyelim
  const options =
    isEdit && vehicle.usageType !== null
      ? USAGE_OPTIONS.filter((o) => o.value !== null)
      : USAGE_OPTIONS;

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
        await onDone(
          created.usageType === null
            ? `${created.plate} eklendi. Türünü listeden seçebilirsin.`
            : `${created.plate} plakalı ${created.brandModel} eklendi.`,
        );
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
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-lg font-semibold">
            {isEdit ? "Aracı düzenle" : "Yeni araç"}
          </h2>
          {isEdit && (
            <p className="font-mono text-sm tracking-[0.04em] text-muted-foreground">
              {vehicle.plate}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Paneli kapat"
          className="-mr-1 -mt-1 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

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
        {options.map((option) => {
          const checked = usageType === option.value;

          return (
            <label
              key={option.value ?? "unset"}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring",
                checked
                  ? "border-ring bg-secondary"
                  : "border-border hover:border-ring",
                option.value === null && !checked && "border-dashed",
              )}
            >
              <input
                type="radio"
                name="usage-type"
                value={option.value ?? ""}
                checked={checked}
                onChange={() => setUsageType(option.value)}
                className="mt-1 accent-[var(--primary)]"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">{option.label}</span>
                <span className="text-[13px] text-muted-foreground">
                  {option.hint}
                </span>
              </span>
            </label>
          );
        })}
        {fieldErrors.usageType && (
          <p className="text-[13px] text-warning">{fieldErrors.usageType}</p>
        )}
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
