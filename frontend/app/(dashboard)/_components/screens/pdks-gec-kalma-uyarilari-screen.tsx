"use client";

import { useEffect, useMemo, useState } from "react";
import { AlarmClock, ChevronLeft, ChevronRight, Loader2, RefreshCw, Search } from "lucide-react";

import { Segmented } from "./reports-screen";

import {
  fetchLateAlerts,
  fetchLateArrivals,
  formatLateMinutes,
  formatPdksTime,
  markLateAlertsSeen,
  type PdksLateAlert,
  type PdksLateArrival,
} from "@/lib/pdks";

const WORKDAYS = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma"];
const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const DAY_MS = 24 * 60 * 60 * 1000;
/** Şeritte gösterilen hafta sayısı (en çok 70 günlük veri istenebilir) */
const WEEK_COUNT = 9;

/** Bir kişinin bir haftadaki son durumu (aynı hafta birden çok uyarı olabilir) */
type WeekRow = {
  key: string;
  weekStart: string;
  employee: PdksLateArrival["employee"];
  lateCount: number;
  totalMinutes: number;
  maxMinutes: number;
  days: PdksLateArrival[];
  /** Haftalık sınırı aştı (uyarı gönderildi) */
  alerted: boolean;
  isNew: boolean;
};

/* ---------- Tarih yardımcıları ---------- */

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function dayMonth(date: string): string {
  const [, m, d] = date.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]}`;
}

function shortDate(date: string): string {
  const [, m, d] = date.split("-");
  return `${d}.${m}`;
}

/** "1 – 5 Aralık" ya da "29 Aralık – 2 Ocak" */
function weekTitle(weekStart: string): string {
  const end = addDays(weekStart, 4);
  return weekStart.slice(5, 7) === end.slice(5, 7)
    ? `${Number(weekStart.slice(8))} – ${dayMonth(end)}`
    : `${dayMonth(weekStart)} – ${dayMonth(end)}`;
}

/** İstanbul'a göre bu haftanın pazartesisi */
function currentWeekStart(): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7; // Pzt = 0
  return addDays(today, -weekday);
}

/* ---------- Veri hazırlama ---------- */

/** Geç kalınan günler kişi + hafta olarak toplanır; görülmemiş uyarısı olan hafta "Yeni" */
function toWeekRows(arrivals: PdksLateArrival[], alerts: PdksLateAlert[], weeklyLimit: number): WeekRow[] {
  const unseen = new Set(alerts.filter((a) => !a.seenAt).map((a) => `${a.employee.id}-${a.weekStart}`));
  const map = new Map<string, WeekRow>();
  for (const day of arrivals) {
    const key = `${day.employee.id}-${day.weekStart}`;
    const row = map.get(key) ?? {
      key,
      weekStart: day.weekStart,
      employee: day.employee,
      lateCount: 0,
      totalMinutes: 0,
      maxMinutes: 0,
      days: [],
      alerted: false,
      isNew: unseen.has(key),
    };
    row.days.push(day);
    row.lateCount += 1;
    row.totalMinutes += day.minutes;
    row.maxMinutes = Math.max(row.maxMinutes, day.minutes);
    row.alerted = row.lateCount > weeklyLimit;
    map.set(key, row);
  }
  return [...map.values()];
}

/** Gecikmeye göre renk: 15 dk'ya kadar yeşil, 16–25 sarı, 26–40 turuncu, 40 dk üzeri kırmızı */
function heatClass(minutes: number): string {
  if (minutes > 40) return "bg-red-600 text-white shadow-sm";
  if (minutes > 25) return "bg-orange-500 text-white shadow-sm";
  if (minutes > 15) return "bg-amber-300 text-amber-950";
  return "bg-emerald-500 text-white";
}

function severityBorder(minutes: number): string {
  if (minutes > 40) return "border-l-red-600";
  if (minutes > 25) return "border-l-orange-500";
  if (minutes > 15) return "border-l-amber-300";
  return "border-l-emerald-500";
}

/**
 * Geç Kalma Uyarıları: seçilen haftada geç kalan herkes. Yalnızca "Geç kalma
 * uyarılarını görüntüle" izni verilenler görür (Yetkilendirme). Hafta hafta
 * gezilir; tabloda kişiler ve Pzt–Cum günleri, hücrede giriş saati ve gecikme
 * (yeşil / sarı / turuncu / kırmızı). Haftalık sınırı aşanlar "Uyarı" ile işaretlenir.
 * Sayfa açılınca uyarılar görüldü sayılır.
 */
export function PdksGecKalmaUyarilariScreen() {
  const [alerts, setAlerts] = useState<PdksLateAlert[] | null>(null);
  const [arrivals, setArrivals] = useState<{ weeklyLimit: number; items: PdksLateArrival[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const [week, setWeek] = useState<string>(currentWeekStart);
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");

  useEffect(() => {
    let cancelled = false;
    const thisWeek = currentWeekStart();
    Promise.all([
      fetchLateAlerts(),
      fetchLateArrivals(addDays(thisWeek, -7 * (WEEK_COUNT - 1)), addDays(thisWeek, 6)),
    ])
      .then(([list, late]) => {
        if (cancelled) return;
        setAlerts(list);
        setArrivals(late);
        setError(null);
        // İlk açılışta bu hafta geç kalan yoksa geç kalanı olan son haftaya geç
        if (reload === 0 && !late.items.some((day) => day.weekStart === thisWeek)) {
          const latest = late.items.map((day) => day.weekStart).sort().at(-1);
          if (latest) setWeek(latest);
        }
        // Liste geldikten sonra görüldü işaretlenir; yeni olanlar bu açılışta vurgulu kalır
        if (list.some((alert) => !alert.seenAt)) void markLateAlertsSeen().catch(() => {});
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Uyarılar yüklenemedi.");
      });
    return () => { cancelled = true; };
  }, [reload]);

  const weeklyLimit = arrivals?.weeklyLimit ?? 3;
  const rows = useMemo(
    () => toWeekRows(arrivals?.items ?? [], alerts ?? [], weeklyLimit),
    [arrivals, alerts, weeklyLimit],
  );

  const weeks = useMemo(() => {
    const thisWeek = currentWeekStart();
    return Array.from({ length: WEEK_COUNT }, (_, i) => addDays(thisWeek, -7 * (WEEK_COUNT - 1 - i)));
  }, []);

  const countByWeek = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows) map.set(row.weekStart, (map.get(row.weekStart) ?? 0) + 1);
    return map;
  }, [rows]);

  const departments = useMemo(
    () => [...new Set(rows.flatMap((row) => row.employee.departments))].sort((a, b) => a.localeCompare(b, "tr")),
    [rows],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return rows
      .filter((row) => row.weekStart === week)
      .filter((row) => !department || row.employee.departments.includes(department))
      .filter((row) =>
        !q || `${row.employee.firstName} ${row.employee.lastName}`.toLocaleLowerCase("tr-TR").includes(q),
      )
      .sort((a, b) => b.lateCount - a.lateCount || b.maxMinutes - a.maxMinutes || b.totalMinutes - a.totalMinutes);
  }, [rows, week, department, query]);

  const totalLate = visible.reduce((sum, row) => sum + row.lateCount, 0);
  const totalMinutes = visible.reduce((sum, row) => sum + row.totalMinutes, 0);

  const weekIndex = weeks.indexOf(week);
  const isThisWeek = week === weeks[weeks.length - 1];

  return (
    <main className="w-full min-w-0 space-y-2 pb-6 text-[#142b43] dark:text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-1.5 text-base font-semibold sm:text-lg">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
            <AlarmClock className="h-3.5 w-3.5" />
          </span>
          Geç Kalma Uyarıları
        </h1>
        <button
          type="button"
          onClick={() => setReload((n) => n + 1)}
          className="flex h-7 items-center gap-1 rounded-md border border-[#dce6eb] bg-white px-2.5 text-xs font-medium hover:bg-[#f3f7f9] dark:border-border dark:bg-card dark:hover:bg-accent"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Yenile
        </button>
      </header>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {(!alerts || !arrivals) && !error && (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-[#dce6eb] bg-white p-6 text-xs text-[#60748b] dark:border-border dark:bg-card">
          <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
        </div>
      )}

      {alerts && arrivals && (
        <section className="overflow-hidden rounded-xl border border-[#dce6eb] bg-white shadow-sm dark:border-border dark:bg-card">
          {/* Hafta başlığı */}
          <div className="flex items-center justify-between gap-2 bg-[#07616a] px-2 py-1.5 text-white sm:px-3">
            <button
              type="button"
              aria-label="Önceki hafta"
              disabled={weekIndex <= 0}
              onClick={() => setWeek(weeks[weekIndex - 1])}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="text-center">
              <div className="text-sm font-semibold sm:text-base">{weekTitle(week)}</div>
              <div className="text-[11px] text-white/80">
                {isThisWeek ? "Bu hafta" : `${week.slice(0, 4)} · ${weeks.length - 1 - weekIndex} hafta önce`}
                {visible.length > 0 &&
                  ` · ${visible.length} kişi · ${totalLate} geç kalma · ${formatLateMinutes(totalMinutes)}`}
              </div>
            </div>
            <button
              type="button"
              aria-label="Sonraki hafta"
              disabled={isThisWeek}
              onClick={() => setWeek(weeks[weekIndex + 1])}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Hafta seçici: her haftada kaç kişi */}
          <div className="flex gap-1 overflow-x-auto border-b border-[#eef2f5] px-1.5 py-1 dark:border-border">
            {weeks.map((w) => {
              const count = countByWeek.get(w) ?? 0;
              const selected = w === week;
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWeek(w)}
                  className={`flex min-w-[52px] flex-1 flex-col items-center rounded-md px-1.5 py-0.5 text-[11px] transition-colors ${
                    selected
                      ? "bg-[#e9f5f7] font-semibold text-[#07616a] ring-1 ring-[#07616a] dark:bg-accent dark:text-primary dark:ring-primary"
                      : "text-[#60748b] hover:bg-[#f3f7f9] dark:text-muted-foreground dark:hover:bg-accent/60"
                  }`}
                >
                  <span className="tabular-nums">{shortDate(w)}</span>
                  <span
                    className={`rounded-full px-1.5 text-[10px] font-semibold tabular-nums ${
                      count ? "bg-amber-500 text-white" : "text-[#b4c1cc] dark:text-muted-foreground/60"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Filtreler */}
          <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 sm:px-3">
            <label className="relative min-w-[160px] flex-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7c8da0]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Personel ara"
                className="h-7 w-full rounded-md border border-[#dce6eb] bg-white pl-7 pr-2 text-xs outline-none focus:border-[#07616a] dark:border-border dark:bg-card"
              />
            </label>
            {/* Bölüm seçimi: Mesai Takvimi'ndeki gibi sekmeler */}
            {departments.length > 1 && (
              <Segmented
                label="Bölüm"
                value={department}
                options={[{ value: "", label: "Tümü" }, ...departments.map((d) => ({ value: d, label: d }))]}
                onChange={setDepartment}
              />
            )}
            <ul className="flex w-full flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-[#60748b] sm:ml-auto sm:w-auto dark:text-muted-foreground">
              <li className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded bg-emerald-500" />15 dk&apos;ya kadar</li>
              <li className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded bg-amber-300" />16–25 dk</li>
              <li className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded bg-orange-500" />26–40 dk</li>
              <li className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded bg-red-600" />40 dk üzeri</li>
              <li className="inline-flex items-center gap-1.5">
                <span className="rounded bg-red-600 px-1 text-[9px] font-bold text-white">UYARI</span>
                Haftada {weeklyLimit}&apos;ten fazla
              </li>
            </ul>
          </div>

          {/* Haftalık takvim */}
          {visible.length === 0 ? (
            <div className="px-3 pb-6 pt-4 text-center text-xs text-[#60748b] dark:text-muted-foreground">
              {rows.some((row) => row.weekStart === week)
                ? "Filtreye uyan kişi yok."
                : "Bu hafta geç kalan yok."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-xs">
                <thead className="border-y border-[#eef2f5] bg-[#f6f9fb] text-xs text-[#60748b] dark:border-border dark:bg-muted/40 dark:text-muted-foreground">
                  <tr className="text-[11px]">
                    <th className="px-2.5 py-1 text-left font-medium">Personel</th>
                    {WORKDAYS.map((label, i) => (
                      <th key={label} className="px-0.5 py-1 text-center font-medium">
                        <div>{label}</div>
                        <div className="text-[10px] font-normal tabular-nums">{shortDate(addDays(week, i))}</div>
                      </th>
                    ))}
                    <th className="px-2.5 py-1 text-right font-medium">Toplam</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => {
                    const byDate = new Map(row.days.map((day) => [day.date, day]));
                    return (
                      <tr
                        key={row.key}
                        className={`border-t border-[#eef2f5] first:border-t-0 dark:border-border ${row.alerted ? "bg-red-50/60 dark:bg-red-950/20" : ""}`}
                      >
                        <td className={`border-l-4 px-2.5 py-1 align-middle ${severityBorder(row.maxMinutes)}`}>
                          <div className="flex items-center gap-1 font-semibold">
                            {row.employee.firstName} {row.employee.lastName}
                            {row.alerted && (
                              <span className="rounded bg-red-600 px-1 text-[9px] font-bold uppercase text-white">Uyarı</span>
                            )}
                            {row.isNew && (
                              <span className="rounded bg-amber-500 px-1 text-[9px] font-bold uppercase text-white">Yeni</span>
                            )}
                          </div>
                          {row.employee.departments.length > 0 && (
                            <div className="text-[10px] text-[#60748b] dark:text-muted-foreground">
                              {row.employee.departments.join(", ")}
                            </div>
                          )}
                        </td>
                        {WORKDAYS.map((label, i) => {
                          const day = byDate.get(addDays(week, i));
                          return (
                            <td key={label} className="px-0.5 py-1 text-center align-middle">
                              {day ? (
                                <div
                                  className={`mx-auto w-[68px] rounded-md px-1 py-0.5 ${heatClass(day.minutes)}`}
                                  title={`Mesai ${day.shiftStart} · Giriş ${formatPdksTime(day.clockIn)}`}
                                >
                                  <div className="font-semibold tabular-nums">{formatPdksTime(day.clockIn)}</div>
                                  <div className="text-[10px] leading-tight tabular-nums">+{formatLateMinutes(day.minutes)}</div>
                                </div>
                              ) : (
                                <span className="text-[#c3ced8] dark:text-muted-foreground/50">·</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="px-2.5 py-1 text-right align-middle">
                          <div className={`font-semibold tabular-nums ${row.alerted ? "text-red-600 dark:text-red-400" : ""}`}>
                            {row.lateCount} kez
                          </div>
                          <div className="text-[10px] tabular-nums text-[#60748b] dark:text-muted-foreground">
                            {formatLateMinutes(row.totalMinutes)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
