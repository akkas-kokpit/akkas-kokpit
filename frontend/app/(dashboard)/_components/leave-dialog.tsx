"use client";

import { useEffect, useState } from "react";
import { Paperclip, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  countWorkDays,
  fetchHolidays,
  LEAVE_PERIODS,
  LEAVE_TYPES,
  type LeaveHoliday,
  type LeavePeriod,
  type LeaveRequestInput,
  type LeaveType,
} from "@/lib/my-teams";
import { cn } from "@/lib/utils";

/**
 * İzin formu: çalışanın talebi ve yöneticinin doğrudan girişi için ortak.
 * Tarih zorunlu; tür, açıklama ve "yıllık izinden düş" isteğe bağlı.
 */
export function LeaveDialog({
  title,
  subtitle,
  defaultDate,
  submitLabel,
  info,
  annualRemaining,
  onSubmit,
  onClose,
}: {
  title: string;
  subtitle?: string;
  defaultDate: string;
  submitLabel: string;
  /** Formun altında gösterilecek bilgi (ör. "Yöneticin onaylayınca geçerli olur") */
  info?: string;
  /** Kişinin kalan yıllık izni: aşılırsa uyarı gösterilir (bilinmiyorsa verilmez) */
  annualRemaining?: number | null;
  /** file: isteğe bağlı belge (sağlık raporu vb.) */
  onSubmit: (input: LeaveRequestInput, file: File | null) => Promise<void>;
  onClose: () => void;
}) {
  const [type, setType] = useState<LeaveType | "">("");
  const [period, setPeriod] = useState<LeavePeriod>("FULL_DAY");
  const [startDate, setStartDate] = useState(defaultDate);
  const [endDate, setEndDate] = useState(defaultDate);
  const [startTime, setStartTime] = useState("13:00");
  const [endTime, setEndTime] = useState("17:00");
  const [note, setNote] = useState("");
  const [deductAnnual, setDeductAnnual] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [holidays, setHolidays] = useState<LeaveHoliday[]>([]);
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchHolidays().then((list) => {
      if (!cancelled) setHolidays(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const { days: rangeDays, holidaysInRange } = countWorkDays(
    startDate,
    period === "FULL_DAY" ? endDate : startDate,
    holidays,
  );
  // Yarım gün / saatlik: tek gün; arifede öğleden sonra zaten tatildir
  const isBlocked =
    period === "FULL_DAY"
      ? rangeDays === 0
      : rangeDays === 0 || (rangeDays === 0.5 && period === "AFTERNOON");
  const weekdays = isBlocked ? 0 : 1;
  const workDays =
    period === "FULL_DAY" ? rangeDays : period === "HOURS" ? 0 : isBlocked ? 0 : 0.5;
  const exceedsAnnual =
    deductAnnual &&
    annualRemaining !== undefined &&
    annualRemaining !== null &&
    workDays > annualRemaining;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setIsSaving(true);
    setSaveError(null);

    try {
      await onSubmit({
        ...(type ? { type } : {}),
        period,
        startDate,
        endDate: period === "FULL_DAY" ? endDate : startDate,
        ...(period === "HOURS" ? { startTime, endTime } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        deductAnnual,
      }, file);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "İzin kaydedilemedi.");
    } finally {
      setIsSaving(false);
    }
  }

  const fieldClass =
    "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden />
      <form
        onSubmit={handleSubmit}
        className="relative flex max-h-[calc(100vh-2rem)] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-xl border border-border bg-card p-5 shadow-2xl"
      >
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{title}</h2>
            {subtitle && (
              <p className="text-sm text-muted-foreground">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary"
          >
            <X className="size-4" aria-hidden />
          </button>
        </header>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">Süre</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {LEAVE_PERIODS.map((item) => (
              <label
                key={item.value}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm",
                  period === item.value
                    ? "border-primary bg-primary/5 font-medium"
                    : "border-border",
                )}
              >
                <input
                  type="radio"
                  name="leave-period"
                  value={item.value}
                  checked={period === item.value}
                  onChange={() => setPeriod(item.value)}
                  className="sr-only"
                />
                {item.label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {period === "FULL_DAY" ? "Başlangıç" : "Tarih"}
            <input
              type="date"
              required
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                if (endDate < event.target.value) setEndDate(event.target.value);
              }}
              className={fieldClass}
            />
          </label>
          {period === "FULL_DAY" && (
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Bitiş
              <input
                type="date"
                required
                min={startDate}
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
                className={fieldClass}
              />
            </label>
          )}
          {period === "HOURS" && (
            <div className="flex items-end gap-1.5">
              <label className="flex flex-1 flex-col gap-1.5 text-sm font-medium">
                Saat
                <input
                  type="time"
                  required
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                  className={fieldClass}
                />
              </label>
              <span className="pb-2.5 text-muted-foreground">–</span>
              <label className="flex flex-1 flex-col gap-1.5 text-sm font-medium">
                <span className="sr-only">Bitiş saati</span>
                <input
                  type="time"
                  required
                  value={endTime}
                  onChange={(event) => setEndTime(event.target.value)}
                  className={fieldClass}
                />
              </label>
            </div>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          {weekdays === 0
            ? "Seçilen günler hafta sonuna ya da resmi tatile denk geliyor."
            : period === "HOURS"
              ? "Saatlik izin gün sayısına eklenmez."
              : `${workDays.toLocaleString("tr-TR")} iş günü (hafta sonu ve resmi tatiller sayılmaz)`}
          {holidaysInRange.length > 0 && (
            <span className="mt-1 block text-teal-700 dark:text-teal-300">
              Resmi tatil:{" "}
              {holidaysInRange
                .map(
                  (item) =>
                    `${new Date(`${item.date}T12:00:00`).toLocaleDateString("tr-TR", {
                      day: "numeric",
                      month: "short",
                    })} ${item.name}${item.half ? " (yarım gün)" : ""}`,
                )
                .join(", ")}
            </span>
          )}
        </p>

        <label className="flex flex-col gap-1.5 text-sm font-medium">
          <span>
            İzin türü{" "}
            <span className="font-normal text-muted-foreground">
              (isteğe bağlı)
            </span>
          </span>
          <select
            value={type}
            onChange={(event) => setType(event.target.value as LeaveType | "")}
            className={fieldClass}
          >
            <option value="">Seçilmedi</option>
            {LEAVE_TYPES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2.5 text-sm">
          <input
            type="checkbox"
            checked={deductAnnual}
            onChange={(event) => setDeductAnnual(event.target.checked)}
            className="mt-0.5 size-4 accent-primary"
          />
          <span>
            <span className="font-medium">Yıllık izinden düş</span>
            <span className="block text-xs text-muted-foreground">
              {deductAnnual && workDays > 0
                ? `${workDays.toLocaleString("tr-TR")} gün yıllık izinden düşülecek.`
                : "İşaretlemezsen izin yalnızca kayda geçer."}
              {annualRemaining !== undefined && annualRemaining !== null && (
                <> Kalan yıllık izin: {annualRemaining.toLocaleString("tr-TR")} gün.</>
              )}
            </span>
            {exceedsAnnual && (
              <span className="mt-1 block text-xs font-medium text-amber-700 dark:text-amber-300">
                Dikkat: kalan yıllık izninden fazla gün istiyorsun. Talep yine de
                gönderilebilir; yöneticin değerlendirir.
              </span>
            )}
          </span>
        </label>

        <div className="flex flex-col gap-1.5 text-sm font-medium">
          <span>
            {type === "SICK" ? "Sağlık raporu" : "Belge"}{" "}
            <span className="font-normal text-muted-foreground">
              (isteğe bağlı · PDF, Word, Excel ya da fotoğraf · en fazla 10 MB)
            </span>
          </span>
          {file ? (
            <span className="flex items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-sm font-normal">
              <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <button
                type="button"
                onClick={() => setFile(null)}
                aria-label="Belgeyi kaldır"
                className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </span>
          ) : (
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm font-normal text-muted-foreground hover:border-ring hover:text-foreground">
              <Paperclip className="size-4 shrink-0" aria-hidden />
              {type === "SICK" ? "Rapor dosyasını seç" : "Dosya seç"}
              <input
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,image/*"
                className="sr-only"
                onChange={(event) => {
                  const picked = event.target.files?.[0] ?? null;
                  if (picked && picked.size > 10 * 1024 * 1024) {
                    setSaveError("Dosya 10 MB'tan büyük olamaz.");
                    return;
                  }
                  setSaveError(null);
                  setFile(picked);
                }}
              />
            </label>
          )}
        </div>

        <label className="flex flex-col gap-1.5 text-sm font-medium">
          <span>
            Açıklama{" "}
            <span className="font-normal text-muted-foreground">
              (isteğe bağlı)
            </span>
          </span>
          <input
            value={note}
            maxLength={300}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Örn. doktor randevusu"
            className={fieldClass}
          />
        </label>

        {info && <p className="text-xs text-muted-foreground">{info}</p>}

        {saveError && (
          <p role="alert" className="text-sm text-destructive">
            {saveError}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" disabled={isSaving || weekdays === 0}>
            {isSaving ? "Kaydediliyor..." : submitLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}
