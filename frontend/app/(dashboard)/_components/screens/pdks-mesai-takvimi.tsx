"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { CalendarDays } from "lucide-react";
import { formatPdksDuration, formatPdksTime, getPdksToday } from "@/lib/pdks";

type DayReport = Awaited<ReturnType<typeof getPdksToday>>;
const DAY_MS = 86_400_000;
const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const dateLabel = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeZone: "UTC" });

function istanbulToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts();
  const part = (key: string) => parts.find(({ type }) => type === key)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function dateRange(start: string, end: string) {
  const first = Date.parse(start);
  const last = Date.parse(end);
  if (!Number.isFinite(first) || !Number.isFinite(last) || first > last) return [];
  return Array.from({ length: (last - first) / DAY_MS + 1 }, (_, index) =>
    new Date(first + index * DAY_MS).toISOString().slice(0, 10),
  );
}

function leaveLabel(report: DayReport) {
  return (report.approvedLeaves ?? []).map(({ period, startTime, endTime }) => {
    if (period === "FULL_DAY") return "Tam gün izin";
    if (period === "MORNING") return "Öğleden önce izin";
    if (period === "AFTERNOON") return "Öğleden sonra izin";
    return `İzinli · ${startTime ?? "—"}–${endTime ?? "—"}`;
  }).join(" · ");
}

function dayStatus(date: string, report: DayReport) {
  if (report.approvedLeaves?.length) return "leave";
  if (report.netSeconds >= report.dailyTargetMinutes * 60) return "complete";
  const weekday = new Date(date).getUTCDay();
  // Özel çalışma günü (ör. cumartesi mesaisi) hafta sonu olsa da iş günüdür
  if ((weekday === 0 || weekday === 6) && !report.specialDay && !report.grossSeconds && !report.events.length) {
    return "off";
  }
  return "short";
}

function DayCard({ date, report }: { date: string; report: DayReport }) {
  const status = dayStatus(date, report);
  const entries = report.events.filter(({ type }) => type === "CLOCK_IN");
  const exits = report.events.filter(({ type }) => type === "CLOCK_OUT");
  const movement = report.events.filter(({ type }) => type === "CLOCK_IN" || type === "CLOCK_OUT");
  return (
    <article className="rounded-xl border border-slate-200 dark:border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{dateLabel.format(new Date(date))}</h3>
        <span className={status === "leave" ? "font-semibold text-violet-800 dark:text-violet-300" : status === "complete" ? "font-semibold text-emerald-800 dark:text-emerald-300"
          : status === "short" ? "font-semibold text-red-700 dark:text-red-300" : "text-slate-600 dark:text-muted-foreground"}>
          {status === "leave" ? leaveLabel(report) : status === "complete" ? "Hedef tamamlandı" : status === "short"
            ? `Eksik ${formatPdksDuration(report.remainingSeconds)}` : "Hafta sonu · Kayıt yok"}
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div><dt className="text-slate-600 dark:text-muted-foreground">İlk giriş</dt><dd className="font-medium">{entries[0] ? formatPdksTime(entries[0].occurredAt) : "—"}</dd></div>
        <div><dt className="text-slate-600 dark:text-muted-foreground">Son çıkış</dt><dd className="font-medium">{exits.length ? formatPdksTime(exits[exits.length - 1].occurredAt) : "—"}</dd></div>
        <div><dt className="text-slate-600 dark:text-muted-foreground">Net çalışma</dt><dd className="font-medium">{formatPdksDuration(report.netSeconds)}</dd></div>
      </dl>
      {movement.length > 1 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium text-[#07616a] dark:text-primary">Tüm giriş ve çıkışlar</summary>
          <ul className="mt-2 space-y-1">
            {movement.map((event) => (
              <li key={event.id}>{event.type === "CLOCK_IN" ? "Giriş" : "Çıkış"} · {formatPdksTime(event.occurredAt)}</li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

export function PdksMesaiTakvimi({ employeeId }: { employeeId?: number } = {}) {
  const today = istanbulToday();
  const [open, setOpen] = useState(employeeId !== undefined);
  const [start, setStart] = useState(() => `${today.slice(0, 7)}-01`);
  const [end, setEnd] = useState(today);
  const [range, setRange] = useState({ start, end });
  const [selected, setSelected] = useState<string | null>(null);
  const [reports, setReports] = useState<Record<string, DayReport>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const dates = dateRange(range.start, range.end);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setReports({});
      setError(false);
      const days = dateRange(range.start, range.end);
      const results: Record<string, DayReport> = {};
      try {
        for (let index = 0; index < days.length && !cancelled; index += 5) {
          await Promise.all(days.slice(index, index + 5).map(async (date) => {
            if (employeeId === undefined) {
              results[date] = await getPdksToday(date);
            } else {
              const response = await apiFetch<{ data: DayReport }>(
                `/pdks/admin/employees/${employeeId}/today?date=${encodeURIComponent(date)}`,
              );
              results[date] = response.data;
            }
          }));
        }
        if (!cancelled) setReports(results);
      } catch {
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [employeeId, open, range, refresh]);

  const validRange = !!start && !!end && start <= end && end <= today;
  const offset = dates.length ? (new Date(dates[0]).getUTCDay() + 6) % 7 : 0;
  const cards = selected ? [selected] : [...dates].reverse();
  return (
    <section className="rounded-xl border border-[#dce8ed] dark:border-border bg-white dark:bg-card p-3 shadow-sm">
      <button type="button" aria-expanded={open} aria-controls="pdks-calendar-panel"
        onClick={() => setOpen(!open)}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#e9f5f7] dark:bg-muted px-3 text-sm font-semibold text-[#12576a] dark:text-primary">
        <CalendarDays className="h-4 w-4" aria-hidden="true" /> Mesai Takvimi
      </button>
      {open && (
        <div id="pdks-calendar-panel" className="mt-3 space-y-4">
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
            event.preventDefault();
            if (!validRange) return;
            setSelected(null);
            setRange({ start, end });
            setRefresh((value) => value + 1);
          }}>
            <label className="grid gap-1 text-sm">Başlangıç
              <input type="date" required value={start} max={today} onChange={(event) => setStart(event.target.value)} className="rounded-md border border-slate-300 dark:border-border px-2 py-2" />
            </label>
            <label className="grid gap-1 text-sm">Bitiş
              <input type="date" required value={end} min={start} max={today} onChange={(event) => setEnd(event.target.value)} className="rounded-md border border-slate-300 dark:border-border px-2 py-2" />
            </label>
            <button type="submit" disabled={!validRange} className="rounded-lg bg-[#07616a] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Göster</button>
          </form>
          {loading && <p role="status" className="text-sm">Günlük kayıtlar yükleniyor…</p>}
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">Mesai kayıtları yüklenemedi. Tekrar Göster’e basın.</p>}
          {Object.keys(reports).length > 0 && (
            <>
              <div className="grid grid-cols-7 gap-1 text-center text-xs sm:gap-2">
                {WEEKDAYS.map((day) => <span key={day} className="py-1 font-medium text-slate-600 dark:text-muted-foreground">{day}</span>)}
                {Array.from({ length: offset }, (_, index) => <span key={index} />)}
                {dates.map((date) => {
                  const report = reports[date];
                  if (!report) return null;
                  const status = dayStatus(date, report);
                  const label = status === "leave" ? leaveLabel(report) : status === "complete" ? "Hedef tamamlandı" : status === "off" ? "Kayıt yok"
                    : `Eksik ${formatPdksDuration(report.remainingSeconds)}`;
                  return (
                    <button type="button" key={date} aria-pressed={selected === date}
                      aria-label={`${dateLabel.format(new Date(date))} · ${label}`}
                      title={label}
                      onClick={() => setSelected((current) => current === date ? null : date)}
                      className={`min-w-0 rounded-md border px-0.5 py-2 font-semibold aria-pressed:ring-2 aria-pressed:ring-[#07616a] ${status === "leave" ? "border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/40 text-violet-900 dark:text-violet-300" : status === "complete"
                        ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-300" : status === "short"
                          ? "border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-300" : "border-slate-200 dark:border-border bg-slate-50 dark:bg-muted text-slate-600 dark:text-muted-foreground"}`}>
                      {date.slice(8)}.{date.slice(5, 7)}
                      {status === "leave" && <span className="mt-1 block text-[9px]">İzinli</span>}
                      {status === "short" && <span className="mt-1 block text-[9px] tabular-nums sm:text-xs">{formatPdksDuration(report.remainingSeconds)}</span>}
                    </button>
                  );
                })}
              </div>
              {selected && <button type="button" onClick={() => setSelected(null)} className="text-sm font-semibold text-[#07616a] dark:text-primary">Tarih aralığındaki tüm günleri göster</button>}
              <div className="grid gap-2 lg:grid-cols-2">
                {cards.map((date) => reports[date] && <DayCard key={date} date={date} report={reports[date]} />)}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
