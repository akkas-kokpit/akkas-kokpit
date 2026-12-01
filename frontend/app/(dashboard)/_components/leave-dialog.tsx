"use client";

import { useEffect, useState } from "react";
import { CircleAlert, Paperclip, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  allowsHalfDay,
  countWorkDays,
  fetchHolidays,
  LEAVE_ADVANCE_DAYS,
  LEAVE_PERIODS,
  NOTE_REQUIRED_TYPES,
  SELECTABLE_LEAVE_TYPES,
  type LeaveHoliday,
  type LeavePeriod,
  type LeaveRequestInput,
  type LeaveType,
} from "@/lib/my-teams";
import { cn } from "@/lib/utils";

/** Bugünün tarihi (İstanbul), YYYY-AA-GG */
function todayInIstanbul(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(
    new Date(),
  );
}

/**
 * İzin formu: çalışanın talebi ve yöneticinin doğrudan girişi için ortak.
 * İzin türü (kodlu) ve tarih zorunlu. Yarım gün yalnızca 00 Senelik ve
 * 02 Ücretsiz izinde. Yalnızca 00 Senelik İzin yıllık izinden düşülür.
 * showDays false (çalışan): iş günü sayısı ve kalan izin gösterilmez.
 */
export function LeaveDialog({
  title,
  subtitle,
  defaultDate,
  submitLabel,
  info,
  showDays = false,
  annualRemaining,
  advanceNotice = false,
  onSubmit,
  onClose,
}: {
  title: string;
  subtitle?: string;
  defaultDate: string;
  submitLabel: string;
  /** Formun altında gösterilecek bilgi (ör. "Yöneticin onaylayınca geçerli olur") */
  info?: string;
  /** İş günü sayısı ve kalan izin gösterilsin mi (yalnızca yetkililer) */
  showDays?: boolean;
  /** Kişinin kalan yıllık izni: aşılırsa uyarı gösterilir (bilinmiyorsa verilmez) */
  annualRemaining?: number | null;
  /** Çalışanın kendi talebi: başlangıç 2 günden yakınsa uyarı gösterilir (engellemez) */
  advanceNotice?: boolean;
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
  const [isDoctorVisit, setIsDoctorVisit] = useState(false);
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
  /** Yalnızca 00 Senelik İzin yıllık izinden düşülür */
  const deductsAnnual = type === "ANNUAL";
  const exceedsAnnual =
    showDays &&
    deductsAnnual &&
    annualRemaining !== undefined &&
    annualRemaining !== null &&
    workDays > annualRemaining;
  /** Tam gün ve saatlik her türde; yarım gün yalnızca 00 ve 02'de */
  const halfDayAllowed = allowsHalfDay(type);
  const periodOptions = LEAVE_PERIODS.filter(
    (item) =>
      halfDayAllowed || (item.value !== "MORNING" && item.value !== "AFTERNOON"),
  );
  /** Ücretsiz izinlerde maaştan kesinti yapılır: formda uyarı gösterilir */
  const isUnpaid =
    type === "UNPAID" || type === "UNPAID_MATERNITY" || type === "OTHER_UNPAID";
  /** Açıklama, nedeni kendinden belli olmayan türlerde zorunlu */
  const noteRequired = type !== "" && NOTE_REQUIRED_TYPES.includes(type);
  /** Doktor randevusu istirahat (01) hariç her izinde işaretlenebilir */
  const doctorVisit = type !== "SICK" && isDoctorVisit;

  // "En az 2 gün önceden" uyarısı: yalnızca bilgi, talep yine gönderilebilir.
  // Hastalık önceden bilinemediği için Raporlu izinde gösterilmez.
  const daysAhead = Math.round(
    (new Date(`${startDate}T12:00:00`).getTime() -
      new Date(`${todayInIstanbul()}T12:00:00`).getTime()) /
      (24 * 60 * 60 * 1000),
  );
  const isShortNotice =
    advanceNotice && type !== "SICK" && !!startDate && daysAhead < LEAVE_ADVANCE_DAYS;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    if (!type) {
      setSaveError("İzin türünü seçin.");
      return;
    }

    if (noteRequired && !note.trim()) {
      setSaveError("Bu izin türünde açıklama yazmak zorunludur.");
      return;
    }

    setIsSaving(true);
    setSaveError(null);

    try {
      await onSubmit({
        type,
        period,
        startDate,
        endDate: period === "FULL_DAY" ? endDate : startDate,
        ...(period === "HOURS" ? { startTime, endTime } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(doctorVisit ? { isDoctorVisit: true } : {}),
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

        <label className="flex flex-col gap-1.5 text-sm font-medium">
          İzin türü
          <select
            required
            value={type}
            onChange={(event) => {
              const next = event.target.value as LeaveType | "";
              setType(next);
              // Yarım gün yalnızca 00 ve 02'de: başka türe geçince tam güne dön
              if (!allowsHalfDay(next) && (period === "MORNING" || period === "AFTERNOON")) {
                setPeriod("FULL_DAY");
              }
            }}
            className={fieldClass}
          >
            <option value="">Seçin</option>
            {SELECTABLE_LEAVE_TYPES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label.replace(/^\d{2} – /, "")}
              </option>
            ))}
          </select>
        </label>

        {isUnpaid && (
          <p
            role="note"
            className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <strong className="font-semibold">Ücretsiz izin:</strong> izinli olduğun günler
              için maaşından kesinti yapılır.
            </span>
          </p>
        )}

        {periodOptions.length > 1 && (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">Süre</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {periodOptions.map((item) => (
                <label
                  key={item.value}
                  className={cn(
                    "flex cursor-pointer items-center justify-center gap-2 rounded-lg border px-2 py-2 text-center text-sm",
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
        )}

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

        {(weekdays === 0 || showDays || period === "HOURS" || holidaysInRange.length > 0) && (
          <p className="text-xs text-muted-foreground">
            {weekdays === 0
              ? "Seçilen günler hafta sonuna ya da resmi tatile denk geliyor."
              : period === "HOURS"
                ? "Saatlik izin gün sayısına eklenmez."
                : showDays
                ? `${workDays.toLocaleString("tr-TR")} iş günü (hafta sonu ve resmi tatiller sayılmaz)` +
                  (deductsAnnual ? "; yıllık izinden düşülür." : ".")
                : null}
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
            {showDays &&
              deductsAnnual &&
              annualRemaining !== undefined &&
              annualRemaining !== null && (
                <span className="mt-1 block">
                  Kalan yıllık izin: {annualRemaining.toLocaleString("tr-TR")} gün.
                </span>
              )}
            {exceedsAnnual && (
              <span className="mt-1 block font-medium text-amber-700 dark:text-amber-300">
                Dikkat: kalan yıllık izinden fazla gün seçildi.
              </span>
            )}
          </p>
        )}

        {type !== "" && type !== "SICK" && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2.5 text-sm">
            <input
              type="checkbox"
              checked={isDoctorVisit}
              onChange={(event) => setIsDoctorVisit(event.target.checked)}
              className="mt-0.5 size-4 accent-primary"
            />
            <span>
              <span className="font-medium">Doktor randevusu</span>
              <span className="block text-xs text-muted-foreground">
                Randevudan sonra hastaneden aldığın muayene belgesini bu talebe
                yüklemen gerekir. Yükleyene kadar talep &quot;Belge bekleniyor&quot;
                olarak görünür.
              </span>
            </span>
          </label>
        )}

        <div className="flex flex-col gap-1.5 text-sm font-medium">
          <span>
            {type === "SICK"
              ? "İstirahat raporu"
              : doctorVisit
                ? "Hastane / muayene belgesi"
                : "Belge"}{" "}
            <span className="font-normal text-muted-foreground">
              {type === "SICK"
                ? "(şimdi ya da sonra yükleyebilirsin · en fazla 10 MB)"
                : doctorVisit
                  ? "(randevudan sonra da yükleyebilirsin · en fazla 10 MB)"
                  : "(isteğe bağlı · PDF, Word, Excel ya da fotoğraf · en fazla 10 MB)"}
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
            <span
              className={cn(
                "font-normal",
                noteRequired ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {noteRequired ? "(zorunlu)" : "(isteğe bağlı)"}
            </span>
          </span>
          <input
            required={noteRequired}
            value={note}
            maxLength={300}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Örn. izin nedeni"
            className={fieldClass}
          />
        </label>

        {isShortNotice && (
          <p className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              İzin taleplerinin en az {LEAVE_ADVANCE_DAYS} gün önceden yapılması
              gerekir. Talebin yine de gönderilir, yöneticin değerlendirir.
            </span>
          </p>
        )}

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
