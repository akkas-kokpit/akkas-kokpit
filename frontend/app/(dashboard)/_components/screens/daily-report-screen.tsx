"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from "lucide-react";

import { Th } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { fullName, todayInIstanbul } from "@/lib/assignments";
import { addDays, formatDayLong, relativeDayLabel } from "@/lib/daily-entries";
import {
  fetchDailyReport,
  type DailyReport,
  type ReportVehicle,
  type UsageSegment,
} from "@/lib/daily-reports";
import { cn } from "@/lib/utils";

import { PlateBadge } from "./assignments/plate-badge";
import {
  ActivityList,
  CancellationsTable,
  ErrorNote,
  ExportButton,
} from "./car-reports/report-parts";

/** Kişinin o gün kullandığı bir araç ve saati */
type Usage = { vehicle: ReportVehicle; segment: UsageSegment };
/** Bir kişi ve gün içindeki kullanımları */
type PersonRow = { name: string; usages: Usage[] };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Mesai bitişi: bundan sonra da kullanılan araçlara "akşam" etiketi */
const WORK_END_HOUR = 18;

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  minute: "2-digit",
});

function dayStartOf(date: string) {
  return Date.parse(`${date}T00:00:00+03:00`);
}

/** "11:30 – 13:57", "13:00 – 24:00", "Tüm gün" */
function clockLabel(segment: UsageSegment, date: string) {
  const dayStart = dayStartOf(date);
  const dayEnd = dayStart + DAY_MS;
  const from = Date.parse(segment.from);
  const to = Date.parse(segment.to);

  if (from <= dayStart && to >= dayEnd) return "Tüm gün";
  const start = from <= dayStart ? "00:00" : timeFormatter.format(from);
  const end = to >= dayEnd ? "24:00" : timeFormatter.format(to);
  return `${start} – ${end}`;
}

/** Kullanım mesai bitişinden sonraya taşıyor mu? ("Tüm gün" hariç) */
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

/** Araç bazlı rapor verisini kişi bazlı satırlara çevirir */
function buildPeople(report: DailyReport): PersonRow[] {
  const people = new Map<string, Usage[]>();

  for (const row of report.vehicles) {
    for (const segment of row.segments) {
      const name = fullName(segment.user);
      const list = people.get(name) ?? [];
      list.push({ vehicle: row.vehicle, segment });
      people.set(name, list);
    }
  }

  return [...people.entries()]
    .map(([name, usages]) => ({
      name,
      usages: usages.sort(
        (a, b) => Date.parse(a.segment.from) - Date.parse(b.segment.from),
      ),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

export function DailyReportScreen() {
  const [today] = useState(todayInIstanbul);
  const [date, setDate] = useState(today);
  const [report, setReport] = useState<DailyReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const dateInputRef = useRef<HTMLInputElement>(null);

  function openCalendar() {
    const input = dateInputRef.current;
    if (!input) return;
    try {
      // Chrome, Edge, Firefox ve Safari'nin güncel sürümleri destekliyor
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

    fetchDailyReport(date)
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
  }, [date]);

  const people = useMemo(() => (report ? buildPeople(report) : []), [report]);

  const idleVehicles = useMemo(
    () =>
      report
        ? [...report.unusedVehicles].sort((a, b) =>
          a.plate.localeCompare(b.plate, "tr"),
        )
        : [],
    [report],
  );

  const relative = relativeDayLabel(date, today);

  return (
    <div className="flex flex-col gap-5">
      {/* Başlık ve gün seçimi */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[26px]">
            Günlük araç raporu
          </h1>
          {report && (
            <p className="text-sm text-muted-foreground">
              {people.length} kişi · {report.totals.used} araç kullanıldı ·{" "}
              {report.totals.unused} araç boşta
            </p>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="flex h-9 flex-1 items-center rounded-lg border border-border bg-popover sm:flex-none">
            <button
              type="button"
              aria-label="Önceki gün"
              onClick={() => setDate(addDays(date, -1))}
              className="flex h-full w-9 items-center justify-center rounded-l-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>

            {/* Tarihe tıklayınca tarayıcının takvimi açılır */}
            <div className="relative h-full min-w-0 flex-1 border-x border-border sm:flex-none">
              <button
                type="button"
                aria-label="Takvimden gün seç"
                onClick={openCalendar}
                className="flex h-full w-full min-w-0 items-center justify-center gap-2 px-3 text-sm font-medium hover:bg-secondary sm:justify-start"
              >
                <CalendarDays
                  className="size-4 text-muted-foreground"
                  aria-hidden
                />
                <span className="truncate capitalize">{formatDayLong(date)}</span>
                {relative && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {relative}
                  </span>
                )}
              </button>
              {/* Görünmez tarih kutusu: takvim bunun altında açılır */}
              <input
                ref={dateInputRef}
                type="date"
                tabIndex={-1}
                aria-hidden
                value={date}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                className="pointer-events-none absolute bottom-0 left-0 h-0 w-full opacity-0"
              />
            </div>

            <button
              type="button"
              aria-label="Sonraki gün"
              onClick={() => setDate(addDays(date, 1))}
              className="flex h-full w-9 items-center justify-center rounded-r-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>

          {date !== today && (
            <Button
              variant="outline"
              onClick={() => setDate(today)}
              className="h-9"
            >
              Bugün
            </Button>
          )}
          <ExportButton kind="daily" value={date} />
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
          {/* Boştaki araçlar: tek satırda plakalar */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5">
            <span className="mr-1 text-sm font-medium">Boştaki araçlar</span>
            {idleVehicles.length === 0 ? (
              <span className="text-sm text-muted-foreground">
                Bugün boşta kalan araç yok
              </span>
            ) : (
              idleVehicles.map((vehicle) => (
                <span key={vehicle.id} title={vehicle.brandModel}>
                  <PlateBadge plate={vehicle.plate} className="opacity-70" />
                </span>
              ))
            )}
          </div>

          {/* Kişiler: dar alanda kart listesi (telefon, tablet) */}
          <ul className="divide-y divide-secondary overflow-hidden rounded-xl border border-border bg-card @3xl:hidden">
            {people.length === 0 ? (
              <li className="px-4 py-10 text-center text-[13px] text-muted-foreground">
                Bu gün kimseye araç verilmemiş.
              </li>
            ) : (
              people.map((person) => (
                <PersonCard key={person.name} person={person} date={report.date} />
              ))
            )}
          </ul>

          {/* Kişiler: geniş alanda tablo */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card @3xl:block">
            <div className="max-h-[calc(100dvh-280px)] min-h-[280px] overflow-auto">
              <table className="w-full min-w-[760px] table-fixed border-collapse text-[13px]">
                <thead>
                  <tr className="text-left text-xs text-subtle">
                    <Th className="w-[26%]">Kişi</Th>
                    <Th className="w-[20%]">Araç</Th>
                    <Th className="w-[20%]">Saat</Th>
                    <Th>Açıklama (bölge)</Th>
                  </tr>
                </thead>
                <tbody>
                  {people.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-3.5 py-10 text-center text-muted-foreground"
                      >
                        Bu gün kimseye araç verilmemiş.
                      </td>
                    </tr>
                  ) : (
                    people.map((person) => (
                      <PersonRows
                        key={person.name}
                        person={person}
                        date={report.date}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* İkincil bilgiler: kapalı gelir, istenirse açılır */}
          <Collapsible
            title="İptal edilen atamalar"
            count={report.totals.cancellations}
          >
            <CancellationsTable items={report.cancellations} />
          </Collapsible>
          <Collapsible
            title="Gün içindeki işlemler"
            count={report.totals.changes}
          >
            <ActivityList items={report.activity} />
          </Collapsible>
        </div>
      )}
    </div>
  );
}

/**
 * Bir kişinin satırları. Kişi gün içinde birden fazla araç kullandıysa
 * her araç ayrı satırda, kişi hücresi hepsini kapsar.
 */
function PersonRows({ person, date }: { person: PersonRow; date: string }) {
  const count = person.usages.length;

  return (
    <Fragment>
      {person.usages.map(({ vehicle, segment }, index) => {
        const isFirst = index === 0;
        const isLast = index === count - 1;

        return (
          <tr
            key={`${segment.assignmentId}-${segment.from}`}
            className={cn(
              "align-middle",
              isLast && "border-b border-secondary last:border-b-0",
            )}
          >
            {isFirst && (
              <td rowSpan={count} className="px-3 py-1">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent text-[9px] font-semibold text-accent-foreground"
                  >
                    {initials(person.name)}
                  </span>
                  <span className="truncate font-medium" title={person.name}>
                    {person.name}
                  </span>
                </div>
              </td>
            )}

            <td className="px-3 py-1">
              {/* Plaka ve model yan yana: satır tek sıra kalsın */}
              <div className="flex min-w-0 items-center gap-1.5">
                <PlateBadge plate={vehicle.plate} />
                <span
                  title={vehicle.brandModel}
                  className="min-w-0 truncate text-[11px] text-muted-foreground"
                >
                  {vehicle.brandModel}
                </span>
              </div>
            </td>

            <td className="px-3 py-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                  {clockLabel(segment, date)}
                </span>
                {runsIntoEvening(segment, date) && (
                  <span className="rounded bg-violet-100 px-1.5 text-[11px] leading-[18px] text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                    akşam
                  </span>
                )}
                {segment.kind === "TEMPORARY" && (
                  <span className="rounded border border-border px-1.5 text-[11px] leading-[18px] text-subtle">
                    geçici
                  </span>
                )}
              </div>
            </td>

            <td className="px-3 py-1 leading-snug">
              {segment.description ?? (
                <span className="text-subtle italic">
                  Henüz kayıt girilmedi
                </span>
              )}
            </td>
          </tr>
        );
      })}
    </Fragment>
  );
}

/** Dar ekranda bir kişi: adı üstte, kullandığı her araç altında ayrı satır */
function PersonCard({ person, date }: { person: PersonRow; date: string }) {
  return (
    <li className="flex flex-col gap-2 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-accent-foreground"
        >
          {initials(person.name)}
        </span>
        <span className="truncate text-[14px] font-medium">{person.name}</span>
        {person.usages.length > 1 && (
          <span className="shrink-0 rounded-full bg-secondary px-1.5 text-[11px] text-muted-foreground">
            {person.usages.length} araç
          </span>
        )}
      </div>

      <ul className="flex flex-col gap-2 pl-9">
        {person.usages.map(({ vehicle, segment }) => (
          <li
            key={`${segment.assignmentId}-${segment.from}`}
            className="flex flex-col gap-1"
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <PlateBadge plate={vehicle.plate} />
              <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                {clockLabel(segment, date)}
              </span>
              {runsIntoEvening(segment, date) && (
                <span className="rounded bg-violet-100 px-1.5 text-[11px] leading-[18px] text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                  akşam
                </span>
              )}
              {segment.kind === "TEMPORARY" && (
                <span className="rounded border border-border px-1.5 text-[11px] leading-[18px] text-subtle">
                  geçici
                </span>
              )}
            </div>
            <span className="truncate text-[11px] text-muted-foreground">
              {vehicle.brandModel}
            </span>
            <p className="text-[13px] leading-snug">
              {segment.description ?? (
                <span className="text-subtle italic">Henüz kayıt girilmedi</span>
              )}
            </p>
          </li>
        ))}
      </ul>
    </li>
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
      <div className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-muted-foreground">
        {title}
        <span className="text-xs">Yok</span>
      </div>
    );
  }

  return (
    <details className="group rounded-xl border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden">
        {title}
        <span className="flex items-center gap-2 text-muted-foreground">
          <span className="rounded-full bg-secondary px-2 text-xs tabular-nums">
            {count}
          </span>
          <ChevronDown
            className="size-4 transition-transform group-open:rotate-180"
            aria-hidden
          />
        </span>
      </summary>
      <div className="border-t border-border p-3">{children}</div>
    </details>
  );
}