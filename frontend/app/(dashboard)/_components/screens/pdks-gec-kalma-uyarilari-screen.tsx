"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlarmClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  RefreshCw,
  Search,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import {
  fetchLateAlerts,
  formatLateMinutes,
  formatPdksTime,
  markLateAlertsSeen,
  type PdksLateAlert,
} from "@/lib/pdks";

import { hasPermission } from "../../_lib/permissions";

const WORKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum"];
const DAY_MS = 24 * 60 * 60 * 1000;

type SortKey = "count" | "minutes" | "name";

/** Bir kişinin bir haftadaki son durumu (aynı hafta birden çok uyarı olabilir) */
type WeekRow = {
  key: string;
  weekStart: string;
  employee: PdksLateAlert["employee"];
  lateCount: number;
  totalMinutes: number;
  days: PdksLateAlert["days"];
  isNew: boolean;
};

/* ---------- Tarih yardımcıları ---------- */

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function short(date: string): string {
  const [, m, d] = date.split("-");
  return `${d}.${m}`;
}

function weekRange(weekStart: string): string {
  return `${short(weekStart)} – ${short(addDays(weekStart, 4))}`;
}

/** İstanbul'a göre bu haftanın pazartesisi */
function currentWeekStart(): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7; // Pzt = 0
  return addDays(today, -weekday);
}

/* ---------- Veri hazırlama ---------- */

/** Aynı kişi + hafta için en yüksek sayılı uyarı esas alınır */
function toWeekRows(alerts: PdksLateAlert[]): WeekRow[] {
  const map = new Map<string, WeekRow>();
  for (const alert of alerts) {
    const key = `${alert.employee.id}-${alert.weekStart}`;
    const existing = map.get(key);
    const isNew = !alert.seenAt || Boolean(existing?.isNew);
    if (!existing || alert.lateCount > existing.lateCount) {
      map.set(key, {
        key,
        weekStart: alert.weekStart,
        employee: alert.employee,
        lateCount: alert.lateCount,
        totalMinutes: alert.days.reduce((sum, day) => sum + day.minutes, 0),
        days: alert.days,
        isNew,
      });
    } else if (isNew) {
      existing.isNew = true;
    }
  }
  return [...map.values()];
}

/** Gecikme dakikasına göre hücre rengi */
function heatClass(minutes: number): string {
  if (minutes >= 60) return "bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300";
  if (minutes >= 30) return "bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300";
  if (minutes >= 15) return "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300";
  return "bg-yellow-50 text-yellow-800 dark:bg-yellow-950/40 dark:text-yellow-300";
}

/**
 * Geç Kalma Uyarıları: haftada 3'ten fazla geç kalan personel için adminlere
 * düşen uyarılar. Yalnızca adminler görür. Sayfa açılınca hepsi görüldü sayılır.
 * Haftalık takvim: satırlar kişiler, sütunlar iş günleri; hücrede giriş saati ve gecikme.
 */
export function PdksGecKalmaUyarilariScreen() {
  const user = useSessionUser();
  const canOpenReport = hasPermission(user, "pdks:admin");
  const [alerts, setAlerts] = useState<PdksLateAlert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const [week, setWeek] = useState<string>(currentWeekStart);
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [sort, setSort] = useState<SortKey>("count");

  useEffect(() => {
    let cancelled = false;
    fetchLateAlerts()
      .then((list) => {
        if (cancelled) return;
        setAlerts(list);
        setError(null);
        // İlk açılışta bu hafta uyarı yoksa uyarısı olan son haftaya geç
        if (reload === 0 && !list.some((alert) => alert.weekStart === currentWeekStart())) {
          const latest = list.map((alert) => alert.weekStart).sort().at(-1);
          if (latest && latest >= addDays(currentWeekStart(), -56)) setWeek(latest);
        }
        // Liste geldikten sonra görüldü işaretlenir; yeni olanlar bu açılışta vurgulu kalır
        if (list.some((alert) => !alert.seenAt)) void markLateAlertsSeen().catch(() => {});
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Uyarılar yüklenemedi.");
      });
    return () => { cancelled = true; };
  }, [reload]);

  const rows = useMemo(() => toWeekRows(alerts ?? []), [alerts]);

  /** Seçilebilir haftalar: son 9 hafta (uyarılar 60 güne kadar tutuluyor) */
  const weeks = useMemo(() => {
    const thisWeek = currentWeekStart();
    return Array.from({ length: 9 }, (_, i) => addDays(thisWeek, -7 * (8 - i)));
  }, []);

  const countByWeek = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows) map.set(row.weekStart, (map.get(row.weekStart) ?? 0) + 1);
    return map;
  }, [rows]);
  const maxWeekCount = Math.max(1, ...countByWeek.values());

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
      .sort((a, b) => {
        if (sort === "name") {
          return `${a.employee.firstName} ${a.employee.lastName}`.localeCompare(`${b.employee.firstName} ${b.employee.lastName}`, "tr");
        }
        if (sort === "minutes") return b.totalMinutes - a.totalMinutes;
        return b.lateCount - a.lateCount || b.totalMinutes - a.totalMinutes;
      });
  }, [rows, week, department, query, sort]);

  const stats = useMemo(() => {
    const lateTotal = visible.reduce((sum, row) => sum + row.lateCount, 0);
    const minutesTotal = visible.reduce((sum, row) => sum + row.totalMinutes, 0);
    const top = [...visible].sort((a, b) => b.lateCount - a.lateCount || b.totalMinutes - a.totalMinutes)[0];
    return { people: visible.length, lateTotal, minutesTotal, top };
  }, [visible]);

  /** Günlere göre geç kalan kişi sayısı (seçili hafta, filtreli) */
  const perDay = useMemo(
    () =>
      WORKDAYS.map((_, i) => {
        const date = addDays(week, i);
        return visible.filter((row) => row.days.some((day) => day.date === date)).length;
      }),
    [visible, week],
  );
  const maxPerDay = Math.max(1, ...perDay);

  const weekIndex = weeks.indexOf(week);
  const isThisWeek = week === weeks[weeks.length - 1];

  return (
    <main className="w-full min-w-0 space-y-3 pb-6 text-[#142b43] dark:text-foreground">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
              <AlarmClock className="h-4 w-4" />
            </span>
            Geç Kalma Uyarıları
          </h1>
          <p className="mt-1 text-xs text-[#60748b] dark:text-muted-foreground">
            Bir hafta içinde 3 kereden fazla geç kalan personel. Uyarılar yalnızca adminlere gelir.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setReload((n) => n + 1)}
          className="flex h-8 items-center gap-1.5 rounded-lg bg-[#07616a] px-3 text-xs font-medium text-white hover:bg-[#064e56]"
        >
          <RefreshCw className="h-4 w-4" /> Yenile
        </button>
      </header>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {!alerts && !error && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#dce6eb] bg-white p-10 text-sm text-[#60748b] dark:border-border dark:bg-card">
          <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
        </div>
      )}

      {alerts && (
        <>
          {/* Haftalık şerit: her haftada kaç kişi uyarı aldı */}
          <section className="rounded-xl border border-[#dce6eb] bg-white p-3 shadow-sm dark:border-border dark:bg-card">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Önceki hafta"
                  disabled={weekIndex <= 0}
                  onClick={() => setWeek(weeks[weekIndex - 1])}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-[#dce6eb] hover:bg-[#f3f7f9] disabled:opacity-40 dark:border-border dark:hover:bg-accent"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-[120px] text-center text-sm font-semibold tabular-nums">{weekRange(week)}</span>
                <button
                  type="button"
                  aria-label="Sonraki hafta"
                  disabled={isThisWeek}
                  onClick={() => setWeek(weeks[weekIndex + 1])}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-[#dce6eb] hover:bg-[#f3f7f9] disabled:opacity-40 dark:border-border dark:hover:bg-accent"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              {!isThisWeek && (
                <button
                  type="button"
                  onClick={() => setWeek(weeks[weeks.length - 1])}
                  className="rounded-md border border-[#b9dde3] px-2 py-1 text-xs font-semibold text-[#07616a] hover:bg-[#e9f5f7] dark:border-border dark:text-primary dark:hover:bg-accent"
                >
                  Bu hafta
                </button>
              )}
            </div>

            <div className="grid grid-cols-9 gap-1">
              {weeks.map((w) => {
                const count = countByWeek.get(w) ?? 0;
                const selected = w === week;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setWeek(w)}
                    title={`${weekRange(w)}: ${count} kişi`}
                    className={`flex flex-col items-center gap-1 rounded-lg border px-1 pb-1 pt-2 text-[10px] transition-colors ${
                      selected
                        ? "border-[#07616a] bg-[#e9f5f7] dark:border-primary dark:bg-accent"
                        : "border-transparent hover:bg-[#f3f7f9] dark:hover:bg-accent/60"
                    }`}
                  >
                    <span className="flex h-10 w-full items-end justify-center">
                      <span
                        className={`w-3 rounded-t ${count ? "bg-amber-400 dark:bg-amber-500" : "bg-[#e3eaef] dark:bg-muted"}`}
                        style={{ height: count ? `${Math.max(15, (count / maxWeekCount) * 100)}%` : "4px" }}
                      />
                    </span>
                    <span className={`tabular-nums ${selected ? "font-semibold" : "text-[#60748b] dark:text-muted-foreground"}`}>
                      {short(w)}
                    </span>
                    <span className="font-semibold tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Özet kartları */}
          <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <StatCard icon={Users} label="Uyarı alan kişi" value={String(stats.people)} />
            <StatCard icon={AlarmClock} label="Toplam geç kalma" value={String(stats.lateTotal)} note="gün" />
            <StatCard icon={Clock} label="Toplam gecikme" value={formatLateMinutes(stats.minutesTotal)} />
            <StatCard
              icon={TrendingUp}
              label="En çok geç kalan"
              value={stats.top ? `${stats.top.employee.firstName} ${stats.top.employee.lastName}` : "—"}
              note={stats.top ? `${stats.top.lateCount} kez · ${formatLateMinutes(stats.top.totalMinutes)}` : undefined}
              small
            />
          </section>

          {/* Filtreler */}
          <section className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7c8da0]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Personel ara"
                className="h-9 w-full rounded-lg border border-[#dce6eb] bg-white pl-8 pr-3 text-sm outline-none focus:border-[#07616a] dark:border-border dark:bg-card"
              />
            </label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="h-9 rounded-lg border border-[#dce6eb] bg-white px-2 text-sm dark:border-border dark:bg-card"
            >
              <option value="">Tüm bölümler</option>
              {departments.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="h-9 rounded-lg border border-[#dce6eb] bg-white px-2 text-sm dark:border-border dark:bg-card"
            >
              <option value="count">En çok geç kalan</option>
              <option value="minutes">En uzun gecikme</option>
              <option value="name">Ada göre</option>
            </select>
          </section>

          {/* Haftalık takvim */}
          {visible.length === 0 ? (
            <div className="rounded-xl border border-[#dce6eb] bg-white p-10 text-center text-sm text-[#60748b] dark:border-border dark:bg-card">
              {rows.some((row) => row.weekStart === week)
                ? "Filtreye uyan kişi yok."
                : `${weekRange(week)} haftasında geç kalma uyarısı yok.`}
            </div>
          ) : (
            <section className="overflow-x-auto rounded-xl border border-[#dce6eb] bg-white shadow-sm dark:border-border dark:bg-card">
              <table className="w-full min-w-[760px] text-xs">
                <thead className="bg-[#f6f9fb] text-[11px] text-[#7c8da0] dark:bg-muted/40 dark:text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Personel</th>
                    {WORKDAYS.map((label, i) => (
                      <th key={label} className="px-1 py-2 text-center font-medium">
                        <div>{label} {short(addDays(week, i))}</div>
                        {/* O gün kaç kişi geç kaldı */}
                        <div className="mx-auto mt-1 h-1 w-12 overflow-hidden rounded bg-[#e3eaef] dark:bg-muted">
                          <div className="h-full bg-amber-400" style={{ width: `${(perDay[i] / maxPerDay) * 100}%` }} />
                        </div>
                        <div className="mt-0.5 tabular-nums">{perDay[i]} kişi</div>
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right font-medium">Toplam</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => {
                    const byDate = new Map(row.days.map((day) => [day.date, day]));
                    const lastDate = row.days[row.days.length - 1]?.date ?? row.weekStart;
                    return (
                      <tr key={row.key} className="border-t border-[#eef2f5] dark:border-border">
                        <td className="px-3 py-2 align-middle">
                          <div className="flex items-center gap-1.5 font-semibold">
                            {row.isNew && (
                              <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">Yeni</span>
                            )}
                            {row.employee.firstName} {row.employee.lastName}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#60748b] dark:text-muted-foreground">
                            {row.employee.departments.join(", ") || "Bölüm yok"}
                          </div>
                        </td>
                        {WORKDAYS.map((label, i) => {
                          const day = byDate.get(addDays(week, i));
                          return (
                            <td key={label} className="px-1 py-1.5 text-center align-middle">
                              {day ? (
                                <div
                                  className={`mx-auto flex w-[76px] flex-col rounded-md px-1 py-1 ${heatClass(day.minutes)}`}
                                  title={`Mesai ${day.shiftStart} · Giriş ${formatPdksTime(day.clockIn)}`}
                                >
                                  <span className="font-semibold tabular-nums">+{formatLateMinutes(day.minutes)}</span>
                                  <span className="text-[10px] tabular-nums opacity-80">{formatPdksTime(day.clockIn)}</span>
                                </div>
                              ) : (
                                <span className="text-[#c3ced8] dark:text-muted-foreground/50">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="px-3 py-2 text-right align-middle">
                          <div className="font-semibold tabular-nums">{row.lateCount} kez</div>
                          <div className="text-[11px] tabular-nums text-amber-700 dark:text-amber-300">
                            {formatLateMinutes(row.totalMinutes)}
                          </div>
                          {canOpenReport && (
                            <Link
                              href={`/csys/personel-takibi/${row.employee.id}?ay=${lastDate.slice(0, 7)}`}
                              className="mt-1 inline-block text-[11px] font-semibold text-[#07616a] hover:underline dark:text-primary"
                            >
                              Aylık Rapor
                            </Link>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}

          {/* Renk açıklaması */}
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#60748b] dark:text-muted-foreground">
            <span>Gecikme:</span>
            {[
              [5, "15 dk altı"],
              [15, "15–30 dk"],
              [30, "30–60 dk"],
              [60, "1 saat ve üzeri"],
            ].map(([minutes, label]) => (
              <span key={label} className="flex items-center gap-1">
                <span className={`inline-block h-3 w-3 rounded ${heatClass(minutes as number)}`} />
                {label}
              </span>
            ))}
          </div>
        </>
      )}
    </main>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  note,
  small = false,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  note?: string;
  small?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-[#dce6eb] bg-white px-3 py-2.5 shadow-sm dark:border-border dark:bg-card">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <div className="text-[11px] text-[#60748b] dark:text-muted-foreground">{label}</div>
        <div className={`truncate font-semibold tabular-nums ${small ? "text-sm" : "text-lg leading-tight"}`}>
          {value}
          {note && !small && <span className="ml-1 text-xs font-normal text-[#60748b] dark:text-muted-foreground">{note}</span>}
        </div>
        {note && small && <div className="truncate text-[11px] text-[#60748b] dark:text-muted-foreground">{note}</div>}
      </div>
    </div>
  );
}
