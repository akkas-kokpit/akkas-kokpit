"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Plus,
  X,
} from "lucide-react";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import {
  dayRange,
  fetchAssignments,
  splitIso,
  statusOf,
  toIso,
  todayInIstanbul,
  type Assignment,
} from "@/lib/assignments";
import { addDays, formatDayLong } from "@/lib/daily-entries";
import { fetchUsers, type Person } from "@/lib/users";
import { cn } from "@/lib/utils";
import { fetchVehicles, type Vehicle } from "@/lib/vehicles";

import {
  AssignmentFormPanel,
  type FormTarget,
} from "./assignments/assignment-form-panel";
import {
  computeAvailability,
  nextQuarter,
  type DayAvailability,
} from "./assignments/day-availability";
import { FixedVehicleList } from "./assignments/fixed-vehicle-list";
import { VehicleDayCard } from "./assignments/vehicle-day-card";

const KIND_ORDER = { free: 0, partial: 1, full: 2 } as const;
const USAGE_ORDER = { POOL: 0, FIXED: 1 } as const;

const weekdayFormatter = new Intl.DateTimeFormat("tr-TR", {
  weekday: "long",
  timeZone: "UTC",
});

function weekdayOf(date: string) {
  const name = weekdayFormatter.format(new Date(`${date}T12:00:00Z`));
  return name.charAt(0).toLocaleUpperCase("tr-TR") + name.slice(1);
}

function byPlate(a: Vehicle, b: Vehicle) {
  return a.plate.localeCompare(b.plate, "tr");
}

/** Sabit araçta süresiz normal atama varsa araç birinde demektir */
function hasOwner(list: Assignment[]) {
  return list.some((a) => a.kind === "REGULAR" && !a.endedAt);
}

type PoolCard = {
  vehicle: Vehicle;
  assignments: Assignment[];
  availability: DayAvailability;
};

/** "Yarın 4 değişken araçtan 2 tanesi boş, 1 tanesi kısmen boş, 1 tanesi dolu." */
function buildSummary(prefix: string, cards: PoolCard[]) {
  if (cards.length === 0) return `${prefix} için atanabilir araç yok.`;

  const count = (kind: DayAvailability["kind"]) =>
    cards.filter((c) => c.availability.kind === kind).length;
  const free = count("free");
  const partial = count("partial");
  const full = count("full");

  const parts = [
    free > 0 && `${free} tanesi boş`,
    partial > 0 && `${partial} tanesi kısmen boş`,
    full > 0 && `${full} tanesi dolu`,
  ].filter(Boolean);

  return `${prefix} ${cards.length} atanabilir araçtan ${parts.join(", ")}.`;
}

export function AssignmentsScreen() {
  const [today, setToday] = useState(todayInIstanbul);
  const [date, setDate] = useState(today);
  const [now, setNow] = useState(() => new Date());

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [target, setTarget] = useState<FormTarget | null>(null);
  const requestRef = useRef(0);

  // "Şu an boş" gibi durumlar ve çubuktaki şu an çizgisi için her dakika güncelle
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
      setToday(todayInIstanbul());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadDay = useCallback(async (day: string) => {
    const requestId = ++requestRef.current;
    setIsLoading(true);

    try {
      const { from, to } = dayRange(day);
      const result = await fetchAssignments(from, to);
      if (requestId !== requestRef.current) return;
      setAssignments(result);
      setError(null);
    } catch (err) {
      if (requestId === requestRef.current) {
        setError(err instanceof Error ? err.message : "Atamalar yüklenemedi.");
      }
    } finally {
      if (requestId === requestRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [vehicleList, peopleList] = await Promise.all([
          fetchVehicles(),
          fetchUsers(),
        ]);
        setVehicles(vehicleList);
        setPeople(peopleList);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Veriler yüklenemedi.");
      }
    })();
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDay(date);
  }, [date, loadDay]);

  const isToday = date === today;
  const isPast = date < today;
  const tomorrow = addDays(today, 1);
  const dayAfter = addDays(today, 2);

  // Türü belirlenmemiş araçlara atama yapılamaz, bu ekranda gösterilmez
  const activeVehicles = useMemo(
    () =>
      vehicles
        .filter((v) => v.isActive && v.usageType !== null)
        .sort(
          (a, b) =>
            (a.usageType ? USAGE_ORDER[a.usageType] : 99) -
              (b.usageType ? USAGE_ORDER[b.usageType] : 99) || byPlate(a, b),
        ),
    [vehicles],
  );

  // Türü belirlenmemiş aktif araçlar: bu ekranda gösterilmez, sadece uyarı çıkar
  const unsetCount = useMemo(
    () => vehicles.filter((v) => v.isActive && v.usageType === null).length,
    [vehicles],
  );

  const assignmentsByVehicle = useMemo(() => {
    const map = new Map<number, Assignment[]>();
    for (const assignment of [...assignments].sort((a, b) =>
      a.startedAt.localeCompare(b.startedAt),
    )) {
      const list = map.get(assignment.vehicle.id) ?? [];
      list.push(assignment);
      map.set(assignment.vehicle.id, list);
    }
    return map;
  }, [assignments]);

  const poolCards = useMemo<PoolCard[]>(
    () =>
      activeVehicles
        .map((vehicle) => {
          const list = assignmentsByVehicle.get(vehicle.id) ?? [];
          return {
            vehicle,
            assignments: list,
            availability: computeAvailability(date, list, now, isToday),
          };
        })
        // Değişken araçlar her zaman; sabit araç sadece kimsede değilse
        .filter(
          (card) =>
            card.vehicle.usageType === "POOL" || !hasOwner(card.assignments),
        )
        .sort(
          (a, b) =>
            KIND_ORDER[a.availability.kind] - KIND_ORDER[b.availability.kind] ||
            byPlate(a.vehicle, b.vehicle),
        ),
    [activeVehicles, assignmentsByVehicle, date, now, isToday],
  );

  /**
   * Ataması bitmemiş (şu an süren ya da ileride olan) araç sadece altta listelenir.
   * Atama bitince araç boşa düşer ve kartta görünür.
   */
  const { openPoolCards, busyPoolVehicles } = useMemo(() => {
    const isAssigned = (card: PoolCard) =>
      card.assignments.some((a) => {
        const status = statusOf(a, now);
        return status === "ACTIVE" || status === "UPCOMING";
      });

    return {
      openPoolCards: poolCards.filter((card) => !isAssigned(card)),
      busyPoolVehicles: poolCards
        .filter(isAssigned)
        .map((card) => card.vehicle),
    };
  }, [poolCards, now]);

  const fixedVehicles = useMemo(
    () =>
      activeVehicles.filter(
        (v) =>
          v.usageType === "FIXED" &&
          hasOwner(assignmentsByVehicle.get(v.id) ?? []),
      ),
    [activeVehicles, assignmentsByVehicle],
  );

  /** Alttaki liste: ataması bitmemiş değişken araçlar, sonra sabit araçlar */
  const listedVehicles = useMemo(
    () => [...busyPoolVehicles, ...fixedVehicles],
    [busyPoolVehicles, fixedVehicles],
  );

  const dayPrefix = isToday
    ? "Bugün"
    : date === tomorrow
      ? "Yarın"
      : formatDayLong(date);

  function changeDate(next: string) {
    setTarget(null);
    setNotice(null);
    setDate(next);
  }

  function openCreate(
    vehicleId: number,
    startTime: string,
    endTime?: string,
    startDate: string = date,
  ) {
    setNotice(null);
    setTarget({
      mode: "create",
      vehicleId,
      lockVehicle: true, // kullanıcı aracı bilerek seçti, formda değiştirilemez
      startDate,
      startTime,
      endTime,
    });
  }

  function openEdit(assignment: Assignment) {
    setNotice(null);
    setTarget({ mode: "edit", assignment });
  }

  /** Sabit araçta ya da boşluk bulunamazsa: bugünse ilk çeyrek saat, değilse 08:00 */
  function defaultStart() {
    return isToday ? nextQuarter(now) : "08:00";
  }

  /** Üstteki "Atama yap": araç seçili gelmez, kullanıcı formda seçer */
  function openQuickCreate() {
    setNotice(null);
    setTarget({
      mode: "create",
      vehicleId: undefined,
      lockVehicle: false,
      startDate: date,
      startTime: defaultStart(),
    });
  }

  /** Alttaki listeden atama ("Başkasına ver" / "Değiştir") */
  function openCreateFromList(vehicle: Vehicle) {
    // Sabit araç: sahiplik henüz başlamadıysa form sahipliğin başladığı andan açılsın,
    // böylece form sahibi tanır ve "Geçici ver / Kalıcı ver" seçeneği çıkar
    const owner = (assignmentsByVehicle.get(vehicle.id) ?? []).find(
      (a) => a.kind === "REGULAR" && !a.endedAt,
    );
    if (vehicle.usageType === "FIXED" && owner) {
      const start = defaultStart();
      const ownerStartsLater =
        Date.parse(owner.startedAt) > Date.parse(toIso(date, start));

      if (ownerStartsLater) {
        const ownerStart = splitIso(owner.startedAt);
        openCreate(vehicle.id, ownerStart.time, undefined, ownerStart.date);
      } else {
        openCreate(vehicle.id, start);
      }
      return;
    }

    // Değişken araç: formu bir sonraki boş saatle aç
    const suggestion = poolCards.find((card) => card.vehicle.id === vehicle.id)
      ?.availability.suggestion;
    openCreate(
      vehicle.id,
      suggestion?.startTime ?? defaultStart(),
      suggestion?.endTime,
    );
  }

  async function handleDone(message: string) {
    setNotice(message);
    setTarget(null);
    await loadDay(date);
  }

  const selectedVehicleId =
    target?.mode === "create"
      ? target.vehicleId
      : target?.assignment.vehicle.id;
  const selectedAssignmentId =
    target?.mode === "edit" ? target.assignment.id : undefined;

  const quickDays = [
    { value: today, label: "Bugün" },
    { value: tomorrow, label: "Yarın" },
    { value: dayAfter, label: weekdayOf(dayAfter) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight">Atamalar</h1>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {isLoading
              ? "Yükleniyor..."
              : isPast
                ? `${formatDayLong(date)}, geçmiş gün. Sadece görüntülenebilir.`
                : buildSummary(dayPrefix, poolCards)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            aria-label="Önceki gün"
            onClick={() => changeDate(addDays(date, -1))}
            className="size-10 p-0"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>

          <div className="flex rounded-[10px] border border-border bg-popover p-1">
            {quickDays.map((day) => {
              const isSelected = day.value === date;
              return (
                <button
                  key={day.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => changeDate(day.value)}
                  className={cn(
                    "h-[34px] rounded-[7px] px-3.5 text-[13px] transition-colors",
                    isSelected
                      ? "bg-input font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {day.label}
                </button>
              );
            })}
          </div>

          <Button
            variant="ghost"
            aria-label="Sonraki gün"
            onClick={() => changeDate(addDays(date, 1))}
            className="size-10 p-0"
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>

          <label htmlFor="assign-date" className="sr-only">
            Tarihe git
          </label>
          <input
            id="assign-date"
            type="date"
            value={date}
            onChange={(e) => e.target.value && changeDate(e.target.value)}
            className="h-10 rounded-lg border border-input bg-popover px-2.5 text-sm [color-scheme:dark]"
          />

          {!isPast && activeVehicles.length > 0 && (
            <Button onClick={openQuickCreate} className="ml-1 h-10 gap-2">
              <Plus className="size-4" aria-hidden />
              Atama yap
            </Button>
          )}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-border bg-card px-4 py-3 text-sm"
        >
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Bildirimi kapat"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {unsetCount > 0 && !isPast && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          <span className="flex-1">
            {unsetCount} aracın türü belirlenmemiş, bu araçlara atama
            yapılamıyor.
          </span>
          <Link
            href="/araclar"
            className="font-semibold underline-offset-2 hover:underline"
          >
            Araçlar&apos;da seç →
          </Link>
        </div>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <div
          aria-busy={isLoading}
          className={cn(
            "flex min-w-0 flex-[999_1_640px] flex-col gap-8 transition-opacity",
            isLoading && "opacity-60",
          )}
        >
          <section
            aria-labelledby="pool-heading"
            className="flex flex-col gap-3"
          >
            <div className="flex items-baseline gap-3">
              <h2 id="pool-heading" className="text-[15px] font-semibold">
                Boş araçlar
              </h2>
              <span className="text-xs text-subtle">Atanabilir araçlar</span>
            </div>

            {poolCards.length === 0 ? (
              <p className="rounded-xl border border-border bg-card px-5 py-6 text-sm text-muted-foreground">
                Atanabilir araç yok.
              </p>
            ) : openPoolCards.length === 0 ? (
              <p className="rounded-xl border border-border bg-card px-5 py-6 text-sm text-muted-foreground">
                Boş araç yok. Hepsi atanmış.
              </p>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">
                {openPoolCards.map((card) => (
                  <VehicleDayCard
                    key={card.vehicle.id}
                    vehicle={card.vehicle}
                    date={date}
                    assignments={card.assignments}
                    availability={card.availability}
                    now={now}
                    readOnly={isPast}
                    isSelected={selectedVehicleId === card.vehicle.id}
                    selectedAssignmentId={selectedAssignmentId}
                    onAssign={(startTime, endTime) =>
                      openCreate(card.vehicle.id, startTime, endTime)
                    }
                    onEdit={openEdit}
                  />
                ))}
              </div>
            )}
          </section>

          <section
            aria-labelledby="list-heading"
            className="flex flex-col gap-3"
          >
            <div className="flex items-baseline gap-3">
              <h2 id="list-heading" className="text-[15px] font-semibold">
                Atanmış araçlar
              </h2>
              <span className="text-xs text-subtle">
                Ataması bitmemiş araçlar ve sabit araçlar
              </span>
            </div>

            <FixedVehicleList
              vehicles={listedVehicles}
              assignmentsByVehicle={assignmentsByVehicle}
              date={date}
              now={now}
              readOnly={isPast}
              selectedVehicleId={selectedVehicleId}
              selectedAssignmentId={selectedAssignmentId}
              onAssign={openCreateFromList}
              onEdit={openEdit}
            />
          </section>
        </div>

        {target && (
          <aside className="min-w-0 flex-[1_1_320px] lg:sticky lg:top-6 lg:max-w-[360px]">
            <AssignmentFormPanel
              key={
                target.mode === "edit"
                  ? `edit-${target.assignment.id}`
                  : `create-${target.vehicleId ?? "none"}-${target.startDate}-${target.startTime}-${target.endTime ?? ""}`
              }
              target={target}
              vehicles={activeVehicles}
              people={people}
              dayAssignments={assignments}
              now={now}
              onCancel={() => setTarget(null)}
              onDone={handleDone}
            />
          </aside>
        )}
      </div>
    </div>
  );
}
