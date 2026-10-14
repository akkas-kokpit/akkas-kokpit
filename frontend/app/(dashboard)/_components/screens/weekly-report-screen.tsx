"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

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
  formatPercent,
  type WeeklyReport,
} from "@/lib/daily-reports";
import { cn } from "@/lib/utils";
import { USAGE_LABELS } from "@/lib/vehicles";

import {
  ActivityList,
  CancellationsTable,
  EmptyNote,
  ErrorNote,
  ExportButton,
  Section,
  SegmentList,
  StatTiles,
} from "./car-reports/report-parts";

export function WeeklyReportScreen() {
  const [today] = useState(todayInIstanbul);
  const thisWeek = startOfWeek(today);
  const [weekStart, setWeekStart] = useState(thisWeek);
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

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

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight">
            Haftalık araç raporu
          </h1>
          <p className="text-sm text-muted-foreground">
            {formatWeekRange(weekStart)}
            {weekStart === thisWeek && " · Bu hafta"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            aria-label="Önceki hafta"
            onClick={() => setWeekStart(addDays(weekStart, -7))}
            className="size-10 p-0"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button
            variant="ghost"
            aria-label="Sonraki hafta"
            onClick={() => setWeekStart(addDays(weekStart, 7))}
            className="size-10 p-0"
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          <Button
            variant="outline"
            onClick={() => setWeekStart(thisWeek)}
            disabled={weekStart === thisWeek}
            className="mr-1.5 h-10"
          >
            Bu hafta
          </Button>
          <ExportButton kind="weekly" value={weekStart} />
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
              { label: "Toplam araç", value: report.totals.vehicles },
              { label: "Kullanılan araç", value: report.totals.used },
              {
                label: "İptal edilen atama",
                value: report.totals.cancellations,
              },
              { label: "Yapılan işlem", value: report.totals.changes },
            ]}
          />

          <Section
            title="Araçlar ve günler"
            hint="Toplam ve doluluk sadece değişken araçlarda"
          >
            {report.vehicles.length === 0 ? (
              <EmptyNote>Bu hafta hiçbir araç kullanılmadı.</EmptyNote>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full min-w-[1100px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th
                        scope="col"
                        className="sticky left-0 border-b border-border bg-card px-4 py-2.5 font-medium"
                      >
                        Araç
                      </th>
                      {report.days.map((day) => (
                        <th
                          key={day}
                          scope="col"
                          className={cn(
                            "border-b border-border px-3 py-2.5 font-medium",
                            day === today && "text-foreground",
                          )}
                        >
                          {formatWeekdayShort(day)} {dayOfMonth(day)}
                        </th>
                      ))}
                      <th
                        scope="col"
                        className="border-b border-border px-3 py-2.5 font-medium"
                      >
                        Toplam
                      </th>
                      <th
                        scope="col"
                        className="border-b border-border px-3 py-2.5 font-medium"
                      >
                        Doluluk
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.vehicles.map((row) => {
                      const isPool = row.vehicle.usageType === "POOL";
                      return (
                        <tr
                          key={row.vehicle.id}
                          className="border-b border-secondary align-top last:border-b-0"
                        >
                          <td className="sticky left-0 bg-card px-4 py-3">
                            <span className="block font-mono text-[13px] font-semibold">
                              {row.vehicle.plate}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {row.vehicle.brandModel} ·{" "}
                              {USAGE_LABELS[
                                row.vehicle.usageType
                              ].toLocaleLowerCase("tr-TR")}
                            </span>
                          </td>
                          {row.days.map((day) => (
                            <td
                              key={day.date}
                              className={cn(
                                "px-3 py-3 text-[13px]",
                                day.date === today && "bg-accent/30",
                              )}
                            >
                              <SegmentList
                                segments={day.segments}
                                date={day.date}
                              />
                            </td>
                          ))}
                          <td className="px-3 py-3 whitespace-nowrap">
                            {isPool ? formatMinutes(row.usedMinutes) : "—"}
                          </td>
                          <td className="px-3 py-3">
                            {isPool ? formatPercent(row.utilization) : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title="Kişiler" hint="Değişken araç kullanımına göre sıralı">
            {report.people.length === 0 ? (
              <EmptyNote>Bu hafta araç kullanan kimse yok.</EmptyNote>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      {[
                        "Kişi",
                        "Değişken araç kullanımı",
                        "Kullandığı araçlar",
                      ].map((label) => (
                        <th
                          key={label}
                          scope="col"
                          className="border-b border-border px-4 py-2.5 font-medium"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.people.map((person) => (
                      <tr
                        key={person.user.id}
                        className="border-b border-secondary last:border-b-0"
                      >
                        <td className="px-4 py-3 font-medium">
                          {fullName(person.user)}
                        </td>
                        <td className="px-4 py-3">
                          {formatMinutes(person.poolMinutes)}
                        </td>
                        <td className="px-4 py-3 font-mono text-[13px] text-muted-foreground">
                          {person.vehicles.join(", ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section
            title="İptal edilen atamalar"
            hint="Bu hafta için planlanıp iptal edilenler"
          >
            <CancellationsTable items={report.cancellations} />
          </Section>

          <Section title="Haftanın işlemleri">
            <ActivityList items={report.activity} showDate />
          </Section>
        </div>
      )}

      {!report && isLoading && (
        <p className="text-sm text-muted-foreground">Yükleniyor...</p>
      )}
    </div>
  );
}
