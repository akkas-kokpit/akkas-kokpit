"use client";

import { checkMobile, type MobileCheck } from "@/lib/phone";
import { cn } from "@/lib/utils";

const HINTS: Record<Exclude<MobileCheck, "empty">, string> = {
  partial: "Eksik: cep numarası 11 rakam olmalı (0 5xx xxx xx xx)",
  valid: "WhatsApp'a uygun",
  not_mobile: "Cep numarası değil: 05 ile başlamalı (sabit hat olmaz)",
  too_long: "Fazla rakam var",
};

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
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  className?: string;
  autoFocus?: boolean;
  /** Satır içi formda: ipucu yalnız hata varken, kısa */
  compact?: boolean;
}) {
  const status = checkMobile(value);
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
        aria-invalid={status !== "valid" && status !== "empty"}
        aria-describedby={showHint ? hintId : undefined}
        onChange={(e) => {
          const next = formatMobileTyping(e.target.value);
          const s = checkMobile(next);
          e.target.setCustomValidity(s === "valid" || s === "empty" ? "" : HINTS[s]);
          onChange(next);
        }}
        onInvalid={(e) => {
          const s = checkMobile(e.currentTarget.value);
          e.currentTarget.setCustomValidity(s === "valid" ? "" : s === "empty" ? "Cep numarasını yazın" : HINTS[s]);
        }}
        className={cn(
          "h-8 rounded-md border bg-background px-2 text-xs tabular-nums",
          bad ? "border-red-400 ring-1 ring-red-300" : status === "valid" ? "border-emerald-400" : "border-input",
          className,
        )}
      />
      {showHint && (
        <span
          id={hintId}
          className={cn(
            "text-[10px]",
            status === "valid" ? "text-emerald-700" : bad ? "text-red-700" : "text-muted-foreground",
          )}
        >
          {status === "valid" ? "✓ " : ""}
          {HINTS[status as Exclude<MobileCheck, "empty">]}
        </span>
      )}
    </span>
  );
}

/** Formdan gönderilmeden önce: numara WhatsApp'a uygun mu */
export const isValidMobile = (value: string) => checkMobile(value) === "valid";
