"use client";

import { useState, type FormEvent } from "react";
import { CircleAlert, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getFieldErrors } from "@/lib/api";
import type { UserRole } from "@/lib/auth-storage";
import {
  createUser,
  fullName,
  ROLE_LABELS,
  updateUser,
  type Person,
} from "@/lib/users";

interface PersonFormPanelProps {
  person: Person | null;
  currentUserId: number;
  onCancel: () => void;
  onDone: (message: string) => void | Promise<void>;
}

const ROLES: UserRole[] = ["USER", "VEHICLE_MANAGER", "ADMIN"];

/**
 * Sadece kişisel bilgiler ve rol.
 * Aktif/pasif ve şifre sıfırlama artık tablodaki satır butonlarında.
 */
export function PersonFormPanel({
  person,
  currentUserId,
  onCancel,
  onDone,
}: PersonFormPanelProps) {
  const isEdit = person !== null;
  const isSelf = person?.id === currentUserId;

  const [firstName, setFirstName] = useState(person?.firstName ?? "");
  const [lastName, setLastName] = useState(person?.lastName ?? "");
  const [email, setEmail] = useState(person?.email ?? "");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [role, setRole] = useState<UserRole>(person?.role ?? "USER");

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const canSubmit =
    firstName.trim() && lastName.trim() && email.trim() && !isSubmitting;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;

    setError(null);
    setFieldErrors({});
    setIsSubmitting(true);

    const input = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: email.trim(),
      phone: phone.trim() || null,
      role,
    };

    try {
      if (person) {
        const updated = await updateUser(
          person.id,
          isSelf ? { ...input, role: undefined } : input,
        );
        await onDone(`${fullName(updated)} bilgileri güncellendi.`);
      } else {
        const created = await createUser(input);
        await onDone(
          `${fullName(created)} eklendi. İlk girişte başlangıç şifresiyle girip kendi şifresini belirleyecek.`,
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
            {isEdit ? "Kişiyi düzenle" : "Yeni kişi"}
          </h2>
          {isEdit && (
            <p className="truncate text-sm text-muted-foreground">
              {fullName(person)}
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

      <div className="grid grid-cols-2 gap-3">
        <Field id="first-name" label="Ad" error={fieldErrors.firstName}>
          <Input
            id="first-name"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            className="h-11 bg-background"
          />
        </Field>
        <Field id="last-name" label="Soyad" error={fieldErrors.lastName}>
          <Input
            id="last-name"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            className="h-11 bg-background"
          />
        </Field>
      </div>

      <Field id="email" label="E-posta" error={fieldErrors.email}>
        <Input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="ad.soyad@firma.com"
          className="h-11 bg-background"
        />
      </Field>

      <Field id="phone" label="Şirket Cep No" error={fieldErrors.phone}>
        <Input
          id="phone"
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="0532 123 45 67"
          className="h-11 bg-background tabular-nums"
        />
      </Field>

      <Field id="role" label="Rol" error={fieldErrors.role}>
        <select
          id="role"
          value={role}
          onChange={(e) => setRole(e.target.value as UserRole)}
          disabled={isSelf}
          className="h-11 rounded-lg border border-input bg-background px-3 text-[15px] disabled:opacity-60"
        >
          {ROLES.map((value) => (
            <option key={value} value={value}>
              {ROLE_LABELS[value]}
            </option>
          ))}
        </select>
        {isSelf && (
          <p className="text-xs text-subtle">Kendi rolünü değiştiremezsin.</p>
        )}
      </Field>

      {error && (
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
              : "Kişiyi ekle"}
        </Button>
      </div>
    </form>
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
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="text-[13px] text-warning">{error}</p>}
    </div>
  );
}
