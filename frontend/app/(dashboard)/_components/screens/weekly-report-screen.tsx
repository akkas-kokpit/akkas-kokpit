"use client";

import { ChevronDown, StickyNote, UserPlus } from "lucide-react";

import { PersonAvatar } from "@/components/person-avatar";
import { fullName } from "@/lib/assignments";
import { dayOfMonth, formatWeekdayShort } from "@/lib/daily-entries";
import {
  formatMinutes,
  isUnusedSegment,
  matchesReportSearch,
  passengerLabel,
  rangeInDay,
  type OwnTransportItem,
  type ReportVehicle,
  type UsageSegment,
  type WeeklyReport,
} from "@/lib/daily-reports";
import { cn } from "@/lib/utils";

import { PlateBadge } from "./assignments/plate-badge";
import { ActivityList, CancellationsTable } from "./car-reports/report-parts";
import { OwnTransportBadge, OwnTransportDays } from "./car-reports/own-transport-badge";

/** Kişinin bir gün kullandığı bir araç */
type DayUsage = { vehicle: ReportVehicle; segment: UsageSegment };

export type PersonWeek = {
  id: number;
  name: string;
  /** Gün → o gün kullandığı araçlar */
  days: Map<string, DayUsage[]>;
  /** Gün → şahsi araç / toplu taşımayla girdiği kayıtlar */
  own: Map<string, OwnTransportItem[]>;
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

function isWeekend(date: string) {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/** Araç bazlı haftalık veriyi kişi × gün tablosuna çevirir */
export function buildWeekPeople(report: WeeklyReport): PersonWeek[] {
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
          own: new Map<string, OwnTransportItem[]>(),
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

  // Şahsi araç / toplu taşımayla gidenler: şirket aracı olmasa da listede
  for (const item of report.ownTransport) {
    const person = people.get(item.user.id) ?? {
      id: item.user.id,
      name: fullName(item.user),
      days: new Map<string, DayUsage[]>(),
      own: new Map<string, OwnTransportItem[]>(),
      dayCount: 0,
      poolMinutes: 0,
    };
    person.own.set(item.date, [...(person.own.get(item.date) ?? []), item]);
    people.set(item.user.id, person);
  }

  return [...people.values()]
    .map((person) => {
      for (const [day, list] of [...person.days]) {
        // Kullanmadığı şirket aracı o günün hücresinde görünmez
        const own = person.own.get(day) ?? [];
        const used = list
          .filter(({ segment }) => !isUnusedSegment(segment, own))
          .sort(
            (a, b) => Date.parse(a.segment.from) - Date.parse(b.segment.from),
          );
        if (used.length > 0) person.days.set(day, used);
        else person.days.delete(day);
      }
      return { ...person, dayCount: person.days.size };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

/**
 * Araç raporu ekranının hafta görünümü: kişi × gün. Veri, hafta seçimi, arama
 * ve Excel düğmesi üst ekrandan (vehicle-report-screen) gelir.
 */
export function WeeklyReportView({
  report,
  people,
  isLoading,
  today,
  query,
  onPickDay,
}: {
  report: WeeklyReport;
  people: PersonWeek[];
  isLoading: boolean;
  today: string;
  /** Kişi ya da plaka araması */
  query: string;
  /** Gün başlığına basınca o günün raporu açılır */
  onPickDay: (day: string) => void;
}) {
  const filtered = people.filter((person) =>
    matchesReportSearch(
      person.name,
      [
        ...[...person.days.values()]
          .flat()
          .map((usage) => usage.vehicle.plate),
        ...[...person.own.values()]
          .flat()
          .map((item) => item.plate ?? "Toplu taşıma"),
      ],
      query,
    ),
  );
  return (
    <div
      aria-busy={isLoading}
      className={cn(
        // @container: kart/tablo seçimi pencereye değil, alanın gerçek genişliğine göre
        "@container flex flex-col gap-3 transition-opacity",
        isLoading && "opacity-60",
      )}
    >
      {/* Kişi × gün */}
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {/* Dar alan (telefon, tablet): kişi başına kart */}
        <ul className="divide-y divide-secondary @5xl:hidden">
          {filtered.length === 0 ? (
            <li className="px-4 py-10 text-center text-[13px] text-muted-foreground">
              {people.length === 0
                ? "Bu hafta için kayıt yok."
                : "Aramaya uygun kişi bulunamadı."}
            </li>
          ) : (
            filtered.map((person) => (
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
        <div className="hidden max-h-[max(360px,calc(100dvh-345px))] overflow-auto @5xl:block">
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
                    <button
                      type="button"
                      title="Günün raporunu aç"
                      onClick={() => onPickDay(day)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        day === today &&
                        "rounded-md bg-accent px-1.5 text-accent-foreground",
                      )}
                    >
                      {formatWeekdayShort(day)} {dayOfMonth(day)}
                    </button>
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
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={report.days.length + 2}
                    className="px-3.5 py-10 text-center text-muted-foreground"
                  >
                    {people.length === 0
                      ? "Bu hafta için kayıt yok."
                      : "Aramaya uygun kişi bulunamadı."}
                  </td>
                </tr>
              ) : (
                filtered.map((person) => (
                  <tr
                    key={person.id}
                    className="border-b border-secondary align-middle last:border-b-0"
                  >
                    <td className="sticky left-0 z-[5] bg-card px-3 py-1">
                      <div className="flex items-center gap-2">
                        <PersonAvatar
                          person={{ id: person.id, fullName: person.name }}
                          className="size-5 text-[9px]"
                        />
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
                          own={person.own.get(day) ?? []}
                          date={day}
                        />
                      </td>
                    ))}

                    <td className="px-3 py-1 text-xs">
                      <DayTotals person={person} />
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
  );
}

/**
 * Dar ekranda bir kişinin haftası: üstte 7 günlük şerit (dolu günler renkli),
 * altında sadece araç kullandığı ya da kayıt girdiği günler.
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
  const usedDays = days.filter(
    (day) => person.days.has(day) || person.own.has(day),
  );

  return (
    <li className="flex flex-col gap-2 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <PersonAvatar
          person={{ id: person.id, fullName: person.name }}
          className="size-7 text-[10px]"
        />
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
          {person.name}
        </span>
        <span className="shrink-0 text-xs">
          <DayTotals person={person} />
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
                  : person.own.has(day)
                    ? "bg-accent font-medium text-accent-foreground"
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
              <DayCell
                usages={person.days.get(day) ?? []}
                own={person.own.get(day) ?? []}
                date={day}
              />
            </div>
          </li>
        ))}
      </ul>
    </li>
  );
}

/** "3 gün" (şirket aracı), altında şahsi araç / toplu taşıma günleri ikonla */
function DayTotals({ person }: { person: PersonWeek }) {
  return (
    <>
      {(person.dayCount > 0 || person.own.size === 0) && (
        <span className="whitespace-nowrap font-medium">
          {person.dayCount} gün
        </span>
      )}
      {person.own.size > 0 && (
        <OwnTransportDays items={[...person.own.values()].flat()} />
      )}
    </>
  );
}

/**
 * Bir kişinin bir günü: kullandığı araç(lar), saat, açıklama, ilave kişiler
 * ve o güne ait yönetici notu. Uzun yazılar kesilir, tamamı üzerine gelince.
 */
function DayCell({
  usages,
  own,
  date,
}: {
  usages: DayUsage[];
  own: OwnTransportItem[];
  date: string;
}) {
  if (usages.length === 0 && own.length === 0) {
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
      {own.map((item) => (
        <li
          key={`${item.mode}-${item.plate ?? ""}`}
          title={item.description ?? undefined}
          className="flex min-w-0 flex-col gap-0.5"
        >
          <OwnTransportBadge item={item} />
          {item.description && (
            <span className="truncate text-[11px] leading-4 text-foreground/80">
              {item.description}
            </span>
          )}
        </li>
      ))}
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