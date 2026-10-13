"use client";

import { useState, type FormEvent } from "react";
import { CircleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api";
import { createVehicle } from "@/lib/vehicles";

interface CreateVehiclePanelProps {
  onCancel: () => void;
  onDone: (message: string) => void | Promise<void>;
}

type FieldErrors = Partial<Record<"plate" | "brandModel", string>>;

export function CreateVehiclePanel({
  onCancel,
  onDone,
}: CreateVehiclePanelProps) {
  const [plate, setPlate] = useState("");
  const [brandModel, setBrandModel] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const vehicle = await createVehicle(plate, brandModel);
      await onDone(`${vehicle.plate} plakalı ${vehicle.brandModel} eklendi.`);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors.length > 0) {
        const next: FieldErrors = {};

        for (const item of err.fieldErrors) {
          const field = item.field?.replace(/^body\./, "");
          if (field === "plate" || field === "brandModel") {
            next[field] = item.message;
          }
        }

        setFieldErrors(next);
      }

      setError(err instanceof Error ? err.message : "Araç eklenemedi.");
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex flex-col gap-[18px] rounded-xl border border-ring/60 bg-card p-6"
    >
      <div className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-[0.1em] text-subtle">
          YENİ ARAÇ
        </span>
        <h2 className="text-lg font-semibold">Araç ekle</h2>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="plate">Plaka</Label>
        <Input
          id="plate"
          placeholder="34 ABC 123"
          value={plate}
          onChange={(event) => setPlate(event.target.value)}
          aria-invalid={!!fieldErrors.plate}
          aria-describedby={fieldErrors.plate ? "plate-error" : undefined}
          className="h-11 bg-background font-mono uppercase"
        />
        {fieldErrors.plate && (
          <p id="plate-error" className="text-[13px] text-warning">
            {fieldErrors.plate}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="brand-model">Marka ve model</Label>
        <Input
          id="brand-model"
          placeholder="Hyundai i20"
          value={brandModel}
          onChange={(event) => setBrandModel(event.target.value)}
          aria-invalid={!!fieldErrors.brandModel}
          aria-describedby={fieldErrors.brandModel ? "brand-error" : undefined}
          className="h-11 bg-background"
        />
        {fieldErrors.brandModel && (
          <p id="brand-error" className="text-[13px] text-warning">
            {fieldErrors.brandModel}
          </p>
        )}
      </div>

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
          disabled={!plate.trim() || !brandModel.trim() || isSubmitting}
          className="h-11 font-semibold"
        >
          {isSubmitting ? "Ekleniyor..." : "Aracı ekle"}
        </Button>
      </div>
    </form>
  );
}
