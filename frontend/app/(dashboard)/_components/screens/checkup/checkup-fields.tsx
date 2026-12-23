"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";
import type { YesNo } from "@/lib/checkups";

export const inputClass =
  "w-full scroll-mt-28 rounded-lg border border-input bg-background px-3 text-sm outline-none transition-colors placeholder:text-subtle focus-visible:border-ring disabled:opacity-60 aria-[invalid=true]:border-red-500 aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-red-100";

export function FormSection({
  id,
  title,
  description,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="flex scroll-mt-28 flex-col gap-2 rounded-xl border border-border bg-card p-3 md:p-4"
    >
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base font-semibold">{title}</h2>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {children}
    </section>
  );
}

export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-xs text-red-600 dark:text-red-400">{message}</p>;
}

/** Yazı kutularının en fazla görünen satır sayısı. Fazlası kutunun içinde kaydırılır. */
const MAX_VISIBLE_ROWS = 2;

/**
 * Yazı kutusu: `rows` satırla başlar, yazdıkça en fazla 2 satıra kadar büyür.
 * Daha uzun yazı kutunun içinde kaydırılarak okunur (kutu sabit kalır).
 */
function AutoGrowTextarea({
  value,
  rows = 1,
  className,
  ...props
}: Omit<ComponentProps<"textarea">, "value"> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);

  // Tarayıcı ekranı çizmeden önce yüksekliği ayarla (titreme olmasın)
  const useIsoLayoutEffect =
    typeof window === "undefined" ? useEffect : useLayoutEffect;

  function resize() {
    const element = ref.current;
    if (!element) return;

    const style = window.getComputedStyle(element);
    const lineHeight = parseFloat(style.lineHeight) || 20;
    const padding =
      parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const border = element.offsetHeight - element.clientHeight;
    const minHeight = lineHeight * rows + padding;
    const maxHeight = lineHeight * Math.max(rows, MAX_VISIBLE_ROWS) + padding;

    element.style.height = "auto"; // önce küçült, sonra içeriğe göre ayarla
    const contentHeight = element.scrollHeight;
    const height = Math.min(Math.max(contentHeight, minHeight), maxHeight);
    element.style.height = `${height + border}px`;
    element.style.overflowY = contentHeight > maxHeight ? "auto" : "hidden";
  }

  useIsoLayoutEffect(resize, [value, rows]);

  // Pencere genişliği değişince satır kırılımları değişir
  useEffect(() => {
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  });

  return (
    <textarea
      ref={ref}
      value={value}
      rows={rows}
      className={cn(className, "resize-none")}
      {...props}
    />
  );
}

type TextFieldProps = {
  id: string;
  label: string;
  value: string | number | null;
  onChange: (value: string) => void;
  error?: string;
  placeholder?: string;
  type?: "text" | "email" | "tel" | "number" | "date";
  required?: boolean;
  multiline?: boolean;
  /** Çok satırlı kutunun başlangıç yüksekliği (satır). Yazdıkça uzar. */
  rows?: number;
  className?: string;
  hideLabel?: boolean;
};

export function TextField({
  id,
  label,
  value,
  onChange,
  error,
  placeholder,
  type = "text",
  required,
  multiline,
  rows = 2,
  className,
  hideLabel,
}: TextFieldProps) {
  const describedBy = error ? `${id}-error` : undefined;

  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label
        htmlFor={id}
        className={cn("text-[13px] font-medium", hideLabel && "sr-only")}
      >
        {label}
        {required && <span className="text-warning"> *</span>}
      </label>
      {multiline ? (
        <AutoGrowTextarea
          id={id}
          value={value === null ? "" : String(value)}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          rows={rows}
          className={cn(inputClass, "py-2 leading-5")}
        />
      ) : (
        <input
          id={id}
          type={type}
          value={value ?? ""}
          placeholder={placeholder}
          required={required}
          min={type === "number" ? 0 : undefined}
          step={type === "number" ? 1 : undefined}
          inputMode={type === "number" ? "numeric" : undefined}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            // Sayı alanlarında eksi, artı ve "e" (üs) yazılmasını engelle
            if (type === "number" && ["-", "+", "e", "E"].includes(event.key)) {
              event.preventDefault();
            }
          }}
          onWheel={(event) => {
            // Fare tekerleği sayıyı yanlışlıkla değiştirmesin
            if (type === "number") event.currentTarget.blur();
          }}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={cn(inputClass, "h-9")}
        />
      )}
      {/* Hata yoksa boş satır yer kaplamasın */}
      {error && (
        <div id={describedBy}>
          <FieldError message={error} />
        </div>
      )}
    </div>
  );
}

/**
 * Evet / Hayır seçimi. Seçili olana tekrar tıklayınca seçim kalkar
 * (soru "cevaplanmadı" durumuna döner).
 */
export function YesNoToggle({
  name,
  value,
  onChange,
  yesLabel = "Evet",
  noLabel = "Hayır",
  labelledBy,
}: {
  name: string;
  value: YesNo;
  onChange: (value: YesNo) => void;
  yesLabel?: string;
  noLabel?: string;
  labelledBy: string;
}) {
  const options: { value: boolean; label: string }[] = [
    { value: true, label: yesLabel },
    { value: false, label: noLabel },
  ];

  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      className="flex shrink-0 rounded-lg border border-border bg-popover p-0.5"
    >
      {options.map((option) => {
        const isSelected = value === option.value;
        return (
          <button
            key={`${name}-${option.label}`}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onChange(isSelected ? null : option.value)}
            className={cn(
              "h-8 min-w-[64px] rounded-md px-3.5 text-[13px] transition-colors",
              isSelected
                ? "bg-accent font-medium text-accent-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
