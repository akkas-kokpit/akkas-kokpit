"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  LoaderCircle,
  Plus,
  Search,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  formatPdksDuration,
  formatPdksTime,
  getPdksCalendar,
  getPdksEmployeeDay,
  type PdksCalendar,
  type PdksCalendarDay,
  type PdksCalendarDayKind,
  type PdksEvent,
  type PdksToday,
} from "@/lib/pdks";
import { cn } from "@/lib/utils";

import { ReportDrawer, Segmented } from "./reports-screen";

/* ---------- Tarih yardımcıları ("YYYY-MM-DD") ---------- */

const ALL = "all";
const WEEKDAYS = ["Pz", "Pt", "Sa", "Ça", "Pe", "Cu", "Ct"];

function istanbulToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
}

function monthDays(month: string): string[] {
  const [year, monthIndex] = month.split("-").map(Number);
  const count = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthIndex] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthIndex - 1 + delta, 1)).toISOString().slice(0, 7);
}

function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${month}-01T00:00:00Z`));
}

function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function dayLong(date: string): string {
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric", month: "long", weekday: "long", timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/** 9000 → "2 sa 30 dk" */
function hm(seconds: number): string {
  const total = Math.round(Math.abs(seconds) / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${seconds < 0 ? "−" : ""}${h ? `${h} sa ` : ""}${m || !h ? `${m} dk` : ""}`.trim();
}

/* ---------- Durumlar ---------- */

const KIND_LABEL: Record<PdksCalendarDayKind, string> = {
  COMPLETE: "Tamamlandı",
  INCOMPLETE: "Hedefin altında",
  ABSENT: "Gelmedi",
  LEAVE: "İzinli",
  OFF: "Hafta sonu / tatil",
  EXTRA: "Hafta sonu / tatilde çalıştı",
  IN_PROGRESS: "Devam ediyor",
  NOT_STARTED: "Henüz başlamadı",
};

const KIND_BADGE: Record<PdksCalendarDayKind, string> = {
  COMPLETE: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  INCOMPLETE: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  ABSENT: "bg-red-500/15 text-red-700 dark:text-red-300",
  LEAVE: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  OFF: "bg-muted text-muted-foreground",
  EXTRA: "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  IN_PROGRESS: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  NOT_STARTED: "bg-muted text-muted-foreground",
};

type Person = PdksCalendar["people"][number];
type Opened = { person: Person; date: string };

const personName = (person: Person) => `${person.firstName} ${person.lastName}`;

/** Satır özeti: hedefi tamamlanan gün / hedefi olan geçmiş gün (bugün bitmediyse sayılmaz) */
function rowTotals(person: Person) {
  let complete = 0;
  let expected = 0;
  let incomplete = 0;
  let net = 0;
  let target = 0;
  for (const day of Object.values(person.days)) {
    net += day.netSeconds;
    if (day.kind === "COMPLETE") { complete++; expected++; target += day.targetSeconds; }
    if (day.kind === "INCOMPLETE" || day.kind === "ABSENT") { incomplete++; expected++; target += day.targetSeconds; }
  }
  return { complete, expected, incomplete, net, target };
}

/* ---------- Ekran ---------- */

/**
 * Mesai Takvimi: satırlarda personel, sütunlarda ayın günleri. Hücrede o günün
 * durumu (hedef tamamlandı / altında / gelmedi / izin). Hücreye basınca o günün
 * detayı yan panelde açılır. Kapsam Tüm Personel Takibi ile aynıdır.
 */
export function PdksMesaiTakvimiScreen() {
  const [month, setMonth] = useState(() => istanbulToday().slice(0, 7));
  const [team, setTeam] = useState(ALL);
  const [query, setQuery] = useState("");
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const [data, setData] = useState<PdksCalendar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);

  const days = useMemo(() => monthDays(month), [month]);
  const isLoading = data?.month !== month && error === null;

  useEffect(() => {
    let cancelled = false;
    getPdksCalendar(month)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Mesai takvimi yüklenemedi.");
      });
    return () => { cancelled = true; };
  }, [month]);

  function changeMonth(next: string) {
    setError(null);
    setMonth(next);
  }

  const today = data?.today ?? istanbulToday();
  const holidays = useMemo(() => new Map((data?.holidays ?? []).map((h) => [h.date, h])), [data]);

  const teamTabs = useMemo(() => {
    const names = [...new Set((data?.people ?? []).flatMap((p) => p.departments))]
      .sort((a, b) => a.localeCompare(b, "tr"));
    return [
      ...(names.length > 1 ? [{ value: ALL, label: "Tümü" }] : []),
      ...names.map((name) => ({ value: name, label: name })),
    ];
  }, [data]);
  const activeTeam = teamTabs.some((tab) => tab.value === team) ? team : (teamTabs[0]?.value ?? ALL);

  const rows = useMemo(() => {
    const search = query.trim().toLocaleLowerCase("tr-TR");
    return (data?.people ?? [])
      .filter((p) => activeTeam === ALL || p.departments.includes(activeTeam))
      .filter((p) => !search || personName(p).toLocaleLowerCase("tr-TR").includes(search))
      .filter((p) => !onlyIncomplete || rowTotals(p).incomplete > 0)
      .sort((a, b) => personName(a).localeCompare(personName(b), "tr"));
  }, [data, activeTeam, query, onlyIncomplete]);

  const closeDrawer = useCallback(() => setOpened(null), []);

  return (
    <div className="flex flex-col gap-2">
      <header className="flex items-center justify-between gap-x-3">
        <div className="flex min-w-0 flex-col gap-x-3 sm:flex-row sm:items-baseline">
          <h1 className="text-base font-semibold tracking-tight sm:text-lg">Mesai Takvimi</h1>
          <Link
            href="/csys/personel-takibi"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            Tüm Personel Takibi
          </Link>
        </div>
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="icon" aria-label="Önceki ay"
            onClick={() => changeMonth(shiftMonth(month, -1))} className="size-8">
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <span className="min-w-24 text-center text-sm font-medium capitalize sm:min-w-28">{monthLabel(month)}</span>
          <Button type="button" variant="outline" size="icon" aria-label="Sonraki ay"
            onClick={() => changeMonth(shiftMonth(month, 1))}
            disabled={month >= istanbulToday().slice(0, 7)} className="size-8">
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          {month !== istanbulToday().slice(0, 7) && (
            <Button type="button" variant="ghost" onClick={() => changeMonth(istanbulToday().slice(0, 7))} className="h-8 px-2.5">
              Bu ay
            </Button>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {teamTabs.length > 1 && (
          <Segmented label="Bölüm" value={activeTeam} options={teamTabs} onChange={setTeam} />
        )}
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40 sm:h-8 sm:w-44 sm:flex-none">
            <Search className="size-3.5 shrink-0 text-subtle" aria-hidden />
            <span className="sr-only">Kişi ara</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Kişi ara"
              className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-subtle sm:text-xs"
            />
          </label>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-xs text-muted-foreground select-none hover:text-foreground">
            <input
              type="checkbox"
              checked={onlyIncomplete}
              onChange={(event) => setOnlyIncomplete(event.target.checked)}
              className="size-3.5 accent-teal-600"
            />
            <span className="sm:hidden">Eksikler</span>
            <span className="hidden sm:inline">Yalnız tamamlanmayanlar</span>
          </label>
        </div>
        {data?.scope === "TEAM" && (
          <span className="text-xs text-muted-foreground">Yönettiğiniz ekipler</span>
        )}
        <Legend />
      </div>

      {error ? (
        <p role="alert" className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden />
          {error}
        </p>
      ) : !data ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
          Yükleniyor…
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          {query || onlyIncomplete ? "Aramaya uyan kişi yok." : "Takvimde gösterilecek personel yok."}
        </p>
      ) : (
        <div className={cn(
          "relative max-h-[calc(100dvh-10.5rem)] overflow-auto overscroll-contain rounded-xl border border-border bg-card transition-opacity",
          isLoading && "opacity-60",
        )}>
          <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th scope="col" className="sticky top-0 left-0 z-30 w-28 min-w-28 border-r border-b border-border bg-card px-2.5 py-1 text-left font-semibold sm:w-48 sm:min-w-48">
                  Personel
                </th>
                {days.map((date) => {
                  const day = weekday(date);
                  const holiday = holidays.get(date);
                  const isOff = day === 0 || day === 6 || (holiday && !holiday.half);
                  const isToday = date === today;
                  return (
                    <th
                      key={date}
                      scope="col"
                      title={[dayLong(date), holiday?.name].filter(Boolean).join(" · ")}
                      className={cn(
                        "sticky top-0 z-20 w-[26px] min-w-[26px] border-b border-border px-0 py-0.5 text-center font-normal",
                        isOff ? "bg-muted" : "bg-card",
                        isToday && "bg-teal-500/15",
                      )}
                    >
                      <span className={cn("block text-[10px] leading-3 text-subtle", isToday && "font-semibold text-teal-700 dark:text-teal-300")}>
                        {WEEKDAYS[day]}
                      </span>
                      <span className={cn("block font-semibold tabular-nums", isOff && "text-muted-foreground", isToday && "text-teal-700 dark:text-teal-300")}>
                        {Number(date.slice(8))}
                      </span>
                    </th>
                  );
                })}
                <th
                  scope="col"
                  title="Günlük hedefi tamamlanan gün / hedefi olan gün (bugün bitmediyse sayılmaz)"
                  className="sticky top-0 right-0 z-30 w-16 min-w-16 border-b border-l border-border bg-card px-2 py-1 text-right font-semibold"
                >
                  Tamam
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((person) => {
                const totals = rowTotals(person);
                const allDone = totals.expected > 0 && totals.complete >= totals.expected;
                return (
                  <tr key={person.id} className="group">
                    <th
                      scope="row"
                      title={[personName(person), person.departments.join(", ")].filter(Boolean).join(" · ")}
                      className="sticky left-0 z-10 w-28 max-w-28 min-w-28 truncate border-r border-b border-border bg-card px-2.5 py-0 text-left font-medium group-hover:bg-secondary sm:w-48 sm:max-w-48 sm:min-w-48"
                    >
                      {personName(person)}
                      {activeTeam === ALL && person.departments.length > 0 && (
                        <span className="ml-1.5 hidden text-[10px] font-normal text-subtle sm:inline">
                          {person.departments.join(", ")}
                        </span>
                      )}
                    </th>
                    {days.map((date) => (
                      <td
                        key={date}
                        className={cn(
                          "h-7 border-b border-border p-0 text-center group-hover:bg-secondary/40",
                          (weekday(date) === 0 || weekday(date) === 6) && "bg-muted/60",
                        )}
                      >
                        <DayCell
                          day={person.days[date]}
                          label={`${personName(person)} · ${dayLong(date)}`}
                          onOpen={() => setOpened({ person, date })}
                        />
                      </td>
                    ))}
                    <td
                      title={`Net ${hm(totals.net)} · hedef ${hm(totals.target)}`}
                      className={cn(
                        "sticky right-0 z-10 border-b border-l border-border bg-card px-2 text-right font-medium tabular-nums group-hover:bg-secondary",
                        allDone ? "text-emerald-700 dark:text-emerald-300"
                          : totals.complete < totals.expected ? "text-warning" : "text-muted-foreground",
                      )}
                    >
                      {totals.complete}/{totals.expected}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {opened && data && (
        <ReportDrawer reportId={opened.person.id * 100 + Number(opened.date.slice(8))} onClose={closeDrawer}>
          {(close) => (
            <DayDetail
              opened={opened}
              pastDates={days.filter((d) => d <= today)}
              today={today}
              onMove={(date) => setOpened({ person: opened.person, date })}
              onClose={close}
            />
          )}
        </ReportDrawer>
      )}
    </div>
  );
}

/* ---------- Hücre ---------- */

function DayCell({ day, label, onOpen }: { day: PdksCalendarDay | undefined; label: string; onOpen: () => void }) {
  if (!day || day.kind === "OFF" || day.kind === "NOT_STARTED") return null;

  const title = [
    label,
    day.special ? `Özel çalışma günü ${day.special}` : null,
    KIND_LABEL[day.kind],
    day.netSeconds || day.targetSeconds
      ? `Net ${hm(day.netSeconds)}${day.targetSeconds ? ` / hedef ${hm(day.targetSeconds)}` : ""}`
      : null,
    day.lateMinutes ? `${day.lateMinutes} dk geç` : null,
    day.remote ? "Uzaktan" : null,
    day.leave,
  ].filter(Boolean).join("\n");

  const box = {
    COMPLETE: "bg-emerald-500 text-white",
    INCOMPLETE: "bg-amber-500 text-white",
    ABSENT: "border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
    LEAVE: "bg-violet-500 text-white",
    EXTRA: "bg-teal-600 text-white",
    IN_PROGRESS: "border border-sky-500/50 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    OFF: "",
    NOT_STARTED: "",
  }[day.kind];

  const icon = {
    COMPLETE: <Check className="size-3" strokeWidth={3} aria-hidden />,
    INCOMPLETE: "!",
    ABSENT: <X className="size-3" strokeWidth={3} aria-hidden />,
    LEAVE: "İ",
    EXTRA: <Plus className="size-3" strokeWidth={3} aria-hidden />,
    IN_PROGRESS: <span className="size-1.5 animate-pulse rounded-full bg-sky-500" aria-hidden />,
    OFF: null,
    NOT_STARTED: null,
  }[day.kind];

  return (
    <button
      type="button"
      onClick={onOpen}
      title={title}
      aria-label={title}
      className={cn(
        "relative mx-auto inline-flex size-5 items-center justify-center rounded-md text-[11px] font-semibold transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none",
        box,
        // Özel çalışma günü (ör. cumartesi mesaisi): mavi-yeşil çerçeve
        day.special && "ring-2 ring-teal-500 ring-offset-1 ring-offset-card",
      )}
    >
      {icon}
      {day.lateMinutes > 0 && (
        <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full border border-card bg-orange-500" aria-hidden />
      )}
    </button>
  );
}

function Legend() {
  const items = [
    { box: "bg-emerald-500 text-white", icon: <Check className="size-3" strokeWidth={3} />, label: "Tamamlandı" },
    { box: "bg-amber-500 text-white", icon: "!", label: "Hedefin altında" },
    { box: "border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300", icon: <X className="size-3" strokeWidth={3} />, label: "Gelmedi" },
    { box: "bg-violet-500 text-white", icon: "İ", label: "İzinli" },
    { box: "bg-teal-600 text-white", icon: <Plus className="size-3" strokeWidth={3} />, label: "Tatilde çalıştı" },
    { box: "relative", icon: <span className="size-2 rounded-full bg-orange-500" />, label: "Geç kaldı" },
    { box: "ring-2 ring-teal-500 ring-inset", icon: null, label: "Özel çalışma günü" },
    { box: "bg-muted", icon: null, label: "Hafta sonu / tatil" },
  ];
  return (
    <ul className="flex w-full flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground sm:ml-auto sm:w-auto sm:gap-x-3">
      {items.map((item) => (
        <li key={item.label} className="inline-flex items-center gap-1.5">
          <span className={cn("inline-flex size-4 items-center justify-center rounded text-[10px] font-semibold", item.box)} aria-hidden>
            {item.icon}
          </span>
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/* ---------- Gün detayı (yan panel) ---------- */

const LOCATION_TEXT: Record<string, string> = {
  INSIDE: "ofis konumunda",
  OUTSIDE: "ofis dışında",
  UNVERIFIED: "konum doğrulanamadı",
};

function eventText(event: PdksEvent) {
  const source = event.isRemote
    ? "uzaktan"
    : event.locationStatus ? `QR · ${LOCATION_TEXT[event.locationStatus] ?? event.locationStatus}` : "";
  const label = {
    CLOCK_IN: event.isRemote ? "Uzaktan mesai başladı" : event.locationStatus ? "QR ile giriş" : "Giriş",
    CLOCK_OUT: event.locationStatus ? "QR ile çıkış" : "Çıkış",
    BREAK_START: "Mola başladı",
    BREAK_END: "Moladan dönüldü",
  }[event.type];
  return { label, source };
}

function DayDetail({ opened, pastDates, today, onMove, onClose }: {
  opened: Opened;
  pastDates: string[];
  today: string;
  onMove: (date: string) => void;
  onClose: () => void;
}) {
  const { person, date } = opened;
  const summary = person.days[date];
  const [loaded, setLoaded] = useState<{ key: string; report: PdksToday } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const key = `${person.id}|${date}`;

  useEffect(() => {
    let cancelled = false;
    getPdksEmployeeDay(person.id, date)
      .then((report) => { if (!cancelled) setLoaded({ key, report }); })
      .catch((err: unknown) => {
        if (!cancelled) setFailed(err instanceof ApiError ? `${key}|${err.message}` : `${key}|Gün detayı yüklenemedi.`);
      });
    return () => { cancelled = true; };
  }, [person.id, date, key]);

  const report = loaded?.key === key ? loaded.report : null;
  const error = failed?.startsWith(`${key}|`) ? failed.slice(key.length + 1) : null;
  const index = pastDates.indexOf(date);
  const prev = index > 0 ? pastDates[index - 1] : null;
  const next = index >= 0 && index < pastDates.length - 1 ? pastDates[index + 1] : null;
  const target = summary?.targetSeconds ?? 0;
  const net = report?.netSeconds ?? summary?.netSeconds ?? 0;
  const diff = net - target;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{person.departments.join(", ")}</p>
          <h2 className="text-lg font-semibold">{personName(person)}</h2>
          <p className="text-sm text-muted-foreground capitalize">{dayLong(date)}</p>
        </div>
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="icon" aria-label="Önceki gün" disabled={!prev}
            onClick={() => prev && onMove(prev)} className="size-8">
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button type="button" variant="outline" size="icon" aria-label="Sonraki gün" disabled={!next}
            onClick={() => next && onMove(next)} className="size-8">
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label="Kapat" onClick={onClose} className="size-8">
            <X className="size-4" aria-hidden />
          </Button>
        </div>
      </div>

      {summary && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("rounded-md px-2 py-1 text-xs font-semibold", KIND_BADGE[summary.kind])}>
            {KIND_LABEL[summary.kind]}
          </span>
          {summary.lateMinutes > 0 && (
            <span className="rounded-md bg-orange-500/15 px-2 py-1 text-xs font-semibold text-orange-700 dark:text-orange-300">
              {summary.lateMinutes} dk geç
            </span>
          )}
          {summary.remote && (
            <span className="rounded-md bg-teal-500/15 px-2 py-1 text-xs font-semibold text-teal-700 dark:text-teal-300">Uzaktan</span>
          )}
          {summary.leave && (
            <span className="rounded-md bg-violet-500/15 px-2 py-1 text-xs font-semibold text-violet-700 dark:text-violet-300">{summary.leave}</span>
          )}
        </div>
      )}

      {target > 0 && (
        <div>
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Günlük hedef</span>
            <span className="tabular-nums">
              {hm(net)} / {hm(target)}
              <span className={cn("ml-2 font-semibold", diff < 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300")}>
                {diff < 0 ? `${hm(-diff)} eksik` : diff > 0 ? `${hm(diff)} fazla` : "tam"}
              </span>
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full", diff >= 0 ? "bg-emerald-500" : "bg-amber-500")}
              style={{ width: `${Math.min(100, Math.round((net / target) * 100))}%` }}
            />
          </div>
        </div>
      )}

      {error ? (
        <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">{error}</p>
      ) : !report ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden /> Yükleniyor…
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Mesai", report.shift?.startTime ? `${report.shift.startTime}–${report.shift.endTime ?? "—"}` : "—"],
              ["İlk giriş", report.firstClockIn ? formatPdksTime(report.firstClockIn) : "—"],
              // "Devam ediyor" yalnız bugün ve mesai açıksa; geçmiş günde çıkış yoksa "—"
              ["Son çıkış", report.lastClockOut ? formatPdksTime(report.lastClockOut) : report.firstClockIn && date === today ? "Devam ediyor" : "—"],
              ["Net çalışma", formatPdksDuration(report.netSeconds)],
              ["Hedef", target ? formatPdksDuration(target) : "—"],
              ["Mola", formatPdksDuration(report.breakSeconds)],
              ["Toplam süre", formatPdksDuration(report.grossSeconds)],
              ["Fark", target ? `${diff < 0 ? "−" : "+"}${formatPdksDuration(Math.abs(diff))}` : "—"],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-border px-3 py-2">
                <dt className="text-[11px] text-muted-foreground">{label}</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>

          <section>
            <h3 className="mb-1.5 text-sm font-semibold">Hareketler</h3>
            {report.events.length === 0 ? (
              <p className="text-sm text-muted-foreground">Bu gün kayıt yok.</p>
            ) : (
              <ol className="divide-y divide-border rounded-lg border border-border">
                {report.events.map((event) => {
                  const { label, source } = eventText(event);
                  return (
                    <li key={event.id} className="flex items-baseline gap-3 px-3 py-2 text-sm">
                      <span className="w-12 shrink-0 font-semibold tabular-nums">{formatPdksTime(event.occurredAt)}</span>
                      <span>{label}</span>
                      {source && <span className="text-xs text-muted-foreground">{source}</span>}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </>
      )}

      <Link
        href={`/csys/personel-takibi/${person.id}?ay=${date.slice(0, 7)}`}
        className="self-start text-sm font-medium text-teal-700 hover:underline dark:text-teal-300"
      >
        {personName(person)} · aylık raporu aç →
      </Link>
    </div>
  );
}
