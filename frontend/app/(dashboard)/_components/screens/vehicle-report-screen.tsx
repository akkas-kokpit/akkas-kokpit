"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Search,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { todayInIstanbul } from "@/lib/assignments";
import {
  addDays,
  dayOfMonth,
  formatDayLong,
  formatWeekRange,
  formatWeekdayShort,
  relativeDayLabel,
  startOfWeek,
} from "@/lib/daily-entries";
import { fetchWeeklyReport, type WeeklyReport } from "@/lib/daily-reports";
import { cn } from "@/lib/utils";

import { OwnTransportLegend } from "./car-reports/own-transport-badge";
import { ErrorNote, ExportButton } from "./car-reports/report-parts";
import { DailyReportView } from "./daily-report-screen";
import { buildWeekPeople, WeeklyReportView } from "./weekly-report-screen";

/**
 * Araç raporu: günlük ve haftalık rapor tek ekranda. Üstteki şeritten gün
 * seçilince o günün ayrıntısı, "Tüm hafta" seçilince kişi × gün tablosu gelir.
 */
export function VehicleReportScreen() {
  const [today] = useState(todayInIstanbul);
  const [date, setDate] = useState(today);
  const [view, setView] = useState<"day" | "week">("day");
  const [query, setQuery] = useState("");
  const [week, setWeek] = useState<WeeklyReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  /** Yönetici notu değişince artar, haftanın verisi yeniden alınır */
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const dateInputRef = useRef<HTMLInputElement>(null);

  const weekStart = startOfWeek(date);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  // Haftanın verisi: hafta tablosu ve şeritteki kişi sayıları
  useEffect(() => {
    const requestId = ++requestRef.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsLoading(true);

    fetchWeeklyReport(weekStart)
      .then((result) => {
        if (requestId !== requestRef.current) return;
        setWeek(result);
        setError(null);
      })
      .catch((err) => {
        if (requestId !== requestRef.current) return;
        setError(err instanceof Error ? err.message : "Rapor yüklenemedi.");
      })
      .finally(() => {
        if (requestId === requestRef.current) setIsLoading(false);
      });
  }, [weekStart, reload]);

  const people = useMemo(() => (week ? buildWeekPeople(week) : []), [week]);
  /** Yeni hafta yüklenene kadar eski haftanın sayıları gösterilmez */
  const isCurrentWeek = week?.start === weekStart;

  function dayInfo(day: string) {
    if (day === today) return "Bugün";
    if (!isCurrentWeek) return "\u00a0";
    const count = people.filter((p) => p.days.has(day) || p.own.has(day)).length;
    return count > 0 ? `${count} kişi` : "Kayıt yok";
  }

  function pickDay(day: string) {
    setDate(day);
    setView("day");
  }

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

  const relative = relativeDayLabel(date, today);
  const neverUsed = week ? week.totals.vehicles - week.totals.used : 0;
  const isAtToday =
    view === "day" ? date === today : weekStart === startOfWeek(today);

  return (
    // Pencereye oturur: üst çubuk (81px) ve sayfa boşluğu (64px) düşülür
    <div className="flex flex-col gap-4 md:h-[calc(100dvh-145px)] md:min-h-[440px]">
      {/* Başlık, hafta seçimi, Excel */}
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[26px]">
            Araç raporu
          </h1>
          <p className="min-h-5 text-sm text-muted-foreground">
            {view === "day"
              ? `${formatDayLong(date)}${relative ? ` · ${relative}` : ""}`
              : isCurrentWeek &&
                `${people.length} kişi · ${week.totals.used} araç kullanıldı${
                  neverUsed > 0 ? ` · ${neverUsed} araç hiç kullanılmadı` : ""
                }`}
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="flex h-10 flex-1 items-center rounded-lg border border-border bg-popover sm:flex-none">
            <button
              type="button"
              aria-label="Önceki hafta"
              onClick={() => setDate(addDays(date, -7))}
              className="flex h-full w-10 items-center justify-center rounded-l-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>

            {/* Tarihe tıklayınca takvim açılır; seçilen güne gidilir */}
            <div className="relative h-full min-w-0 flex-1 border-x border-border sm:flex-none">
              <button
                type="button"
                aria-label="Takvimden gün seç"
                onClick={openCalendar}
                className="flex h-full w-full min-w-0 items-center justify-center gap-2 px-3 text-sm font-medium hover:bg-secondary"
              >
                <CalendarDays
                  className="size-4 text-muted-foreground"
                  aria-hidden
                />
                <span className="truncate">{formatWeekRange(weekStart)}</span>
              </button>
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
              aria-label="Sonraki hafta"
              onClick={() => setDate(addDays(date, 7))}
              className="flex h-full w-10 items-center justify-center rounded-r-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>

          {!isAtToday && (
            <Button
              variant="outline"
              onClick={() => setDate(today)}
              className="h-10"
            >
              {view === "day" ? "Bugün" : "Bu hafta"}
            </Button>
          )}
          <ExportButton
            key={view === "day" ? date : weekStart}
            kind={view === "day" ? "daily" : "weekly"}
            value={view === "day" ? date : weekStart}
            label={view === "day" ? "Günü indir" : "Haftayı indir"}
          />
        </div>
      </div>

      {/* Gün şeridi: "Tüm hafta" ve haftanın günleri */}
      <div
        role="group"
        aria-label="Gün ya da hafta seç"
        className="relative flex shrink-0 gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1.5"
      >
        <StripButton
          label="Tüm hafta"
          info={isCurrentWeek ? `${people.length} kişi` : "\u00a0"}
          isActive={view === "week"}
          onClick={() => setView("week")}
        />
        {days.map((day) => (
          <StripButton
            key={day}
            label={`${formatWeekdayShort(day)} ${dayOfMonth(day)}`}
            info={dayInfo(day)}
            isActive={view === "day" && day === date}
            onClick={() => pickDay(day)}
          />
        ))}
      </div>

      {/* Arama ve ikonların anlamı */}
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="flex h-10 w-full max-w-md items-center gap-2.5 rounded-lg border border-input bg-popover px-3 focus-within:border-ring">
          <Search className="size-4 text-subtle" aria-hidden />
          <label htmlFor="vehicle-report-search" className="sr-only">
            Kişi veya plaka ara
          </label>
          <input
            id="vehicle-report-search"
            type="search"
            placeholder="Kişi veya plaka ara"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
          />
        </div>
        <OwnTransportLegend />
      </div>

      {view === "day" ? (
        <DailyReportView
          date={date}
          query={query}
          onChanged={() => setReload((value) => value + 1)}
        />
      ) : (
        <>
          {error && <ErrorNote message={error} />}
          {!week && isLoading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Rapor yükleniyor...
            </p>
          )}
          {week && (
            <WeeklyReportView
              report={week}
              people={people}
              isLoading={isLoading}
              today={today}
              query={query}
              onPickDay={pickDay}
            />
          )}
        </>
      )}
    </div>
  );
}

function StripButton({
  label,
  info,
  isActive,
  onClick,
}: {
  label: string;
  info: string;
  isActive: boolean;
  onClick: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);

  // Dar ekranda seçili gün şeridin ortasına gelir
  useEffect(() => {
    const button = ref.current;
    const strip = button?.parentElement;
    if (!isActive || !button || !strip) return;
    strip.scrollLeft =
      button.offsetLeft - (strip.clientWidth - button.offsetWidth) / 2;
  }, [isActive]);

  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={isActive}
      onClick={onClick}
      className={cn(
        "flex min-h-12 min-w-24 flex-1 shrink-0 flex-col items-center justify-center rounded-lg px-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        isActive
          ? "bg-primary text-primary-foreground"
          : "text-foreground hover:bg-secondary",
      )}
    >
      <span className="font-semibold whitespace-nowrap">{label}</span>
      <span
        className={cn(
          "text-xs whitespace-nowrap",
          isActive ? "opacity-85" : "text-muted-foreground",
        )}
      >
        {info}
      </span>
    </button>
  );
}
