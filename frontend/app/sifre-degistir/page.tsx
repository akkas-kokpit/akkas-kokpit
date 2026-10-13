"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, Circle, CircleAlert } from "lucide-react";

import RouteGuard, { useSessionUser } from "@/components/auth/route-guard";
import { AppHeader } from "@/app/(dashboard)/_components/app-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changePassword, getHomePath } from "@/lib/auth";
import { cn } from "@/lib/utils";

export default function ChangePasswordPage() {
  return (
    <RouteGuard passwordChangePage>
      <AppHeader standalone />
      <ChangePasswordForm />
    </RouteGuard>
  );
}

function ChangePasswordForm() {
  const user = useSessionUser();
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeatPassword, setRepeatPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const rules = [
    { label: "En az 8 karakter", passed: newPassword.length >= 8 },
    {
      label: "Mevcut şifreden farklı",
      passed: newPassword.length > 0 && newPassword !== currentPassword,
    },
    {
      label: "İki alan birbiriyle aynı",
      passed: repeatPassword.length > 0 && newPassword === repeatPassword,
    },
  ];

  const canSubmit =
    currentPassword.length > 0 && rules.every((rule) => rule.passed);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSubmit) {
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const updatedUser = await changePassword(currentPassword, newPassword);
      router.replace(getHomePath(updatedUser));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Şifre değiştirilemedi.");
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center px-6 py-12">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex w-full max-w-[440px] flex-col gap-6 rounded-2xl border border-border bg-card p-9"
      >
        <div className="flex flex-col gap-2.5">
          <span className="font-mono text-xs tracking-[0.12em] text-subtle">
            İLK GİRİŞ
          </span>
          <h1 className="text-[26px] font-semibold tracking-tight">
            Kendi şifreni belirle
          </h1>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Merhaba {user.firstName}. Devam etmeden önce başlangıç şifreni
            kendine ait bir şifreyle değiştirmen gerekiyor.
          </p>
        </div>

        <div className="flex flex-col gap-[18px]">
          <PasswordField
            id="current"
            label="Mevcut şifre"
            placeholder="Başlangıç şifren"
            autoComplete="current-password"
            value={currentPassword}
            onChange={setCurrentPassword}
          />
          <PasswordField
            id="new"
            label="Yeni şifre"
            placeholder="En az 8 karakter"
            autoComplete="new-password"
            value={newPassword}
            onChange={setNewPassword}
          />
          <PasswordField
            id="repeat"
            label="Yeni şifre (tekrar)"
            placeholder="Yeni şifreni tekrar yaz"
            autoComplete="new-password"
            value={repeatPassword}
            onChange={setRepeatPassword}
          />
        </div>

        <ul className="flex flex-col gap-2.5 rounded-lg border border-border bg-background px-4 py-3.5 text-[13px]">
          {rules.map((rule) => (
            <li
              key={rule.label}
              className={cn(
                "flex items-center gap-2.5",
                rule.passed ? "text-foreground" : "text-subtle",
              )}
            >
              {rule.passed ? (
                <Check className="size-4" aria-hidden />
              ) : (
                <Circle className="size-4" aria-hidden />
              )}
              <span>{rule.label}</span>
              <span className="sr-only">
                {rule.passed ? "(sağlandı)" : "(sağlanmadı)"}
              </span>
            </li>
          ))}
        </ul>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </div>
        )}

        <Button
          type="submit"
          disabled={!canSubmit || isSubmitting}
          className="h-12 text-[15px] font-semibold"
        >
          {isSubmitting ? "Kaydediliyor..." : "Şifreyi değiştir ve devam et"}
        </Button>
      </form>
    </div>
  );
}

interface PasswordFieldProps {
  id: string;
  label: string;
  placeholder: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
}

function PasswordField({
  id,
  label,
  placeholder,
  autoComplete,
  value,
  onChange,
}: PasswordFieldProps) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="password"
        autoComplete={autoComplete}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-12 bg-background px-3.5 text-[15px]"
      />
    </div>
  );
}
