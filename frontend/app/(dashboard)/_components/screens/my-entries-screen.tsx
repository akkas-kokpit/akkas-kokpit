"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleAlert, Lock } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import {
  fetchMyDay,
  fetchUpcoming,
  formatDayLong,
  relativeDayLabel,
  type DailyEntry,
  type MyDay,
  type OwnTransportMode,
  type TransportMode,
} from "@/lib/daily-entries";
import { cn } from "@/lib/utils";

import { EntryComposer } from "./my-entries/entry-composer";
import { EntryTimeline } from "./my-entries/entry-timeline";
import { LicensePlate } from "./my-entries/license-plate";
import { UpcomingPlans } from "./my-entries/upcoming-plans";
import { WeekStrip } from "./my-entries/week-strip";

function greeting(): string {
  const hour = Number(
    new Intl.DateTimeFormat("tr-TR", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "Europe/Istanbul",
    }).format(new Date()),
  );

  if (hour >= 5 && hour < 12) return "Günaydın";
  if (hour >= 12 && hour < 18) return "İyi günler";
  return "İyi akşamlar";
}

export function MyEntriesScreen() {
  const user = useSessionUser();
  const [day, setDay] = useState<MyDay | null>(null);
  const [upcoming, setUpcoming] = useState<DailyEntry[]>([]);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async (date?: string) => {
    const requestId = ++requestRef.current;

    if (date) setSelectedDate(date);
    setIsLoading(true);

    try {
      const [dayResult, upcomingResult] = await Promise.all([
        fetchMyDay(date),
        fetchUpcoming(),
      ]);

      // Kullanıcı hızlıca başka bir güne geçtiyse eski cevabı yok say.
      if (requestId !== requestRef.current) return;

      setDay(dayResult);
      setUpcoming(upcomingResult);
      setSelectedDate(dayResult.date);
      setError(null);
    } catch (err) {
      if (requestId === requestRef.current) {
        setError(err instanceof Error ? err.message : "Kayıtlar yüklenemedi.");
      }
    } finally {
      if (requestId === requestRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const plannedDates = useMemo(
    () => new Set(upcoming.map((entry) => entry.entryDate)),
    [upcoming],
  );

  if (!day || !selectedDate) {
    if (error) {
      return (
        <div className="flex flex-col items-start gap-4 rounded-2xl border border-warning-border bg-warning-muted p-6 text-warning">
          <p className="flex items-start gap-2.5">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {error}
          </p>
          <Button variant="outline" onClick={() => void load()}>
            Tekrar dene
          </Button>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-8" aria-busy="true">
        <div className="h-[132px] rounded-2xl bg-card motion-safe:animate-pulse" />
        <div className="h-[84px] rounded-xl bg-card motion-safe:animate-pulse" />
        <div className="h-[200px] rounded-2xl bg-card motion-safe:animate-pulse" />
      </div>
    );
  }

  const currentDate = day.date;
  const vehicle = day.currentVehicle;

  // Günün son kaydındaki ulaşım composer'da seçili gelir. Araç atanmış olsa
  // da kişi şahsi araç / toplu taşıma seçmiş olabilir (araç arızalı vb.).
  const lastEntry = day.entries.reduce<DailyEntry | undefined>(
    (last, entry) => (!last || entry.createdAt > last.createdAt ? entry : last),
    undefined,
  );
  const lastMode: TransportMode | undefined = vehicle
    ? lastEntry?.transportMode
    : [...day.entries]
        .reverse()
        .find((entry) => entry.transportMode !== "COMPANY_VEHICLE")
        ?.transportMode;
  // Günün ilk kaydında varsayılan, önem sırasıyla: atanmış araç → profildeki
  // şahsi araç → toplu taşıma. Gün içinde sonraki kayıtlar son seçimi korur.
  const defaultMode: TransportMode = vehicle
    ? "COMPANY_VEHICLE"
    : day.personalVehicle
      ? "PERSONAL_VEHICLE"
      : "PUBLIC_TRANSPORT";
  const ownMode =
    lastMode && lastMode !== "COMPANY_VEHICLE"
      ? (lastMode as OwnTransportMode)
      : undefined;
  const lastOwnEntry = ownMode
    ? [...day.entries]
        .reverse()
        .find((entry) => entry.transportMode === ownMode)
    : undefined;
  const ownPlate =
    ownMode === "PERSONAL_VEHICLE"
      ? (lastOwnEntry?.personalPlate ?? day.personalVehicle?.plate ?? null)
      : null;
  const ownCaption = ownPlate
    ? [
        "Şahsi araç",
        day.personalVehicle?.plate === ownPlate ? day.personalVehicle.model : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;
  const isFuture = day.date > day.today;
  const relative = relativeDayLabel(day.date, day.today);
  const isSwitching = isLoading && selectedDate !== day.date;

  const emptyText = day.isLocked
    ? "Bu gün için kayıt girilmemiş."
    : isFuture
      ? "Bu gün için henüz plan yok."
      : "Bugün için henüz kayıt yok. Gittiğin yerleri ve yaptıklarını yukarıya yazarak başlayabilirsin.";

  async function handleCreated(entry: DailyEntry) {
    setHighlightId(entry.id);
    await load(currentDate);
  }

  return (
    <div className="vehicle-compact-scale flex flex-col gap-8">
      <section className="flex flex-wrap items-center justify-between gap-6 rounded-2xl border border-border bg-card px-6 py-6 sm:px-8 sm:py-7">
        <div className="flex max-w-[52ch] min-w-0 flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px] md:text-xl">
            {greeting()}, Sayın {[user.firstName, user.lastName].filter(Boolean).join(" ")}
          </h1>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            {vehicle
              ? "Gittiğin yerleri ve yaptıklarını gün içinde buraya yaz, ertesi günün planını önceden ekle."
              : `${day.date === day.today ? "Bugün" : "Bu gün"} sana atanmış şirket aracı yok. Sahaya şahsi aracınla ya da toplu taşımayla çıktıysan seçip kaydını girebilirsin.`}
          </p>
        </div>
        <LicensePlate
          plate={ownMode ? ownPlate : (vehicle?.plate ?? null)}
          model={ownMode ? ownCaption : vehicle?.brandModel}
          emptyLabel={
            ownMode === "PUBLIC_TRANSPORT" ? "Toplu taşıma" : undefined
          }
        />
      </section>

      <WeekStrip
        selected={selectedDate}
        today={day.today}
        markedDates={plannedDates}
        onSelect={(date) => void load(date)}
      />

      <div className="flex flex-wrap items-start gap-8">
        <div
          aria-busy={isSwitching}
          className={cn(
            "flex min-w-0 flex-[999_1_560px] flex-col gap-5 transition-opacity",
            isSwitching && "opacity-60",
          )}
        >
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-xl font-semibold tracking-tight capitalize">
              {formatDayLong(day.date)}
            </h2>
            {relative && (
              <span className="text-sm text-muted-foreground">{relative}</span>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{error}</span>
            </div>
          )}

          {day.isLocked ? (
            <p className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
              <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
              Geçmiş günler kilitlidir. Bu günün kayıtlarını sadece
              görüntüleyebilirsin.
            </p>
          ) : (
            <EntryComposer
              key={day.date}
              date={day.date}
              today={day.today}
              companyPlate={vehicle?.plate ?? null}
              initialMode={lastMode ?? defaultMode}
              initialPlate={ownPlate ?? day.personalVehicle?.plate ?? ""}
              onCreated={handleCreated}
            />
          )}

          <EntryTimeline
            entries={day.entries}
            isLocked={day.isLocked}
            highlightId={highlightId}
            emptyText={emptyText}
            onChanged={() => load(currentDate)}
          />
        </div>

        <aside className="min-w-0 flex-[1_1_280px]">
          <UpcomingPlans
            entries={upcoming}
            today={day.today}
            selected={selectedDate}
            onSelect={(date) => void load(date)}
          />
        </aside>
      </div>
    </div>
  );
}