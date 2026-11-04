"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, CircleAlert } from "lucide-react";

import { CustomerNameInput } from "@/components/customer-name-input";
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

const INPUT_CLASS = "h-9 bg-background";
const TEXTAREA_CLASS =
  "w-full min-w-0 resize-y rounded-lg border border-input bg-background px-2.5 py-1.5 text-base leading-normal outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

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
  // Firma listesinden doldurulan son adres: kullanıcı elle değiştirmediyse
  // başka firma seçilince yenisiyle değiştirilir
  const autoAddress = useRef<string | null>(null);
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

  const allSelected = services.length === SALES_SERVICES.length;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex min-h-full flex-col rounded-xl border border-ring/60 bg-card"
    >
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
        <h2 className="pr-10 text-base font-semibold">
          {isEdit ? "Ziyareti düzenle" : "Yeni ziyaret"}
        </h2>

        {/* Firma */}
        <Section title="Firma">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_110px_96px]">
            <Field
              id="firm-name"
              label="Firma adı *"
              error={fieldErrors.firmName}
            >
              <CustomerNameInput
                id="firm-name"
                placeholder="Firma adı, ünvan ya da vergi no yazın"
                value={firmName}
                onChange={setFirmName}
                onSelectCustomer={(customer) => {
                  // Adres boşsa ya da önceki seçimden geldiyse firmanın adresini yaz
                  if (
                    customer.fullAddress &&
                    (address.trim() === "" || address === autoAddress.current)
                  ) {
                    setAddress(customer.fullAddress);
                    autoAddress.current = customer.fullAddress;
                  }
                }}
                aria-invalid={!!fieldErrors.firmName}
                className={INPUT_CLASS}
              />
            </Field>
            <Field
              id="employee-count"
              label="Çalışan"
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
                className={INPUT_CLASS}
              />
            </Field>
            <Field id="visit-time" label="Saat" error={fieldErrors.time}>
              <Input
                id="visit-time"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className={INPUT_CLASS}
              />
            </Field>
          </div>
          <Field id="address" label="Adres" error={fieldErrors.address}>
            <Input
              id="address"
              placeholder="Mahalle, ilçe / il"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className={INPUT_CLASS}
            />
          </Field>
        </Section>

        {/* Görüşülen kişi */}
        <Section title="Görüşülen kişi">
          <div className="grid gap-3 sm:grid-cols-2">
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
                className={INPUT_CLASS}
              />
            </Field>
            <Field
              id="contact-title"
              label="Görevi"
              error={fieldErrors.contactTitle}
            >
              <Input
                id="contact-title"
                placeholder="Örn. Genel müdür"
                value={contactTitle}
                onChange={(e) => setContactTitle(e.target.value)}
                className={INPUT_CLASS}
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
                className={INPUT_CLASS}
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
                className={INPUT_CLASS}
              />
            </Field>
          </div>
        </Section>

        {/* Hizmetler */}
        <fieldset className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-[13px] font-semibold">
              İlgilenilen hizmetler
              <span className="ml-1.5 font-normal text-subtle">
                {services.length} seçili
              </span>
            </legend>
            <button
              type="button"
              onClick={() =>
                setServices(allSelected ? [] : [...SALES_SERVICES])
              }
              className="text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {allSelected ? "Seçimi temizle" : "Tümünü seç"}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-x-2 sm:grid-cols-4">
            {SALES_SERVICES.map((service) => {
              const isOn = services.includes(service);
              return (
                <label
                  key={service}
                  className={cn(
                    "flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-1 text-[13px] transition-colors hover:bg-secondary/60",
                    "focus-within:ring-2 focus-within:ring-ring/50",
                    isOn && "font-medium",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={isOn}
                    onChange={() => toggleService(service)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
                      isOn
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-background",
                    )}
                  >
                    {isOn && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 truncate">
                    {SERVICE_LABELS[service]}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* Görüşme */}
        <Section title="Görüşme">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="notes" label="Ziyaret notları" error={fieldErrors.notes}>
              <textarea
                id="notes"
                rows={3}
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
          </div>
        </Section>

        {error && Object.keys(fieldErrors).length === 0 && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3 py-2 text-[13px] leading-normal text-warning"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Butonlar panelin altına yapışık durur */}
      <div className="sticky bottom-0 flex justify-end gap-2 border-t border-border bg-card px-4 py-3 sm:px-5">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isSubmitting}
          className="h-9"
        >
          Vazgeç
        </Button>
        <Button
          type="submit"
          disabled={!canSubmit}
          className="h-9 font-semibold"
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
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-1 text-[13px] font-semibold">{title}</legend>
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
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </Label>
      {children}
      {error && <p className="text-xs text-warning">{error}</p>}
    </div>
  );
}