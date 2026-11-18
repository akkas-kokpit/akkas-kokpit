"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Search,
  StickyNote,
  UserPlus,
} from "lucide-react";

import { paginate, Pagination } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { fullName, todayInIstanbul } from "@/lib/assignments";
import {
  addDays,
  dayOfMonth,
  formatWeekRange,
  formatWeekdayShort,
  startOfWeek,
} from "@/lib/daily-entries";
import {
  fetchWeeklyReport,
  formatMinutes,
  passengerLabel,
  rangeInDay,
  type ReportVehicle,
  type UsageSegment,
  type WeeklyReport,
} from "@/lib/daily-reports";
import { cn } from "@/lib/utils";

import { PlateBadge } from "./assignments/plate-badge";
import {
  ActivityList,
  CancellationsTable,
  ErrorNote,
  ExportButton,
} from "./car-reports/report-parts";

/** Kişinin bir gün kullandığı bir araç */
type DayUsage = { vehicle: ReportVehicle; segment: UsageSegment };

type PersonWeek = {
  id: number;
  name: string;
  /** Gün → o gün kullandığı araçlar */
  days: Map<string, DayUsage[]>;
  /** Araç kullandığı gün sayısı */
  dayCount: number;
  /** Değişken araçlardaki toplam kullanım (dakika) */
  poolMinutes: number;
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Mesai bitişi: bundan sonra da kullanılan değişken araçlara "akşam" etiketi */
const WORK_END_HOUR = 18;

function dayStartOf(date: string) {
  return Date.parse(`${date}T00:00:00+03:00`);
}

/** Değişken araç kullanımı mesai bitişinden sonraya taşıyor mu? */
function runsIntoEvening(segment: UsageSegment, date: string) {
  const dayStart = dayStartOf(date);
  const from = Date.parse(segment.from);
  const to = Date.parse(segment.to);
  const isAllDay = from <= dayStart && to >= dayStart + DAY_MS;
  return !isAllDay && to > dayStart + WORK_END_HOUR * HOUR_MS;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toLocaleUpperCase("tr-TR"))
    .join("");
}

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

/** Kişi adında ya da o hafta kullandığı plakalarda arar */
function matchesSearch(person: PersonWeek, query: string) {
  if (!query) return true;
  const plates = [...person.days.values()].flatMap((list) =>
    list.map((usage) => usage.vehicle.plate),
  );
  return [person.name, ...plates].some((text) =>
    toSearchText(text).includes(query),
  );
}

function isWeekend(date: string) {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/** Araç bazlı haftalık veriyi kişi × gün tablosuna çevirir */
function buildPeople(report: WeeklyReport): PersonWeek[] {
  const people = new Map<number, PersonWeek>();
  const poolMinutes = new Map(
    report.people.map((p) => [p.user.id, p.poolMinutes]),
  );

  for (const row of report.vehicles) {
    for (const day of row.days) {
      for (const segment of day.segments) {
        const person = people.get(segment.user.id) ?? {
          id: segment.user.id,
          name: fullName(segment.user),
          days: new Map<string, DayUsage[]>(),
          dayCount: 0,
          poolMinutes: poolMinutes.get(segment.user.id) ?? 0,
        };

        const list = person.days.get(day.date) ?? [];
        list.push({ vehicle: row.vehicle, segment });
        person.days.set(day.date, list);
        people.set(segment.user.id, person);
      }
    }
  }

  return [...people.values()]
    .map((person) => {
      for (const list of person.days.values()) {
        list.sort(
          (a, b) => Date.parse(a.segment.from) - Date.parse(b.segment.from),
        );
      }
      return { ...person, dayCount: person.days.size };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

export function WeeklyReportScreen() {
  const [today] = useState(todayInIstanbul);
  const thisWeek = startOfWeek(today);
  const [weekStart, setWeekStart] = useState(thisWeek);
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const requestRef = useRef(0);
  const dateInputRef = useRef<HTMLInputElement>(null);

  function openCalendar() {
    const input = dateInputRef.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
      input.click();
    }
  }

  useEffect(() => {
    const requestId = ++requestRef.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsLoading(true);

    fetchWeeklyReport(weekStart)
      .then((result) => {
        if (requestId !== requestRef.current) return;
        setReport(result);
        setError(null);
      })
      .catch((err) => {
        if (requestId !== requestRef.current) return;
        setError(err instanceof Error ? err.message : "Rapor yüklenemedi.");
      })
      .finally(() => {
        if (requestId === requestRef.current) setIsLoading(false);
      });
  }, [weekStart]);

  const people = useMemo(() => (report ? buildPeople(report) : []), [report]);
  const filtered = people.filter((person) =>
    matchesSearch(person, toSearchText(search)),
  );
  const { pageRows, pageCount, currentPage, pageStart } = paginate(
    filtered,
    page,
  );

  function changeWeek(next: string) {
    setWeekStart(next);
    setPage(1);
  }

  const unusedCount = report ? report.totals.vehicles - report.totals.used : 0;

  return (
    <div className="flex flex-col gap-5">
      {/* Başlık ve hafta seçimi */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[26px]">
            Haftalık araç raporu
          </h1>
          {report && (
            <p className="text-sm text-muted-foreground">
              {people.length} kişi · {report.totals.used} araç kullanıldı
              {unusedCount > 0 && ` · ${unusedCount} araç hiç kullanılmadı`}
            </p>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="flex h-9 flex-1 items-center rounded-lg border border-border bg-popover sm:flex-none">
            <button
              type="button"
              aria-label="Önceki hafta"
              onClick={() => changeWeek(addDays(weekStart, -7))}
              className="flex h-full w-9 items-center justify-center rounded-l-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>

            {/* Tarihe tıklayınca takvim açılır; seçilen günün haftası gelir */}
            <div className="relative h-full min-w-0 flex-1 border-x border-border sm:flex-none">
              <button
                type="button"
                aria-label="Takvimden hafta seç"
                onClick={openCalendar}
                className="flex h-full w-full min-w-0 items-center justify-center gap-2 px-3 text-sm font-medium hover:bg-secondary sm:justify-start"
              >
                <CalendarDays
                  className="size-4 text-muted-foreground"
                  aria-hidden
                />
                <span className="truncate">{formatWeekRange(weekStart)}</span>
                {weekStart === thisWeek && (
                  <span className="text-xs font-normal text-muted-foreground">
                    Bu hafta
                  </span>
                )}
              </button>
              <input
                ref={dateInputRef}
                type="date"
                tabIndex={-1}
                aria-hidden
                value={weekStart}
                onChange={(e) =>
                  e.target.value && changeWeek(startOfWeek(e.target.value))
                }
                className="pointer-events-none absolute bottom-0 left-0 h-0 w-full opacity-0"
              />
            </div>

            <button
              type="button"
              aria-label="Sonraki hafta"
              onClick={() => changeWeek(addDays(weekStart, 7))}
              className="flex h-full w-9 items-center justify-center rounded-r-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>

          {weekStart !== thisWeek && (
            <Button
              variant="outline"
              onClick={() => changeWeek(thisWeek)}
              className="h-9"
            >
              Bu hafta
            </Button>
          )}
          <ExportButton kind="weekly" value={weekStart} />
        </div>
      </div>

      {error && <ErrorNote message={error} />}

      {!report && isLoading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Rapor yükleniyor...
        </p>
      )}

      {report && (
        <div
          aria-busy={isLoading}
          className={cn(
            // @container: kart/tablo seçimi pencereye değil, alanın gerçek genişliğine göre
            "@container flex flex-col gap-3 transition-opacity",
            isLoading && "opacity-60",
          )}
        >
          {/* Arama: kişi adı ya da plaka */}
          <div className="flex h-10 max-w-md items-center gap-2.5 rounded-lg border border-input bg-popover px-3 focus-within:border-ring">
            <Search className="size-4 text-subtle" aria-hidden />
            <label htmlFor="weekly-search" className="sr-only">
              Kişi veya plaka ara
            </label>
            <input
              id="weekly-search"
              type="search"
              placeholder="Kişi veya plaka ara"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
            />
          </div>

          {/* Kişi × gün */}
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {/* Dar alan (telefon, tablet): kişi başına kart */}
            <ul className="divide-y divide-secondary @5xl:hidden">
              {pageRows.length === 0 ? (
                <li className="px-4 py-10 text-center text-[13px] text-muted-foreground">
                  {people.length === 0
                    ? "Bu hafta kimseye araç verilmemiş."
                    : "Aramaya uygun kişi bulunamadı."}
                </li>
              ) : (
                pageRows.map((person) => (
                  <PersonWeekCard
                    key={person.id}
                    person={person}
                    days={report.days}
                    today={today}
                  />
                ))
              )}
            </ul>

            {/* Geniş alan: kişi × gün tablosu */}
            <div className="hidden max-h-[calc(100dvh-240px)] min-h-[280px] overflow-auto @5xl:block">
              <table className="w-full min-w-[1180px] table-fixed border-collapse text-[13px]">
                <thead>
                  <tr className="text-left text-xs text-subtle">
                    <th
                      scope="col"
                      className="sticky top-0 left-0 z-20 w-[190px] bg-card px-3 py-1.5 font-medium shadow-[inset_0_-1px_0_var(--border)]"
                    >
                      Kişi
                    </th>
                    {report.days.map((day) => (
                      <th
                        key={day}
                        scope="col"
                        className={cn(
                          "sticky top-0 z-10 bg-card px-2 py-1.5 font-medium shadow-[inset_0_-1px_0_var(--border)]",
                          day === today && "text-foreground",
                        )}
                      >
                        <span
                          className={cn(
                            "inline-flex items-center gap-1",
                            day === today &&
                            "rounded-md bg-accent px-1.5 text-accent-foreground",
                          )}
                        >
                          {formatWeekdayShort(day)} {dayOfMonth(day)}
                        </span>
                      </th>
                    ))}
                    <th
                      scope="col"
                      className="sticky top-0 z-10 w-[110px] bg-card px-3 py-1.5 font-medium shadow-[inset_0_-1px_0_var(--border)]"
                    >
                      Toplam
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={report.days.length + 2}
                        className="px-3.5 py-10 text-center text-muted-foreground"
                      >
                        {people.length === 0
                          ? "Bu hafta kimseye araç verilmemiş."
                          : "Aramaya uygun kişi bulunamadı."}
                      </td>
                    </tr>
                  ) : (
                    pageRows.map((person) => (
                      <tr
                        key={person.id}
                        className="border-b border-secondary align-middle last:border-b-0"
                      >
                        <td className="sticky left-0 z-[5] bg-card px-3 py-1">
                          <div className="flex items-center gap-2">
                            <span
                              aria-hidden
                              className="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent text-[9px] font-semibold text-accent-foreground"
                            >
                              {initials(person.name)}
                            </span>
                            <span
                              className="truncate font-medium"
                              title={person.name}
                            >
                              {person.name}
                            </span>
                          </div>
                        </td>

                        {report.days.map((day) => (
                          <td
                            key={day}
                            className={cn(
                              "px-2 py-1",
                              isWeekend(day) && "bg-secondary/40",
                              day === today && "bg-accent/25",
                            )}
                          >
                            <DayCell
                              usages={person.days.get(day) ?? []}
                              date={day}
                            />
                          </td>
                        ))}

                        <td className="whitespace-nowrap px-3 py-1 text-xs">
                          <span className="font-medium">
                            {person.dayCount} gün
                          </span>
                          {person.poolMinutes > 0 && (
                            <span
                              className="ml-1.5 text-[11px] text-muted-foreground"
                              title="Değişken araçlardaki toplam kullanım"
                            >
                              {formatMinutes(person.poolMinutes)}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {filtered.length > 0 && (
              <Pagination
                page={currentPage}
                pageCount={pageCount}
                from={pageStart + 1}
                to={pageStart + pageRows.length}
                total={filtered.length}
                unit="kişi"
                onChange={setPage}
              />
            )}
          </div>

          {/* İkincil bilgiler: kapalı gelir, istenirse açılır */}
          <Collapsible
            title="İptal edilen atamalar"
            count={report.totals.cancellations}
          >
            <CancellationsTable items={report.cancellations} />
          </Collapsible>
          <Collapsible title="Haftanın işlemleri" count={report.totals.changes}>
            <ActivityList items={report.activity} showDate />
          </Collapsible>
        </div>
      )}
    </div>
  );
}

/**
 * Dar ekranda bir kişinin haftası: üstte 7 günlük şerit (dolu günler renkli),
 * altında sadece araç kullandığı günler.
 */
function PersonWeekCard({
  person,
  days,
  today,
}: {
  person: PersonWeek;
  days: string[];
  today: string;
}) {
  const usedDays = days.filter((day) => (person.days.get(day) ?? []).length > 0);

  return (
    <li className="flex flex-col gap-2 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-accent-foreground"
        >
          {initials(person.name)}
        </span>
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
          {person.name}
        </span>
        <span className="shrink-0 text-xs">
          <span className="font-medium">{person.dayCount} gün</span>
          {person.poolMinutes > 0 && (
            <span
              className="ml-1.5 text-[11px] text-muted-foreground"
              title="Değişken araçlardaki toplam kullanım"
            >
              {formatMinutes(person.poolMinutes)}
            </span>
          )}
        </span>
      </div>

      {/* Haftanın 7 günü: araç kullanılan gün dolu */}
      <div className="grid grid-cols-7 gap-1 pl-9">
        {days.map((day) => {
          const used = (person.days.get(day) ?? []).length > 0;
          return (
            <span
              key={day}
              className={cn(
                "flex h-6 flex-col items-center justify-center rounded text-[10px] leading-none",
                used
                  ? "bg-primary font-medium text-primary-foreground"
                  : isWeekend(day)
                    ? "bg-secondary/60 text-subtle"
                    : "bg-secondary/30 text-subtle",
                day === today && "ring-2 ring-ring ring-offset-1",
              )}
            >
              {formatWeekdayShort(day)}
            </span>
          );
        })}
      </div>

      {/* Sadece dolu günlerin ayrıntısı */}
      <ul className="flex flex-col gap-1.5 pl-9">
        {usedDays.map((day) => (
          <li key={day} className="flex gap-2">
            <span
              className={cn(
                "w-12 shrink-0 pt-0.5 text-[11px] font-medium text-muted-foreground",
                day === today && "text-ring",
              )}
            >
              {formatWeekdayShort(day)} {dayOfMonth(day)}
            </span>
            <div className="min-w-0 flex-1">
              <DayCell usages={person.days.get(day) ?? []} date={day} />
            </div>
          </li>
        ))}
      </ul>
    </li>
  );
}

/**
 * Bir kişinin bir günü: kullandığı araç(lar), saat, açıklama, ilave kişiler
 * ve o güne ait yönetici notu. Uzun yazılar kesilir, tamamı üzerine gelince.
 */
function DayCell({ usages, date }: { usages: DayUsage[]; date: string }) {
  if (usages.length === 0) {
    return <span className="text-xs text-subtle">—</span>;
  }

  return (
    <ul className="flex flex-col gap-1">
      {usages.map(({ vehicle, segment }) => {
        const passengers = (segment.passengers ?? [])
          .map(passengerLabel)
          .join(", ");
        const managerNote = segment.note?.trim() ?? "";
        return (
          <li
            key={`${segment.assignmentId}-${segment.from}`}
            title={
              [
                vehicle.brandModel,
                segment.description ?? "Kayıt girilmedi",
                passengers ? `İlave kişi: ${passengers}` : null,
                managerNote ? `Yönetici notu: ${managerNote}` : null,
              ]
                .filter(Boolean)
                .join("\n") || undefined
            }
            className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5"
          >
            <PlateBadge plate={vehicle.plate} />
            <span className="flex flex-wrap items-center gap-1">
              <span className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                {rangeInDay(segment, date)}
              </span>
              {vehicle.usageType === "POOL" && runsIntoEvening(segment, date) && (
                <span className="rounded bg-violet-100 px-1 text-[10px] leading-4 text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                  akşam
                </span>
              )}
              {segment.kind === "TEMPORARY" && (
                <span className="rounded border border-border px-1 text-[10px] leading-4 text-subtle">
                  geçici
                </span>
              )}
            </span>
            {/* Açıklama (bölge): tek satırda kesilir, tamamı üzerine gelince */}
            {segment.description && (
              <span className="w-full truncate text-[11px] leading-4 text-foreground/80">
                {segment.description}
              </span>
            )}
            {/* Araçla birlikte gidenler */}
            {passengers && (
              <span className="flex w-full min-w-0 items-center gap-1 text-[11px] font-medium leading-4 text-primary">
                <UserPlus className="size-3 shrink-0" aria-hidden />
                <span className="truncate">{passengers}</span>
              </span>
            )}
            {/* O güne ait yönetici notu */}
            {managerNote && (
              <span className="flex w-full min-w-0 items-center gap-1 text-[11px] italic leading-4 text-muted-foreground">
                <StickyNote className="size-3 shrink-0 not-italic" aria-hidden />
                <span className="truncate">{managerNote}</span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Collapsible({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  if (count === 0) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
        {title}
        <span className="text-[11px]">Yok</span>
      </div>
    );
  }

  return (
    <details className="group rounded-lg border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-1 text-xs font-medium [&::-webkit-details-marker]:hidden">
        {title}
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <span className="rounded-full bg-secondary px-1.5 text-[11px] leading-4 tabular-nums">
            {count}
          </span>
          <ChevronDown
            className="size-3.5 transition-transform group-open:rotate-180"
            aria-hidden
          />
        </span>
      </summary>
      <div className="border-t border-border p-2">{children}</div>
    </details>
  );
}