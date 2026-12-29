"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BusFront,
  CarFront,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  Phone,
  Search,
  UserRound,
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
  type OverviewEntry,
  type OverviewPersonDay,
} from "@/lib/daily-overview";
import { cn } from "@/lib/utils";
import { formatPhone } from "@/lib/phone";
import { EntryPhotoAttachment } from "../entry-photos";

function normalize(value: string) {
  return value.toLocaleLowerCase("tr-TR");
}

/** Atama kartlarındaki plaka tasarımı: mavi şeritli beyaz plaka */
function PlateBadge({
  plate,
  small = false,
}: {
  plate: string;
  small?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-stretch overflow-hidden rounded-[5px] border border-black/20 bg-[#F4F4F5] dark:bg-muted text-[#0E0E10] dark:text-foreground",
        small ? "h-6" : "h-7",
      )}
    >
      <span
        aria-hidden
        className={cn("bg-[#1E4FD8]", small ? "w-1.5" : "w-2")}
      />
      <span
        className={cn(
          "flex items-center font-mono font-semibold tracking-[0.06em]",
          small ? "px-1.5 text-[12px]" : "px-2 text-[13px]",
        )}
      >
        {plate}
      </span>
    </span>
  );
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

/** Kaydın ulaşımı: şirket aracı plakası, şahsi araç plakası ya da toplu taşıma */
function transportKey(entry: OverviewEntry) {
  return entry.transportMode === "COMPANY_VEHICLE"
    ? `C:${entry.vehicle?.plate ?? ""}`
    : entry.transportMode === "PERSONAL_VEHICLE"
      ? `P:${entry.personalPlate ?? ""}`
      : "T";
}

const TRANSPORT_ORDER = { C: 0, P: 1, T: 2 } as const;

type TransportGroup = {
  key: string;
  mode: OverviewEntry["transportMode"];
  plate: string | null;
  count: number;
};

/** Kişinin gün içindeki ulaşımları: şirket, şahsi, toplu sırasıyla, kayıt sayısıyla */
function transportGroups(entries: OverviewEntry[]): TransportGroup[] {
  const groups = new Map<string, TransportGroup>();
  for (const entry of entries) {
    const key = transportKey(entry);
    const group = groups.get(key) ?? {
      key,
      mode: entry.transportMode,
      plate:
        entry.transportMode === "COMPANY_VEHICLE"
          ? (entry.vehicle?.plate ?? null)
          : entry.personalPlate,
      count: 0,
    };
    group.count += 1;
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      TRANSPORT_ORDER[a.key[0] as keyof typeof TRANSPORT_ORDER] -
      TRANSPORT_ORDER[b.key[0] as keyof typeof TRANSPORT_ORDER],
  );
}

const TRANSPORT_ICON = {
  COMPANY_VEHICLE: CarFront,
  PERSONAL_VEHICLE: UserRound,
  PUBLIC_TRANSPORT: BusFront,
} as const;

/** Başlıktaki günün özeti: "Şirket 34 EKE 455 ×4 · Şahsi 34 ERK 004 ×3 · Toplu ×1" */
function TransportSummary({ group }: { group: TransportGroup }) {
  const Icon = TRANSPORT_ICON[group.mode];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background py-0.5 pr-2 pl-1.5 text-xs">
      <Icon className="size-3.5 text-muted-foreground" aria-hidden />
      {group.mode !== "PUBLIC_TRANSPORT" && (
        <span className="text-muted-foreground">
          {group.mode === "COMPANY_VEHICLE" ? "Şirket" : "Şahsi"}
        </span>
      )}
      {group.mode === "PUBLIC_TRANSPORT" ? (
        <span className="font-medium">Toplu taşıma</span>
      ) : (
        group.plate && <PlateBadge plate={group.plate} small />
      )}
      <span className="text-[11px] text-muted-foreground tabular-nums">
        ×{group.count}
      </span>
    </span>
  );
}

/** Satır içi küçük etiket; tam plaka üzerine gelince görünür */
function EntryTransport({ entry }: { entry: OverviewEntry }) {
  const Icon = TRANSPORT_ICON[entry.transportMode];
  const plate =
    entry.transportMode === "COMPANY_VEHICLE"
      ? entry.vehicle?.plate
      : entry.transportMode === "PERSONAL_VEHICLE"
        ? entry.personalPlate
        : null;
  // İl kodu başlıktaki özette var; satırda kısa plaka yeter
  const short = plate?.replace(/^\d{2}\s+/, "");
  const label =
    entry.transportMode === "COMPANY_VEHICLE"
      ? "Şirket aracı"
      : entry.transportMode === "PERSONAL_VEHICLE"
        ? "Şahsi araç"
        : "Toplu taşıma";

  return (
    <span
      title={plate ? `${label} · ${plate}` : label}
      className="inline-flex h-5.5 max-w-full items-center gap-1 justify-self-start rounded-md border border-border bg-background px-1.5 text-xs whitespace-nowrap"
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      {entry.transportMode !== "PUBLIC_TRANSPORT" && (
        <span className="text-muted-foreground">
          {entry.transportMode === "COMPANY_VEHICLE" ? "Şirket" : "Şahsi"}
        </span>
      )}
      {short ? (
        <span className="font-mono font-semibold tracking-[0.03em]">{short}</span>
      ) : (
        entry.transportMode === "PUBLIC_TRANSPORT" && (
          <span className="font-medium">Toplu</span>
        )
      )}
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Aramaya göre kişileri ve kayıtlarını süzer */
function filterPeople(people: OverviewPersonDay[], query: string) {
  return people
    .map((person) => {
      if (!query) return person;

      const nameMatches = normalize(fullName(person.user)).includes(query);
      const entries = nameMatches
        ? person.entries
        : person.entries.filter(
          (e) =>
            normalize(e.description).includes(query) ||
            normalize(e.vehicle?.plate ?? e.personalPlate ?? "").includes(
              query,
            ),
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
    () => (overview ? filterPeople(overview.people, query) : []),
    [overview, query],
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
    <div className="vehicle-compact-scale flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight md:text-xl">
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
            <dd className="font-mono text-2xl font-semibold tabular-nums">
              {overview.totals.entries}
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
              visiblePeople.map((person) => {
                // Gün içinde birden fazla ulaşım varsa satırlarda etiket, başlıkta özet
                const groups = transportGroups(person.entries);
                const mixed = groups.length > 1;
                return (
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
                            {formatPhone(person.user.phone)}
                          </a>
                        )}
                      </div>
                      <span className="flex flex-wrap items-center gap-1.5">
                        {person.unusedVehicle && (
                          <span
                            title="Araç atanmış ama kişi kaydında başka ulaşım seçmiş (arızalı / serviste olabilir)"
                            className="inline-flex items-center gap-1.5 text-xs text-warning"
                          >
                            <span className="line-through decoration-warning/70 opacity-60">
                              <PlateBadge plate={person.unusedVehicle.plate} />
                            </span>
                            kullanılmadı{mixed ? "" : ","}
                          </span>
                        )}
                        {mixed ? (
                          groups.map((group) => (
                            <TransportSummary key={group.key} group={group} />
                          ))
                        ) : (
                          <>
                            {person.vehicles.map((v) => (
                              <PlateBadge key={v.id} plate={v.plate} />
                            ))}
                            {person.ownTransport?.mode === "PERSONAL_VEHICLE" && (
                              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                <UserRound className="size-3.5" aria-hidden />
                                {person.unusedVehicle ? "şahsi araçla çıktı" : "Şahsi"}
                                {person.ownTransport.personalPlate && (
                                  <PlateBadge plate={person.ownTransport.personalPlate} />
                                )}
                              </span>
                            )}
                            {person.ownTransport?.mode === "PUBLIC_TRANSPORT" && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                                <BusFront className="size-3.5" aria-hidden />
                                {person.unusedVehicle ? "toplu taşımayla çıktı" : "Toplu taşıma"}
                              </span>
                            )}
                          </>
                        )}
                      </span>
                    </header>

                    <ul className="flex flex-col">
                      {person.entries.map((entry) => (
                        <li
                          key={entry.id}
                          className={cn(
                            "grid items-start gap-3 border-b border-secondary px-4 py-2.5 text-sm last:border-b-0",
                            mixed
                              ? "grid-cols-[44px_136px_minmax(0,1fr)] md:grid-cols-[36px_116px_minmax(0,1fr)]"
                              : "grid-cols-[44px_minmax(0,1fr)] md:grid-cols-[36px_minmax(0,1fr)]",
                          )}
                        >
                          <span
                            className="pt-0.5 font-mono text-xs leading-5 text-subtle"
                            title="Giriş saati"
                          >
                            {formatTime(entry.createdAt)}
                          </span>
                          {mixed && <EntryTransport entry={entry} />}
                          <div className="flex min-w-0 items-start justify-between gap-3">
                            <p className="min-w-0 leading-relaxed whitespace-pre-line">
                              <Highlight text={entry.description} query={query} />
                            </p>
                            <EntryPhotoAttachment photos={entry.photos} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })
            )}
          </section>

          <aside className="flex min-w-0 flex-[1_1_280px] flex-col gap-3 lg:sticky lg:top-6 lg:max-w-[340px]">
            <div className="flex items-baseline gap-3">
              <h2 className="text-[15px] font-semibold">
                {isPastDay
                  ? "Kayıt girmeyenler"
                  : "Ataması yapılıp kayıt girmeyenler"}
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
                      <span className="mt-1 flex flex-wrap gap-1">
                        {item.vehicles.map((v) => (
                          <PlateBadge key={v.id} plate={v.plate} small />
                        ))}
                      </span>
                    </div>
                    {item.user.phone ? (
                      <a
                        href={`tel:${item.user.phone}`}
                        className="flex shrink-0 items-center gap-1.5 rounded-lg border border-input px-2.5 py-1.5 text-xs hover:bg-accent"
                      >
                        <Phone className="size-3.5" aria-hidden />
                        {formatPhone(item.user.phone)}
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