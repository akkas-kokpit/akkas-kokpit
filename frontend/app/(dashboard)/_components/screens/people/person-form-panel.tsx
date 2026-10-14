"use client";

import { useState, type FormEvent } from "react";
import { CircleAlert, KeyRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getFieldErrors } from "@/lib/api";
import type { UserRole } from "@/lib/auth-storage";
import {
  createUser,
  fullName,
  resetUserPassword,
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
  const [isActive, setIsActive] = useState(person?.isActive ?? true);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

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
        const updated = await updateUser(person.id, {
          ...input,
          ...(isSelf ? { role: undefined } : { isActive }),
        });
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

  async function handleReset() {
    if (!person) return;

    setError(null);
    setIsSubmitting(true);

    try {
      await resetUserPassword(person.id);
      await onDone(
        `${fullName(person)} şifresi başlangıç şifresine sıfırlandı. Açık oturumları kapatıldı.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Şifre sıfırlanamadı.");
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
        {isEdit ? fullName(person) : "Yeni kişi"}
      </h2>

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

      <Field id="phone" label="Cep No" error={fieldErrors.phone}>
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

      {isEdit && !isSelf && (
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="size-4 accent-[var(--primary)]"
          />
          Hesap aktif
          {!isActive && (
            <span className="text-xs text-warning">
              Kaydedince oturumu kapanır.
            </span>
          )}
        </label>
      )}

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

      {isEdit && !isSelf && (
        <div className="flex flex-col gap-2.5 border-t border-border pt-4">
          {confirmReset ? (
            <div
              role="alertdialog"
              aria-label="Şifre sıfırlama onayı"
              className="flex flex-col gap-3 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3"
            >
              <p className="text-[13px] leading-normal text-warning">
                Şifre başlangıç şifresine dönecek ve kişi ilk girişte yeni şifre
                belirleyecek. Devam edilsin mi?
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmReset(false)}
                  disabled={isSubmitting}
                  className="h-8"
                >
                  Vazgeç
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleReset}
                  disabled={isSubmitting}
                  className="h-8 font-semibold"
                >
                  Şifreyi sıfırla
                </Button>
              </div>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirmReset(true)}
              className="h-10 justify-start gap-2 text-muted-foreground"
            >
              <KeyRound className="size-4" aria-hidden />
              Şifreyi sıfırla
            </Button>
          )}
        </div>
      )}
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
