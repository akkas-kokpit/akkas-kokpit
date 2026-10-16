"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Check, CircleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getFieldErrors } from "@/lib/api";
import {
  createVisit,
  formatClock,
  nowClock,
  SALES_SERVICES,
  SERVICE_LABELS,
  updateVisit,
  type SalesService,
  type SalesVisit,
} from "@/lib/sales-visits";
import { cn } from "@/lib/utils";

const TEXTAREA_CLASS =
  "w-full min-w-0 resize-y rounded-lg border border-input bg-background px-2.5 py-2 text-base leading-normal outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

interface VisitFormPanelProps {
  /** Ziyaretin ekleneceği gün */
  date: string;
  visit: SalesVisit | null;
  onCancel: () => void;
  onDone: (message: string) => void | Promise<void>;
}

/** Boş bırakılan metin alanları null olarak gider. */
function orNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function VisitFormPanel({
  date,
  visit,
  onCancel,
  onDone,
}: VisitFormPanelProps) {
  const isEdit = visit !== null;

  const [time, setTime] = useState(
    visit ? formatClock(visit.visitedAt) : nowClock(),
  );
  const [firmName, setFirmName] = useState(visit?.firmName ?? "");
  const [address, setAddress] = useState(visit?.address ?? "");
  const [employeeCount, setEmployeeCount] = useState(
    visit?.employeeCount?.toString() ?? "",
  );
  const [contactName, setContactName] = useState(visit?.contactName ?? "");
  const [contactTitle, setContactTitle] = useState(visit?.contactTitle ?? "");
  const [phone, setPhone] = useState(visit?.phone ?? "");
  const [email, setEmail] = useState(visit?.email ?? "");
  const [services, setServices] = useState<SalesService[]>(
    visit?.services ?? [],
  );
  const [notes, setNotes] = useState(visit?.notes ?? "");
  const [potentialJobs, setPotentialJobs] = useState(
    visit?.potentialJobs ?? "",
  );

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const canSubmit =
    firmName.trim() !== "" && contactName.trim() !== "" && !isSubmitting;

  function toggleService(service: SalesService) {
    setServices((current) =>
      current.includes(service)
        ? current.filter((item) => item !== service)
        : // Seçim sırası değil, listedeki sıra korunur
          SALES_SERVICES.filter(
            (item) => item === service || current.includes(item),
          ),
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;

    setError(null);
    setFieldErrors({});
    setIsSubmitting(true);

    const count = Number.parseInt(employeeCount, 10);
    const input = {
      date,
      time,
      firmName: firmName.trim(),
      address: orNull(address),
      employeeCount: Number.isNaN(count) ? null : count,
      contactName: contactName.trim(),
      contactTitle: orNull(contactTitle),
      phone: orNull(phone),
      email: orNull(email),
      notes: orNull(notes),
      potentialJobs: orNull(potentialJobs),
      services,
    };

    try {
      if (visit) {
        const updated = await updateVisit(visit.id, input);
        await onDone(`${updated.firmName} ziyareti güncellendi.`);
      } else {
        const created = await createVisit(input);
        await onDone(`${created.firmName} ziyareti eklendi.`);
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
      className="flex flex-col gap-[18px] rounded-xl border border-ring/60 bg-card p-5 sm:p-6"
    >
      <h2 className="text-lg font-semibold">
        {isEdit ? "Ziyareti düzenle" : "Yeni ziyaret"}
      </h2>

      <Section title="Firma">
        <Field id="firm-name" label="Firma adı *" error={fieldErrors.firmName}>
          <Input
            id="firm-name"
            placeholder="Örn. Yıldız Ambalaj Ltd. Şti."
            value={firmName}
            onChange={(e) => setFirmName(e.target.value)}
            aria-invalid={!!fieldErrors.firmName}
            className="h-11 bg-background"
          />
        </Field>

        <Field id="address" label="Adres" error={fieldErrors.address}>
          <textarea
            id="address"
            rows={2}
            placeholder="Mahalle, ilçe / il"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className={TEXTAREA_CLASS}
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field
            id="employee-count"
            label="Çalışan sayısı"
            error={fieldErrors.employeeCount}
          >
            <Input
              id="employee-count"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="Örn. 50"
              value={employeeCount}
              onChange={(e) => setEmployeeCount(e.target.value)}
              className="h-11 bg-background"
            />
          </Field>
          <Field id="visit-time" label="Ziyaret saati" error={fieldErrors.time}>
            <Input
              id="visit-time"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="h-11 bg-background"
            />
          </Field>
        </div>
      </Section>

      <Section title="Görüşülen kişi">
        <Field
          id="contact-name"
          label="Ad soyad *"
          error={fieldErrors.contactName}
        >
          <Input
            id="contact-name"
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            aria-invalid={!!fieldErrors.contactName}
            className="h-11 bg-background"
          />
        </Field>
        <Field id="contact-title" label="Görevi" error={fieldErrors.contactTitle}>
          <Input
            id="contact-title"
            placeholder="Örn. Genel müdür"
            value={contactTitle}
            onChange={(e) => setContactTitle(e.target.value)}
            className="h-11 bg-background"
          />
        </Field>
        <Field id="phone" label="Telefon" error={fieldErrors.phone}>
          <Input
            id="phone"
            type="tel"
            inputMode="tel"
            placeholder="05xx xxx xx xx"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="h-11 bg-background"
          />
        </Field>
        <Field id="email" label="E-posta" error={fieldErrors.email}>
          <Input
            id="email"
            type="email"
            inputMode="email"
            placeholder="ad@firma.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!fieldErrors.email}
            className="h-11 bg-background"
          />
        </Field>
      </Section>

      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-1 text-sm font-semibold">
          İlgilenilen hizmetler
        </legend>
        <p className="text-[13px] text-muted-foreground">
          Firmaya uygun olanları seç ({services.length} seçili).
        </p>
        <div className="flex flex-wrap gap-2">
          {SALES_SERVICES.map((service) => {
            const isOn = services.includes(service);
            return (
              <button
                key={service}
                type="button"
                aria-pressed={isOn}
                onClick={() => toggleService(service)}
                className={cn(
                  "inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors",
                  isOn
                    ? "border-ring bg-accent font-medium text-accent-foreground"
                    : "border-input bg-background text-muted-foreground hover:border-ring hover:text-foreground",
                )}
              >
                {isOn && <Check className="size-3.5" aria-hidden />}
                {SERVICE_LABELS[service]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <Section title="Görüşme">
        <Field id="notes" label="Ziyaret notları" error={fieldErrors.notes}>
          <textarea
            id="notes"
            rows={4}
            placeholder="Ne konuşuldu, firmanın ihtiyacı ne?"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={TEXTAREA_CLASS}
          />
        </Field>
        <Field
          id="potential-jobs"
          label="Çıkabilecek işler"
          error={fieldErrors.potentialJobs}
        >
          <textarea
            id="potential-jobs"
            rows={3}
            placeholder="Teklif verilebilecek işler"
            value={potentialJobs}
            onChange={(e) => setPotentialJobs(e.target.value)}
            className={TEXTAREA_CLASS}
          />
        </Field>
      </Section>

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
              : "Ziyareti kaydet"}
        </Button>
      </div>
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3.5">
      <legend className="mb-1 text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="text-[13px] text-warning">{error}</p>}
    </div>
  );
}