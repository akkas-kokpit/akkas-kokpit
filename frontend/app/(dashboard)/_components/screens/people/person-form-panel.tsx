"use client";

import { useState, type FormEvent } from "react";
import { Check, CircleAlert, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getFieldErrors } from "@/lib/api";
import type { UserRole } from "@/lib/auth-storage";
import { updateProfile, WORK_TYPE_LABELS, type WorkType } from "@/lib/personnel";
import { cn } from "@/lib/utils";
import {
  createUser,
  fullName,
  ROLE_LABELS,
  updateUser,
  type Person,
} from "@/lib/users";
import { formatPhoneInput } from "@/lib/phone";

interface PersonFormPanelProps {
  person: Person | null;
  currentUserId: number;
  /** Seçilebilir ekipler (modüller), atama formundaki "Ne için" ile aynı liste */
  teams: { id: number; name: string }[];
  onCancel: () => void;
  onDone: (message: string) => void | Promise<void>;
  /**
   * Çalışma şekli (kişi kartı > İş bilgileri) burada da düzenlenebilsin mi?
   * Kişi kartını düzenleme yetkisi (people:profile:edit) olanlara açılır.
   */
  canEditWorkType?: boolean;
}

const WORK_TYPES = Object.keys(WORK_TYPE_LABELS) as WorkType[];

const ROLES: UserRole[] = ["USER", "VEHICLE_MANAGER", "ADMIN"];

/**
 * Telefonu 0 XXX XXX XX XX biçimine getirir, en fazla 11 rakam.
 * +90 / 0090 ile yapıştırılan numarada ülke kodu atılır.
 */
function formatPhone(value: string): string {
  return formatPhoneInput(value);
}

/** Boşsa sorun yok (isteğe bağlı); doluysa 0 ile başlayan 11 rakam olmalı */
function phoneError(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length !== 11) return "Telefon 11 haneli olmalı (0 212 123 45 67 gibi).";
  if (digits[1] === "0") return "Geçerli bir alan kodu girin.";
  return null;
}

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

/** Boşsa uyarı yok (zorunluluk kaydet butonunda kontrol edilir) */
function emailError(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  return EMAIL_RE.test(v)
    ? null
    : "Geçerli bir e-posta adresi girin (ad.soyad@firma.com gibi).";
}

/**
 * Sadece kişisel bilgiler ve rol.
 * Aktif/pasif ve şifre sıfırlama artık tablodaki satır butonlarında.
 */
export function PersonFormPanel({
  person,
  currentUserId,
  teams,
  onCancel,
  onDone,
  canEditWorkType = false,
}: PersonFormPanelProps) {
  const isEdit = person !== null;
  const isSelf = person?.id === currentUserId;

  const [firstName, setFirstName] = useState(person?.firstName ?? "");
  const [lastName, setLastName] = useState(person?.lastName ?? "");
  const [email, setEmail] = useState(person?.email ?? "");
  const [phone, setPhone] = useState(formatPhone(person?.phone ?? ""));
  const [osgbUsername, setOsgbUsername] = useState(person?.osgbUsername ?? "");
  const [personalPlate, setPersonalPlate] = useState(
    person?.personalVehiclePlate ?? "",
  );
  const [personalModel, setPersonalModel] = useState(
    person?.personalVehicleModel ?? "",
  );
  const [role, setRole] = useState<UserRole>(person?.role ?? "USER");

  // Çalışma şekli kişi kartında (personel profili) tutulur; ayrı istekle kaydedilir.
  // Düzenlemede kişi listesinden gelmediyse (undefined) alan gösterilmez.
  const showWorkType = canEditWorkType && (!isEdit || person?.workType !== undefined);
  const initialWorkType: WorkType | "" = person?.workType ?? "";
  const [workType, setWorkType] = useState<WorkType | "">(initialWorkType);

  /**
   * Ekipler (modüller): isteğe bağlı, birden fazla seçilebilir.
   * Yöneticisi olduğu ekipler buradan değişmez (ekip ekranından değiştirilir):
   * seçili ve kilitli görünür, kayıtta gönderilmez.
   */
  const managedTeamIds = (person?.teams ?? [])
    .filter((t) => t.isManager)
    .map((t) => t.id);
  const initialTeamIds = (person?.teams ?? [])
    .filter((t) => !t.isManager)
    .map((t) => t.id);
  const [teamIds, setTeamIds] = useState<number[]>(initialTeamIds);
  const teamChanged =
    [...teamIds].sort((a, b) => a - b).join(",") !==
    [...initialTeamIds].sort((a, b) => a - b).join(",");

  /** Kişinin mevcut ekipleri listede yoksa da gösterilsin */
  const teamOptions = [
    ...teams,
    ...(person?.teams ?? [])
      .filter((t) => !teams.some((o) => o.id === t.id))
      .map((t) => ({ id: t.id, name: t.name })),
  ].sort((a, b) => a.name.localeCompare(b.name, "tr-TR"));

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const emailErr = emailError(email);
  const phoneErr = phoneError(phone);

  const canSubmit =
    firstName.trim() &&
    lastName.trim() &&
    email.trim() &&
    !emailErr &&
    !phoneErr &&
    !isSubmitting;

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
      osgbUsername: osgbUsername.trim() || null,
      personalVehiclePlate: personalPlate.trim() || null,
      personalVehicleModel: personalModel.trim() || null,
      role,
    };

    try {
      if (person) {
        const updated = await updateUser(person.id, {
          ...(isSelf ? { ...input, role: undefined } : input),
          // Ekipler değiştiyse gönderilir (boş liste = ekipleri kaldır)
          ...(teamChanged ? { teamIds } : {}),
        });
        if (showWorkType && workType !== initialWorkType) {
          try {
            await updateProfile(person.id, { workType: workType || null });
          } catch (err) {
            await onDone(
              `${fullName(updated)} bilgileri güncellendi, ama çalışma şekli kaydedilemedi: ${err instanceof Error ? err.message : "bilinmeyen hata"
              }. Kişi kartından tekrar deneyin.`,
            );
            return;
          }
        }
        await onDone(`${fullName(updated)} bilgileri güncellendi.`);
      } else {
        const created = await createUser({ ...input, teamIds });
        if (showWorkType && workType) {
          try {
            await updateProfile(created.id, { workType });
          } catch (err) {
            await onDone(
              `${fullName(created)} eklendi, ama çalışma şekli kaydedilemedi: ${err instanceof Error ? err.message : "bilinmeyen hata"
              }. Kişi kartından seçin.`,
            );
            return;
          }
        }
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

      <Field id="email" label="E-posta" error={emailErr ?? fieldErrors.email}>
        <Input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="ad.soyad@firma.com"
          aria-invalid={!!emailErr}
          className="h-11 bg-background placeholder:text-subtle placeholder:opacity-60"
        />
      </Field>

      <Field id="phone" label="Şirket Cep No" error={phoneErr ?? fieldErrors.phone}>
        <Input
          id="phone"
          type="tel"
          inputMode="tel"
          value={phone}
          onChange={(e) => setPhone(formatPhone(e.target.value))}
          placeholder="0 532 123 45 67"
          maxLength={15}
          aria-invalid={!!phoneErr}
          className="h-11 bg-background tabular-nums placeholder:text-subtle placeholder:opacity-60"
        />
      </Field>

      <Field
        id="osgb-username"
        label="OSGB Kullanıcı Adı"
        error={fieldErrors.osgbUsername}
      >
        <Input
          id="osgb-username"
          value={osgbUsername}
          onChange={(e) => setOsgbUsername(e.target.value)}
          placeholder="OSGB'ye giriş yaptığı kullanıcı adı"
          autoComplete="off"
          maxLength={100}
          className="h-11 bg-background placeholder:text-subtle placeholder:opacity-60"
        />
      </Field>

      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
        <Field
          id="personal-plate"
          label="Şahsi araç plakası"
          error={fieldErrors.personalVehiclePlate}
        >
          <Input
            id="personal-plate"
            value={personalPlate}
            onChange={(e) =>
              setPersonalPlate(e.target.value.toLocaleUpperCase("tr-TR"))
            }
            placeholder="34 ABC 123"
            autoComplete="off"
            maxLength={15}
            className="h-11 bg-background font-mono placeholder:text-subtle placeholder:opacity-60"
          />
        </Field>
        <Field
          id="personal-model"
          label="Model"
          error={fieldErrors.personalVehicleModel}
        >
          <Input
            id="personal-model"
            value={personalModel}
            onChange={(e) => setPersonalModel(e.target.value)}
            placeholder="Renault Clio"
            autoComplete="off"
            maxLength={60}
            className="h-11 bg-background placeholder:text-subtle placeholder:opacity-60"
          />
        </Field>
      </div>

      {showWorkType && (
        <Field id="work-type" label="Çalışma şekli">
          <select
            id="work-type"
            value={workType}
            onChange={(e) => setWorkType(e.target.value as WorkType | "")}
            className="h-11 rounded-lg border border-input bg-background px-3 text-[15px]"
          >
            <option value="">Seçilmedi</option>
            {WORK_TYPES.map((value) => (
              <option key={value} value={value}>
                {WORK_TYPE_LABELS[value]}
              </option>
            ))}
          </select>
          {(workType === "PART_TIME" || workType === "CONSULTANT") && (
            <p className="text-xs text-subtle">
              Bu kişide izin modülü kapalı olur (izin talep edemez).
            </p>
          )}
        </Field>
      )}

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

      {teamOptions.length > 0 && (
        <div className="flex flex-col gap-2">
          <span id="person-team-label" className="text-sm font-medium">
            Modül{" "}
            <span className="font-normal text-subtle">
              (isteğe bağlı, birden fazla seçilebilir)
            </span>
          </span>
          <div
            role="group"
            aria-labelledby="person-team-label"
            className="flex flex-wrap gap-1"
          >
            {teamOptions.map((t) => {
              const locked = managedTeamIds.includes(t.id);
              const selected = locked || teamIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={locked}
                  title={
                    locked
                      ? "Ekibin yöneticisi. Yönetici ekip ekranından değiştirilir."
                      : undefined
                  }
                  onClick={() =>
                    setTeamIds((list) =>
                      selected ? list.filter((id) => id !== t.id) : [...list, t.id],
                    )
                  }
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-70",
                    selected
                      ? "border-sidebar bg-sidebar font-semibold text-white"
                      : "border-border bg-card text-foreground hover:border-ring hover:bg-accent/40",
                  )}
                >
                  {selected && <Check className="size-3" aria-hidden />}
                  {t.name}
                  {locked && <span className="font-normal">(yönetici)</span>}
                </button>
              );
            })}
          </div>
          {fieldErrors.teamIds && (
            <p className="text-[13px] text-warning">{fieldErrors.teamIds}</p>
          )}
        </div>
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