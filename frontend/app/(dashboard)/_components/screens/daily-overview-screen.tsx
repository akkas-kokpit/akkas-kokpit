"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  Phone,
  Search,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { fullName, todayInIstanbul } from "@/lib/assignments";
import {
  addDays,
  formatDayLong,
  formatTime,
  relativeDayLabel,
} from "@/lib/daily-entries";
import {
  downloadDailyOverview,
  fetchDailyOverview,
  type DailyOverview,
  type OverviewPersonDay,
} from "@/lib/daily-overview";
import { cn } from "@/lib/utils";

type TypeFilter = "ALL" | "DONE" | "PLANNED";

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: "ALL", label: "Tümü" },
  { value: "DONE", label: "Yapılan" },
  { value: "PLANNED", label: "Planlanan" },
];

function normalize(value: string) {
  return value.toLocaleLowerCase("tr-TR");
}

/** Aranan kelimeyi metin içinde işaretler */
function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;

  const lower = normalize(text);
  const parts: { text: string; match: boolean }[] = [];
  let cursor = 0;
  let index = lower.indexOf(query);

  while (index !== -1) {
    if (index > cursor)
      parts.push({ text: text.slice(cursor, index), match: false });
    parts.push({ text: text.slice(index, index + query.length), match: true });
    cursor = index + query.length;
    index = lower.indexOf(query, cursor);
  }
  if (cursor < text.length)
    parts.push({ text: text.slice(cursor), match: false });

  return (
    <>
      {parts.map((part, i) =>
        part.match ? (
          <mark
            key={i}
            className="rounded-sm bg-warning/30 px-0.5 text-foreground"
          >
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** Arama ve tür filtresine göre kişileri ve kayıtlarını süzer */
function filterPeople(
  people: OverviewPersonDay[],
  query: string,
  type: TypeFilter,
) {
  return people
    .map((person) => {
      const byType = person.entries.filter(
        (e) => type === "ALL" || e.type === type,
      );
      if (!query) return { ...person, entries: byType };

      const nameMatches = normalize(fullName(person.user)).includes(query);
      const entries = nameMatches
        ? byType
        : byType.filter(
            (e) =>
              normalize(e.description).includes(query) ||
              normalize(e.vehicle.plate).includes(query),
          );

      return { ...person, entries };
    })
    .filter((person) => person.entries.length > 0);
}

export function DailyOverviewScreen() {
  const [today] = useState(todayInIstanbul);
  const [date, setDate] = useState(today);
  const [overview, setOverview] = useState<DailyOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");
  const [isExporting, setIsExporting] = useState(false);
  const requestRef = useRef(0);

  useEffect(() => {
    const requestId = ++requestRef.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsLoading(true);

    fetchDailyOverview(date)
      .then((result) => {
        if (requestId !== requestRef.current) return;
        setOverview(result);
        setError(null);
      })
      .catch((err) => {
        if (requestId !== requestRef.current) return;
        setError(err instanceof Error ? err.message : "Kayıtlar yüklenemedi.");
      })
      .finally(() => {
        if (requestId === requestRef.current) setIsLoading(false);
      });
  }, [date]);

  const query = normalize(search.trim());

  const visiblePeople = useMemo(
    () => (overview ? filterPeople(overview.people, query, typeFilter) : []),
    [overview, query, typeFilter],
  );

  const relative = relativeDayLabel(date, today);
  const isPastDay = date < today;

  async function handleExport() {
    setIsExporting(true);
    try {
      await downloadDailyOverview(date);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dosya indirilemedi.");
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight">
            Günlük görünüm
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
          <label htmlFor="overview-date" className="sr-only">
            Tarih seç
          </label>
          <input
            id="overview-date"
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="mr-1.5 h-10 rounded-lg border border-input bg-popover px-2.5 text-sm [color-scheme:dark]"
          />
          <Button
            onClick={handleExport}
            disabled={isExporting}
            className="h-10 gap-2"
          >
            <Download className="size-4" aria-hidden />
            {isExporting ? "Hazırlanıyor..." : "Excel indir"}
          </Button>
        </div>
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

      {overview && (
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2.5">
          <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
            <dt className="text-xs text-muted-foreground">Kayıt giren</dt>
            <dd className="font-mono text-2xl font-semibold tabular-nums">
              {overview.totals.people}
            </dd>
          </div>
          <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
            <dt className="text-xs text-muted-foreground">Toplam kayıt</dt>
            <dd className="flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold tabular-nums">
                {overview.totals.entries}
              </span>
              <span className="text-xs text-muted-foreground">
                {overview.totals.done} yapılan · {overview.totals.planned}{" "}
                planlanan
              </span>
            </dd>
          </div>
          <div
            className={cn(
              "flex flex-col gap-1 rounded-lg border bg-card px-4 py-3",
              overview.totals.missing > 0
                ? "border-warning-border"
                : "border-border",
            )}
          >
            <dt className="text-xs text-muted-foreground">Kayıt girmeyen</dt>
            <dd
              className={cn(
                "font-mono text-2xl font-semibold tabular-nums",
                overview.totals.missing > 0 && "text-warning",
              )}
            >
              {overview.totals.missing}
            </dd>
          </div>
        </dl>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle"
            aria-hidden
          />
          <label htmlFor="overview-search" className="sr-only">
            Ara
          </label>
          <input
            id="overview-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Kişi, plaka ya da açıklamada ara (örn. Dudullu)"
            className="h-10 w-full rounded-lg border border-input bg-popover pr-3 pl-9 text-sm placeholder:text-subtle"
          />
        </div>
        <div
          role="group"
          aria-label="Kayıt türü"
          className="flex rounded-[10px] border border-border bg-popover p-1"
        >
          {TYPE_FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={typeFilter === option.value}
              onClick={() => setTypeFilter(option.value)}
              className={cn(
                "h-8 rounded-[7px] px-3.5 text-[13px] transition-colors",
                typeFilter === option.value
                  ? "bg-input font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {overview ? (
        <div
          aria-busy={isLoading}
          className={cn(
            "flex flex-wrap items-start gap-6 transition-opacity",
            isLoading && "opacity-60",
          )}
        >
          <section
            aria-label="Kayıtlar"
            className="flex min-w-0 flex-[999_1_560px] flex-col gap-3"
          >
            {visiblePeople.length === 0 ? (
              <p className="rounded-xl border border-border bg-card px-5 py-8 text-center text-sm text-muted-foreground">
                {overview.people.length === 0
                  ? "Bu gün için girilmiş kayıt yok."
                  : "Aramaya uyan kayıt bulunamadı."}
              </p>
            ) : (
              visiblePeople.map((person) => (
                <article
                  key={person.user.id}
                  className="rounded-xl border border-border bg-card"
                >
                  <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-secondary px-4 py-3">
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <h2 className="text-[15px] font-semibold">
                        <Highlight text={fullName(person.user)} query={query} />
                      </h2>
                      {person.user.phone && (
                        <a
                          href={`tel:${person.user.phone}`}
                          className="text-xs text-muted-foreground hover:text-foreground"
                        >
                          {person.user.phone}
                        </a>
                      )}
                    </div>
                    <span className="font-mono text-xs text-muted-foreground">
                      {person.vehicles.map((v) => v.plate).join(" · ")}
                    </span>
                  </header>

                  <ul className="flex flex-col">
                    {person.entries.map((entry) => (
                      <li
                        key={entry.id}
                        className="grid grid-cols-[84px_minmax(0,1fr)_auto] items-start gap-3 border-b border-secondary px-4 py-3 text-sm last:border-b-0"
                      >
                        <span
                          className={cn(
                            "mt-px w-fit rounded-md px-2 py-0.5 text-[11px] font-medium",
                            entry.type === "DONE"
                              ? "bg-primary text-primary-foreground"
                              : "border border-input text-muted-foreground",
                          )}
                        >
                          {entry.type === "DONE" ? "Yapılan" : "Planlanan"}
                        </span>
                        <p className="leading-relaxed whitespace-pre-line">
                          <Highlight text={entry.description} query={query} />
                        </p>
                        <span
                          className="font-mono text-xs text-subtle"
                          title="Giriş saati"
                        >
                          {formatTime(entry.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </article>
              ))
            )}
          </section>

          <aside className="flex min-w-0 flex-[1_1_280px] flex-col gap-3 lg:sticky lg:top-6 lg:max-w-[340px]">
            <div className="flex items-baseline gap-3">
              <h2 className="text-[15px] font-semibold">
                {isPastDay ? "Kayıt girmeyenler" : "Ataması yapılıp kayıt girmeyenler"}
              </h2>
              <span className="text-xs text-subtle">O gün aracı olanlar</span>
            </div>

            {overview.missing.length === 0 ? (
              <p className="rounded-xl border border-border bg-card px-4 py-4 text-sm text-muted-foreground">
                Aracı olan herkes kayıt girmiş.
              </p>
            ) : (
              <ul className="overflow-hidden rounded-xl border border-warning-border bg-card">
                {overview.missing.map((item) => (
                  <li
                    key={item.user.id}
                    className="flex items-center justify-between gap-3 border-b border-secondary px-4 py-3 last:border-b-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {fullName(item.user)}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {item.vehicles.map((v) => v.plate).join(" · ")}
                      </p>
                    </div>
                    {item.user.phone ? (
                      <a
                        href={`tel:${item.user.phone}`}
                        className="flex shrink-0 items-center gap-1.5 rounded-lg border border-input px-2.5 py-1.5 text-xs hover:bg-accent"
                      >
                        <Phone className="size-3.5" aria-hidden />
                        {item.user.phone}
                      </a>
                    ) : (
                      <span className="text-xs text-subtle">Telefon yok</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      ) : (
        isLoading && (
          <p className="text-sm text-muted-foreground">Yükleniyor...</p>
        )
      )}
    </div>
  );
}
