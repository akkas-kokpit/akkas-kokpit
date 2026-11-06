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
  MEETING_TYPE_LABELS,
  nowClock,
  SALES_SERVICES,
  SERVICE_LABELS,
  updateVisit,
  type MeetingType,
  type SalesService,
  type SalesVisit,
} from "@/lib/sales-visits";
import { cn } from "@/lib/utils";

const MEETING_TYPES: MeetingType[] = ["IN_PERSON", "ONLINE", "PHONE"];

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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Telefonu "05xx xxx xx xx" biçimine getirir. Geçersizse null.
 * Kabul edilenler: 05321234567, 5321234567, +90 532 123 45 67, 0212 123 45 67
 */
type PhoneResult = { value: string } | { error: string };

/** Backend'deki parsePhone ile aynı kurallar */
function parsePhone(input: string): PhoneResult {
  const text = input.trim();
  const hasPlus = text.startsWith("+");
  const body = hasPlus ? text.slice(1) : text;

  if (!/^[0-9\s().-]+$/.test(body)) {
    return {
      error:
        "Telefon yalnızca rakam, boşluk, parantez, nokta ve tire içerebilir.",
    };
  }

  let digits = body.replace(/\D/g, "");

  if (hasPlus) {
    if (!digits.startsWith("90")) {
      return { error: "Yalnızca +90 ile başlayan Türkiye numaraları kabul edilir." };
    }
    digits = "0" + digits.slice(2);
  } else if (digits.length === 12 && digits.startsWith("90")) {
    digits = "0" + digits.slice(2);
  } else if (digits.length === 10) {
    digits = "0" + digits;
  }

  if (digits.length !== 11) {
    return {
      error: `Telefon 11 haneli olmalıdır (şu an ${digits.length} hane). Örnek: 0532 123 45 67`,
    };
  }

  if (!/^0[2-5]\d{9}$/.test(digits)) {
    return {
      error: "Geçerli bir alan veya operatör kodu giriniz. Örnek: 0532 123 45 67",
    };
  }

  return {
    value: `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9)}`,
  };
}

function formatPhone(value: string): string | null {
  const result = parsePhone(value);
  return "value" in result ? result.value : null;
}

/** Yazarken telefonu 0532 123 45 67 biçimine getirir (en fazla 11 rakam) */
function maskPhone(raw: string): string {
  let digits = raw.replace(/\D/g, "");

  // Yapıştırılan +90... ya da 90... ile başlayan numaralar
  if (raw.trim().startsWith("+") && digits.startsWith("90")) {
    digits = digits.slice(2);
  } else if (digits.length > 11 && digits.startsWith("90")) {
    digits = digits.slice(2);
  }

  // 532... yazılırsa başına 0 eklenir
  if (digits !== "" && !digits.startsWith("0")) digits = "0" + digits;

  digits = digits.slice(0, 11);

  return [
    digits.slice(0, 4),
    digits.slice(4, 7),
    digits.slice(7, 9),
    digits.slice(9, 11),
  ]
    .filter(Boolean)
    .join(" ");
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
  // Yeni ziyarette "Yüz yüze" seçili gelir
  const [meetingType, setMeetingType] = useState<MeetingType>(
    visit?.meetingType ?? "IN_PERSON",
  );
  const [notes, setNotes] = useState(visit?.notes ?? "");
  const [potentialJobs, setPotentialJobs] = useState(
    visit?.potentialJobs ?? "",
  );

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const canSubmit = !isSubmitting;

  /** Yazmaya başlayınca o alanın uyarısı kalkar */
  function clearError(key: string) {
    setFieldErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  /** Zorunlu alanlar ve biçim kontrolü */
  function validate(): Record<string, string> {
    const errors: Record<string, string> = {};
    if (firmName.trim() === "") errors.firmName = "Firma adı zorunludur.";
    const addressText = address.trim();
    if (addressText === "") errors.address = "Adres zorunludur.";
    else if (addressText.length < 10)
      errors.address =
        "Adres en az 10 karakter olmalıdır (mahalle, cadde/sokak, ilçe/il).";
    if (contactName.trim() === "")
      errors.contactName = "Görüşülen kişi zorunludur.";
    if (phone.trim() === "") errors.phone = "Telefon zorunludur.";
    else {
      const result = parsePhone(phone);
      if ("error" in result) errors.phone = result.error;
    }
    if (email.trim() === "") errors.email = "E-posta zorunludur.";
    else if (!EMAIL_RE.test(email.trim()))
      errors.email = "E-posta ad@firma.com biçiminde olmalıdır.";
    if (notes.trim() === "") errors.notes = "Ziyaret notları zorunludur.";
    return errors;
  }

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

    const errors = validate();
    setError(null);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsSubmitting(true);

    const count = Number.parseInt(employeeCount, 10);
    const input = {
      date,
      time,
      firmName: firmName.trim(),
      address: address.trim(),
      employeeCount: Number.isNaN(count) ? null : count,
      contactName: contactName.trim(),
      contactTitle: orNull(contactTitle),
      phone: formatPhone(phone) ?? phone.trim(),
      email: email.trim(),
      notes: notes.trim(),
      potentialJobs: orNull(potentialJobs),
      services,
      meetingType,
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
                onChange={(value) => {
                  setFirmName(value);
                  clearError("firmName");
                }}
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
          {/* Adres ve görüşme şekli aynı satırda: form uzamasın */}
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_240px]">
            <Field id="address" label="Adres *" error={fieldErrors.address}>
              <Input
                id="address"
                placeholder="Mahalle, cadde/sokak, ilçe / il"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  clearError("address");
                }}
                aria-invalid={!!fieldErrors.address}
                className={INPUT_CLASS}
              />
            </Field>
            <div className="flex min-w-0 flex-col gap-1">
              <span
                id="meeting-type-label"
                className="text-xs font-medium text-muted-foreground"
              >
                Görüşme şekli
              </span>
              <div
                role="radiogroup"
                aria-labelledby="meeting-type-label"
                className="flex h-9 items-center rounded-lg border border-input bg-background p-0.5"
              >
                {MEETING_TYPES.map((type) => {
                  const isOn = meetingType === type;
                  return (
                    <label
                      key={type}
                      className={cn(
                        "flex h-full flex-1 cursor-pointer items-center justify-center rounded-md text-[13px] transition-colors",
                        "focus-within:ring-2 focus-within:ring-ring/50",
                        isOn
                          ? "bg-primary font-medium text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <input
                        type="radio"
                        name="meeting-type"
                        value={type}
                        checked={isOn}
                        onChange={() => setMeetingType(type)}
                        className="sr-only"
                      />
                      {MEETING_TYPE_LABELS[type]}
                    </label>
                  );
                })}
              </div>
              {fieldErrors.meetingType && (
                <p className="text-xs text-warning">
                  {fieldErrors.meetingType}
                </p>
              )}
            </div>
          </div>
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
                onChange={(e) => {
                  setContactName(e.target.value);
                  clearError("contactName");
                }}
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
            <Field id="phone" label="Telefon *" error={fieldErrors.phone}>
              <Input
                id="phone"
                type="tel"
                inputMode="tel"
                placeholder="05xx xxx xx xx"
                value={phone}
                onChange={(e) => {
                  setPhone(maskPhone(e.target.value));
                  clearError("phone");
                }}
                aria-invalid={!!fieldErrors.phone}
                className={INPUT_CLASS}
              />
            </Field>
            <Field id="email" label="E-posta *" error={fieldErrors.email}>
              <Input
                id="email"
                type="email"
                inputMode="email"
                placeholder="ad@firma.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearError("email");
                }}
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
            <Field
              id="notes"
              label="Ziyaret notları *"
              error={fieldErrors.notes}
            >
              <textarea
                id="notes"
                rows={3}
                placeholder="Ne konuşuldu, firmanın ihtiyacı ne?"
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  clearError("notes");
                }}
                aria-invalid={!!fieldErrors.notes}
                className={cn(
                  TEXTAREA_CLASS,
                  fieldErrors.notes && "border-warning",
                )}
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