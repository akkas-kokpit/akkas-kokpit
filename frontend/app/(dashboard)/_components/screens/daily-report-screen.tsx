"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { todayInIstanbul } from "@/lib/assignments";
import { addDays, formatDayLong, relativeDayLabel } from "@/lib/daily-entries";
import {
  fetchDailyReport,
  formatMinutes,
  formatPercent,
  type DailyReport,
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
              { label: "Kullanılmayan araç", value: report.totals.unused },
              {
                label: "İptal edilen atama",
                value: report.totals.cancellations,
              },
              { label: "Yapılan işlem", value: report.totals.changes },
            ]}
          />

          <Section
            title="Araçlar"
            hint="Kullanım şu ana kadar sayılır, doluluk 08:00–18:00 mesaisine göre"
          >
            {report.vehicles.length === 0 ? (
              <EmptyNote>Bu gün hiçbir araç kullanılmadı.</EmptyNote>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      {["Araç", "Tür", "Kimde", "Kullanım", "Doluluk"].map(
                        (label) => (
                          <th
                            key={label}
                            scope="col"
                            className="border-b border-border px-4 py-2.5 font-medium"
                          >
                            {label}
                          </th>
                        ),
                      )}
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
                          <td className="px-4 py-3">
                            <span className="block font-mono text-[13px] font-semibold">
                              {row.vehicle.plate}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {row.vehicle.brandModel}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {USAGE_LABELS[row.vehicle.usageType]}
                          </td>
                          <td className="px-4 py-3">
                            <SegmentList
                              segments={row.segments}
                              date={report.date}
                            />
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {isPool ? formatMinutes(row.usedMinutes) : "—"}
                          </td>
                          <td className="px-4 py-3">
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

          {report.unusedVehicles.length > 0 && (
            <Section title="Kullanılmayan araçlar">
              <ul className="flex flex-wrap gap-2">
                {report.unusedVehicles.map((vehicle) => (
                  <li
                    key={vehicle.id}
                    className="rounded-lg border border-border bg-card px-3 py-2"
                  >
                    <span className="font-mono text-[13px] font-semibold">
                      {vehicle.plate}
                    </span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {vehicle.brandModel}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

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
