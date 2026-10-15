"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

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

import {
  ActivityList,
  CancellationsTable,
  ErrorNote,
  ExportButton,
  Section,
  StatTiles,
} from "./car-reports/report-parts";

type Line = { vehicle: ReportVehicle; segments: UsageSegment[] };

const GROUPS = [
  { title: "Değişken araçlar", usage: "POOL" },
  { title: "Sabit araçlar", usage: "FIXED" },
] as const;

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  minute: "2-digit",
});

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** Mesai saatleri: boşta kalan süreler bu aralıkta gösterilir */
const WORK_START_HOUR = 8;
const WORK_END_HOUR = 18;
/** Bundan kısa boşluklar "BOŞTA" satırı olarak yazılmaz */
const MIN_FREE_MS = 15 * 60 * 1000;

/** Saat sütunu: "11:30 – 13:57", "00:00 – 09:15", "Tüm gün" */
function clockLabel(
  from: number,
  to: number,
  dayStart: number,
  dayEnd: number,
) {
  if (from <= dayStart && to >= dayEnd) return "Tüm gün";
  const start = from <= dayStart ? "00:00" : timeFormatter.format(from);
  const end = to >= dayEnd ? "24:00" : timeFormatter.format(to);
  return `${start} – ${end}`;
}

type TimelineItem =
  | { kind: "use"; segment: UsageSegment; label: string }
  | { kind: "free"; label: string; key: string };

/**
 * Aracın gün içindeki akışı: kullanım dönemleri ve aralarda / sonrasında
 * mesai içinde boşta kaldığı süreler, saat sırasıyla. Excel ile aynı mantık.
 */
function dayTimeline(segments: UsageSegment[], date: string): TimelineItem[] {
  const dayStart = Date.parse(`${date}T00:00:00+03:00`);
  const dayEnd = dayStart + DAY_MS;
  const workStart = dayStart + WORK_START_HOUR * HOUR_MS;
  const workEnd = dayStart + WORK_END_HOUR * HOUR_MS;

  const items: TimelineItem[] = [];

  const addFree = (from: number, to: number) => {
    const start = Math.max(from, workStart);
    const end = Math.min(to, workEnd);
    if (end - start >= MIN_FREE_MS) {
      items.push({
        kind: "free",
        label: clockLabel(start, end, dayStart, dayEnd),
        key: `free-${start}`,
      });
    }
  };

  const sorted = [...segments].sort(
    (a, b) => Date.parse(a.from) - Date.parse(b.from),
  );
  let cursor = dayStart;

  for (const segment of sorted) {
    const from = Math.max(Date.parse(segment.from), dayStart);
    const to = Math.min(Date.parse(segment.to), dayEnd);
    addFree(cursor, from);
    items.push({
      kind: "use",
      segment,
      label: clockLabel(from, to, dayStart, dayEnd),
    });
    cursor = Math.max(cursor, to);
  }
  addFree(cursor, dayEnd);

  return items;
}

/** Kullanılan ve boştaki araçları tek listede, gruplara ayırarak toplar */
function buildGroups(report: DailyReport) {
  const lines: Line[] = [
    ...report.vehicles.map((row) => ({
      vehicle: row.vehicle,
      segments: row.segments,
    })),
    ...report.unusedVehicles.map((vehicle) => ({ vehicle, segments: [] })),
  ];

  return GROUPS.map((group) => ({
    ...group,
    lines: lines
      .filter((line) => line.vehicle.usageType === group.usage)
      .sort((a, b) => a.vehicle.plate.localeCompare(b.vehicle.plate, "tr")),
  })).filter((group) => group.lines.length > 0);
}

export function DailyReportScreen() {
  const [today] = useState(todayInIstanbul);
  const [date, setDate] = useState(today);
  const [report, setReport] = useState<DailyReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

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

  const relative = relativeDayLabel(date, today);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight">
            Günlük araç raporu
          </h1>
          <p className="text-sm text-muted-foreground">
            <span className="capitalize">{formatDayLong(date)}</span>
            {relative && ` · ${relative}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            aria-label="Önceki gün"
            onClick={() => setDate(addDays(date, -1))}
            className="size-10 p-0"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button
            variant="ghost"
            aria-label="Sonraki gün"
            onClick={() => setDate(addDays(date, 1))}
            className="size-10 p-0"
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          <Button
            variant="outline"
            onClick={() => setDate(today)}
            disabled={date === today}
            className="h-10"
          >
            Bugün
          </Button>
          <label htmlFor="report-date" className="sr-only">
            Tarih seç
          </label>
          <input
            id="report-date"
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="mr-1.5 h-10 rounded-lg border border-input bg-popover px-2.5 text-sm [color-scheme:dark]"
          />
          <ExportButton kind="daily" value={date} />
        </div>
      </div>

      {error && <ErrorNote message={error} />}

      {report && (
        <div
          aria-busy={isLoading}
          className={cn(
            "flex flex-col gap-8 transition-opacity",
            isLoading && "opacity-60",
          )}
        >
          <StatTiles
            items={[
              { label: "Kullanılan araç", value: report.totals.used },
              { label: "Boştaki araç", value: report.totals.unused },
              {
                label: "İptal edilen atama",
                value: report.totals.cancellations,
              },
              { label: "Yapılan işlem", value: report.totals.changes },
            ]}
          />

          <Section
            title="Araç durumu"
            hint="Açıklama, kişinin o gün girdiği kayıtlardan gelir"
          >
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th
                      scope="col"
                      className="w-[28%] border-b border-border px-4 py-2.5 font-medium"
                    >
                      Araç
                    </th>
                    <th
                      scope="col"
                      className="w-[20%] border-b border-border px-4 py-2.5 font-medium"
                    >
                      Kişi
                    </th>
                    <th
                      scope="col"
                      className="w-[16%] border-b border-border px-4 py-2.5 font-medium"
                    >
                      Saat
                    </th>
                    <th
                      scope="col"
                      className="border-b border-border px-4 py-2.5 font-medium"
                    >
                      Açıklama (bölge)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {buildGroups(report).map((group) => (
                    <Fragment key={group.usage}>
                      <tr>
                        <th
                          scope="colgroup"
                          colSpan={4}
                          className="border-b border-border bg-secondary/60 px-4 py-2 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                        >
                          {group.title}
                        </th>
                      </tr>

                      {group.lines.map((line) => {
                        const vehicleCell = (
                          <>
                            <span className="font-medium">
                              {line.vehicle.brandModel}
                            </span>
                            <span className="text-muted-foreground"> - </span>
                            <span className="font-mono text-[13px] text-muted-foreground">
                              {line.vehicle.plate}
                            </span>
                          </>
                        );

                        if (line.segments.length === 0) {
                          return (
                            <tr
                              key={line.vehicle.id}
                              className="border-b border-secondary last:border-b-0"
                            >
                              <td className="px-4 py-3">{vehicleCell}</td>
                              <td className="px-4 py-3 text-subtle">—</td>
                              <td className="px-4 py-3 text-subtle">—</td>
                              <td className="px-4 py-3 font-semibold tracking-wide text-muted-foreground">
                                BOŞTA
                              </td>
                            </tr>
                          );
                        }

                        return dayTimeline(line.segments, report.date).map(
                          (item, index) =>
                            item.kind === "free" ? (
                              <tr
                                key={`${line.vehicle.id}-${item.key}`}
                                className="border-b border-secondary align-top last:border-b-0"
                              >
                                <td className="px-4 py-3">
                                  {index === 0 ? vehicleCell : null}
                                </td>
                                <td className="px-4 py-3 text-subtle">—</td>
                                <td className="px-4 py-3 text-subtle">—</td>
                                <td className="px-4 py-3 font-semibold tracking-wide text-muted-foreground">
                                  BOŞTA
                                </td>
                              </tr>
                            ) : (
                              <tr
                                key={`${line.vehicle.id}-${item.segment.assignmentId}-${item.segment.from}`}
                                className="border-b border-secondary align-top last:border-b-0"
                              >
                                <td className="px-4 py-3">
                                  {index === 0 ? vehicleCell : null}
                                </td>
                                <td className="px-4 py-3">
                                  <span className="font-medium">
                                    {fullName(item.segment.user)}
                                  </span>
                                  {item.segment.kind === "TEMPORARY" && (
                                    <span className="mt-0.5 block text-xs text-muted-foreground">
                                      geçici
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 font-mono text-[13px] whitespace-nowrap text-muted-foreground">
                                  {item.label}
                                </td>
                                <td className="px-4 py-3 leading-relaxed">
                                  {item.segment.description ?? (
                                    <span className="text-subtle">
                                      Henüz kayıt girilmedi
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ),
                        );
                      })}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section
            title="İptal edilen atamalar"
            hint="Bu gün için planlanıp iptal edilenler"
          >
            <CancellationsTable items={report.cancellations} />
          </Section>

          <Section title="Gün içindeki işlemler" hint="Kim, ne zaman, ne yaptı">
            <ActivityList items={report.activity} />
          </Section>
        </div>
      )}

      {!report && isLoading && (
        <p className="text-sm text-muted-foreground">Yükleniyor...</p>
      )}
    </div>
  );
}
