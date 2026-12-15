"use client";

import { checkMobile, checkPhone, type PhoneCheck } from "@/lib/phone";
import { cn } from "@/lib/utils";

const HINTS: Record<Exclude<PhoneCheck, "empty">, string> = {
  partial: "Eksik: numara 11 rakam olmalı (0 5xx xxx xx xx)",
  valid: "WhatsApp'a uygun",
  not_mobile: "Cep numarası değil: 05 ile başlamalı (sabit hat olmaz)",
  too_long: "Fazla rakam var",
  landline: "Sabit hat: kaydedilir, WhatsApp gitmez",
};
const NOT_PHONE = "Geçerli bir numara değil: cep (0 5xx…) ya da sabit hat (0 212…, 0 850…)";

/**
 * Yazarken "0 5xx xxx xx xx" biçimi. "+90", "0090" ve artısız "90" ile başlayan numaranın ülke
 * kodu atılır; ülke kodu yazılırken ("+", "+9", "00") yazı olduğu gibi kalır.
 */
export function formatMobileTyping(raw: string): string {
  const t = raw.trimStart();
  let d = t.replace(/\D/g, "");
  if (t.startsWith("+") || t.startsWith("00")) {
    const body = t.startsWith("00") ? d.slice(2) : d;
    if ("90".startsWith(body)) return t.replace(/[^\d+]/g, "");
    if (!body.startsWith("90")) return t.replace(/[^\d+\s]/g, "").slice(0, 16);
    d = body.slice(2);
  } else if (d === "9" || d.startsWith("90")) {
    if (d.length <= 2) return d;
    d = d.slice(2);
  }
  if (!d) return "";
  if (!d.startsWith("0")) d = `0${d}`;
  d = d.slice(0, 11);
  return [d.slice(0, 1), d.slice(1, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)].filter(Boolean).join(" ");
}

/**
 * WhatsApp cep numarası alanı: yazarken "0 5xx xxx xx xx" biçimine getirir, yalnız rakam alır,
 * "+90", "0090", "90" ile yapıştırılanı düzeltir. Geçerli değilse form gönderilmez.
 */
export function MobileInput({
  id,
  value,
  onChange,
  className,
  autoFocus,
  compact = false,
  allowLandline = false,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  className?: string;
  autoFocus?: boolean;
  /** Satır içi formda: ipucu yalnız hata varken, kısa */
  compact?: boolean;
  /** İletişim kişisi: sabit hat da kaydedilir (WhatsApp gitmez) */
  allowLandline?: boolean;
}) {
  const check = (v: string): PhoneCheck => (allowLandline ? checkPhone(v) : checkMobile(v));
  const ok = (s: PhoneCheck) => s === "valid" || (allowLandline && s === "landline");
  const hint = (s: Exclude<PhoneCheck, "empty">) => (allowLandline && s === "not_mobile" ? NOT_PHONE : HINTS[s]);
  const status = check(value);
  const bad = status === "not_mobile" || status === "too_long";
  const hintId = `${id}-hint`;
  const showHint = status !== "empty" && (!compact || status !== "valid");
  return (
    <span className="flex flex-col gap-0.5">
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="off"
        required
        autoFocus={autoFocus}
        value={value}
        placeholder="0 5xx xxx xx xx"
        maxLength={17}
        aria-invalid={!ok(status) && status !== "empty"}
        aria-describedby={showHint ? hintId : undefined}
        onChange={(e) => {
          const next = formatMobileTyping(e.target.value);
          const s = check(next);
          e.target.setCustomValidity(ok(s) || s === "empty" ? "" : hint(s));
          onChange(next);
        }}
        onInvalid={(e) => {
          const s = check(e.currentTarget.value);
          e.currentTarget.setCustomValidity(ok(s) ? "" : s === "empty" ? "Numarayı yazın" : hint(s));
        }}
        className={cn(
          "h-8 rounded-md border bg-background px-2 text-xs tabular-nums",
          bad
            ? "border-red-400 ring-1 ring-red-300"
            : status === "valid"
              ? "border-emerald-400"
              : status === "landline"
                ? "border-amber-400"
                : "border-input",
          className,
        )}
      />
      {showHint && (
        <span
          id={hintId}
          className={cn(
            "text-[10px]",
            status === "valid"
              ? "text-emerald-700"
              : status === "landline"
                ? "text-amber-800"
                : bad
                  ? "text-red-700"
                  : "text-muted-foreground",
          )}
        >
          {status === "valid" ? "✓ " : ""}
          {hint(status as Exclude<PhoneCheck, "empty">)}
        </span>
      )}
    </span>
  );
}

/** Formdan gönderilmeden önce: numara WhatsApp'a uygun mu */
export const isValidMobile = (value: string) => checkMobile(value) === "valid";

/** İletişim kişisi: cep ya da sabit hat */
export const isValidPhone = (value: string) => {
  const s = checkPhone(value);
  return s === "valid" || s === "landline";
};
