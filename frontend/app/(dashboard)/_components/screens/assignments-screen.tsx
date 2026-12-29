"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CarFront,
  ChevronDown,
  Lock,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Plus,
  Search,
  X,
} from "lucide-react";

import Link from "next/link";

import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  LOOKAHEAD_DAYS,
  cancelAssignment,
  dayRange,
  endAssignment,
  endServiceHold,
  fetchAssignments,
  fetchServiceHolds,
  formatShort,
  fullName,
  returnToOwnerNow,
  splitIso,
  statusOf,
  toIso,
  serviceHoldEnd,
  todayInIstanbul,
  type Assignment,
  type ServiceHold,
} from "@/lib/assignments";
import { addDays, formatDayLong } from "@/lib/daily-entries";
import { fetchDailyReport, type DailyReport } from "@/lib/daily-reports";
import { fetchUsers, type Person } from "@/lib/users";
import { cn } from "@/lib/utils";
import {
  fetchVehicleRequest,
  notifyVehicleRequestsChanged,
  vehicleRequestRange,
  type VehicleRequest,
} from "@/lib/vehicle-requests";
import {
  fetchVehicles,
  type Vehicle,
  type VehicleLocation,
} from "@/lib/vehicles";

import { AssignmentDetailDrawer } from "./assignments/assignment-detail-drawer";
import {
  AssignmentFormPanel,
  type FormTarget,
} from "./assignments/assignment-form-panel";
import {
  computeAvailability,
  nextQuarter,
  withDative,
  type DayAvailability,
} from "./assignments/day-availability";
import { FixedVehicleList } from "./assignments/fixed-vehicle-list";
import { ActivityList, CancellationsTable } from "./car-reports/report-parts";
import { VehicleDayCard } from "./assignments/vehicle-day-card";
import { ReturnHoldDialog } from "./assignments/return-hold-dialog";
import { ServiceHoldDialog } from "./assignments/service-hold-dialog";
import { LOCATION_TONES } from "./vehicles/location-tones";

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

/** Arama için: Türkçe küçük harf, boşluksuz ("34 ABC 12" = "34abc12") */
function normalizeSearch(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

function byPlate(a: Vehicle, b: Vehicle) {
  return a.plate.localeCompare(b.plate, "tr");
}

/** Sabit araçta süresiz normal atama varsa araç birinde demektir */
function hasOwner(list: Assignment[]) {
  return list.some((a) => a.kind === "REGULAR" && !a.endedAt);
}

/** 5 dakikalık adıma yuvarlanmış şu an */
function nowRounded(): Date {
  const step = 5 * 60 * 1000;
  return new Date(Math.ceil(Date.now() / step) * step);
}

/**
 * Talepten atama formu: kişi ve saatler talepten gelir.
 * Talebin başlangıcı geçmişse teslim şu andan başlar.
 */
function requestTarget(request: VehicleRequest, vehicleId?: number): FormTarget {
  const startAt = new Date(request.startAt);
  const start = splitIso(startAt.getTime() < Date.now() ? nowRounded() : startAt);
  const end = splitIso(request.endAt);

  return {
    mode: "create",
    vehicleId,
    lockVehicle: vehicleId !== undefined,
    startDate: start.date,
    startTime: start.time,
    request: {
      id: request.id,
      userId: request.requester.id,
      personName: fullName(request.requester),
      destination: request.destination,
      note: request.note,
      endDate: end.date,
      endTime: end.time,
    },
  };
}

/* ---------------- Bölge (konum) ---------------- */

/** Konumu girilmemiş araçlar "NONE" bölgesinde toplanır */
type Region = VehicleLocation | "NONE";
type RegionFilter = "all" | Region;

const REGION_ORDER: Region[] = ["EUROPE", "ANATOLIA", "OTHER", "NONE"];

function regionOf(vehicle: Vehicle): Region {
  return vehicle.location ?? "NONE";
}

function regionLabel(region: Region) {
  return region === "NONE" ? "Konumu belirtilmemiş" : LOCATION_TONES[region].label;
}

type PoolCard = {
  vehicle: Vehicle;
  assignments: Assignment[];
  availability: DayAvailability;
  /** Geçici geri alınmış ve dönüşe kadar kullanılamaz ya da serviste (tamir, bakım, muayene) */
  onHold: boolean;
  /** Araç serviste (atamadan bağımsız kayıt) */
  serviceHold?: ServiceHold;
};

/** "Yarın 4 değişken araçtan 2 tanesi boş, 1 tanesi kısmen boş, 1 tanesi dolu." */
function buildSummary(prefix: string, cards: PoolCard[]) {
  if (cards.length === 0) return `${prefix} için atanabilir araç yok.`;

  // Tamirdeki araç boş sayılmaz, ayrıca yazılır
  const count = (kind: DayAvailability["kind"]) =>
    cards.filter((c) => !c.onHold && c.availability.kind === kind).length;
  const free = count("free");
  const partial = count("partial");
  const full = count("full");
  const onHold = cards.filter((c) => c.onHold).length;

  const parts = [
    free > 0 && `${free} tanesi boş`,
    partial > 0 && `${partial} tanesi kısmen boş`,
    full > 0 && `${full} tanesi dolu`,
    onHold > 0 && `${onHold} tanesi serviste`,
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
  /** Seçili günden sonra başlayan atamalar (kartta "atanacak" bilgisi için) */
  const [upcoming, setUpcoming] = useState<Assignment[]>([]);
  /** Seçili günün iptalleri ve gün içindeki işlemleri (günlük rapordan) */
  const [dayLog, setDayLog] = useState<DailyReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  /** Sadece yükleme hataları; işlem sonuçları toast ile gösterilir */
  const [error, setError] = useState<string | null>(null);

  const [target, setTarget] = useState<FormTarget | null>(null);
  /** Detay panelinde açık olan atama */
  const [detailId, setDetailId] = useState<number | null>(null);
  /** Düzenlenen bekleyen dönüş kaydı (geçici geri alınmış araç) */
  const [editingReturn, setEditingReturn] = useState<Assignment | null>(null);
  /** Seçili günün servis kayıtları (tamir, bakım, muayene) */
  const [serviceHolds, setServiceHolds] = useState<ServiceHold[]>([]);
  /** Servise alınacak araç ("Servise al" penceresi) */
  const [serviceVehicle, setServiceVehicle] = useState<Vehicle | null>(null);
  /** Bölge filtresi: hem boş hem atanmış araçlara uygulanır */
  const [regionFilter, setRegionFilter] = useState<RegionFilter>("all");
  /** Sadece serviste olan araçları göster (tamir, bakım, muayene) */
  const [serviceOnly, setServiceOnly] = useState(false);
  /** "Atanmış araçlar" listesinde arama: plaka ya da kişi adı */
  const [listQuery, setListQuery] = useState("");
  /** "Gelen Araç Talepleri"nden gelindiyse araç seçilecek talep */
  const [pendingRequest, setPendingRequest] = useState<VehicleRequest | null>(null);
  const { toasts, showToast, dismissToast } = useToasts();
  const requestRef = useRef(0);

  // Başka sayfadan "/atamalar?tarih=2026-10-31" ile gelinirse o gün açılsın.
  // "&talep=12" de varsa o talep için araç seçme modu açılır.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const value = params.get("tarih");
    if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDate(value);
    }

    const requestId = Number(params.get("talep"));
    if (Number.isInteger(requestId) && requestId > 0) {
      fetchVehicleRequest(requestId)
        .then((request) => {
          if (request.status !== "PENDING" || request.isExpired) {
            setError(
              request.status === "ASSIGNED"
                ? "Bu talebe zaten araç atanmış."
                : "Bu talep artık beklemiyor, araç atanamaz.",
            );
            window.history.replaceState(null, "", "/atamalar");
            return;
          }
          setPendingRequest(request);
        })
        .catch((err) =>
          setError(err instanceof Error ? err.message : "Araç talebi yüklenemedi."),
        );
    }
  }, []);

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
      const [result, later, report, holds] = await Promise.all([
        fetchAssignments(from, to),
        fetchAssignments(to, toIso(addDays(day, LOOKAHEAD_DAYS), "00:00")),
        // Rapor gelmezse atama ekranı yine çalışsın
        fetchDailyReport(day).catch(() => null),
        // Servis kayıtları gelmezse ekran yine çalışsın (kilit backend'de de var)
        fetchServiceHolds(from, to).catch(() => [] as ServiceHold[]),
      ]);
      if (requestId !== requestRef.current) return;

      setAssignments(result);
      setServiceHolds(holds);
      setDayLog(report);
      // Sadece gün bittikten sonra başlayanlar; seçili güne taşanlar zaten result'ta
      const dayEnd = Date.parse(to);
      setUpcoming(later.filter((a) => Date.parse(a.startedAt) >= dayEnd));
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

  /** Her araç için seçili günden sonraki ilk atama */
  const nextByVehicle = useMemo(() => {
    const map = new Map<number, Assignment>();
    for (const a of upcoming) {
      const current = map.get(a.vehicle.id);
      if (!current || Date.parse(a.startedAt) < Date.parse(current.startedAt)) {
        map.set(a.vehicle.id, a);
      }
    }
    return map;
  }, [upcoming]);

  /**
   * Araç başına servis kaydı. Bugün için şu an süren, diğer günlerde o günle
   * kesişen kayıt (dönüşü geçmiş olanlar düşer).
   */
  const serviceHoldByVehicle = useMemo(() => {
    const map = new Map<number, ServiceHold>();
    const ref = isToday ? now.getTime() : Date.parse(dayRange(date).from);
    for (const h of serviceHolds) {
      const end = serviceHoldEnd(h);
      if (end && Date.parse(end) <= ref) continue;
      map.set(h.vehicleId, h);
    }
    return map;
  }, [serviceHolds, isToday, now, date]);

  /** Detay panelindeki atama: her yüklemede güncel halini gösterir */
  const detailAssignment = useMemo(
    () =>
      detailId === null
        ? null
        : (assignments.find((a) => a.id === detailId) ??
          upcoming.find((a) => a.id === detailId) ??
          null),
    [detailId, assignments, upcoming],
  );

  const poolCards = useMemo<PoolCard[]>(
    () =>
      activeVehicles
        .map((vehicle) => {
          const list = assignmentsByVehicle.get(vehicle.id) ?? [];
          const next = nextByVehicle.get(vehicle.id);
          const serviceHold = serviceHoldByVehicle.get(vehicle.id);
          return {
            vehicle,
            assignments: list,
            availability: computeAvailability(date, list, now, isToday),
            onHold:
              !!serviceHold || (!!next?.resumedFromId && !!next.vehicleUnavailable),
            serviceHold,
          };
        })
        // Değişken araçlar her zaman; sabit araç sadece kimsede değilse
        .filter(
          (card) =>
            card.vehicle.usageType === "POOL" || !hasOwner(card.assignments),
        )
        // Tamirdeki araçlar en sona
        .sort(
          (a, b) =>
            Number(a.onHold) - Number(b.onHold) ||
            KIND_ORDER[a.availability.kind] - KIND_ORDER[b.availability.kind] ||
            byPlate(a.vehicle, b.vehicle),
        ),
    [
      activeVehicles,
      assignmentsByVehicle,
      nextByVehicle,
      serviceHoldByVehicle,
      date,
      now,
      isToday,
    ],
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

  /** Ekranda görünen (boş + atanmış) araçların bölgelere göre sayısı */
  const regionCounts = useMemo(() => {
    const counts: Record<Region, number> = {
      EUROPE: 0,
      ANATOLIA: 0,
      OTHER: 0,
      NONE: 0,
    };
    for (const card of openPoolCards) counts[regionOf(card.vehicle)]++;
    for (const vehicle of listedVehicles) counts[regionOf(vehicle)]++;
    return counts;
  }, [openPoolCards, listedVehicles]);

  // Hiçbir araçta konum yoksa filtre gösterilmez
  const hasRegions =
    regionCounts.EUROPE + regionCounts.ANATOLIA + regionCounts.OTHER > 0;
  const activeRegion: RegionFilter = hasRegions ? regionFilter : "all";

  const regionOptions = REGION_ORDER.filter(
    (region) =>
      region !== "NONE" ||
      regionCounts.NONE > 0 ||
      activeRegion === "NONE",
  );

  const inRegion = useCallback(
    (vehicle: Vehicle) =>
      activeRegion === "all" || regionOf(vehicle) === activeRegion,
    [activeRegion],
  );

  /** Serviste olan (kilitli) boş araç sayısı: filtre çipinde gösterilir */
  const onHoldCount = useMemo(
    () => openPoolCards.filter((card) => card.onHold && inRegion(card.vehicle)).length,
    [openPoolCards, inRegion],
  );
  const showServiceOnly = serviceOnly && onHoldCount > 0;

  // Sıralama değişmez; bölge filtresi seçiliyse sadece o bölgedekiler kalır.
  // "Serviste" seçiliyse sadece kilitli araçlar.
  const poolInRegion = useMemo(
    () =>
      openPoolCards.filter(
        (card) => inRegion(card.vehicle) && (!showServiceOnly || card.onHold),
      ),
    [openPoolCards, inRegion, showServiceOnly],
  );

  const listedInRegion = useMemo(
    () => listedVehicles.filter(inRegion),
    [listedVehicles, inRegion],
  );

  /** Arama: plaka, aracı kullanan kişi ya da sabit aracın sahibi */
  const searchQuery = normalizeSearch(listQuery);
  const listedMatches = useMemo(() => {
    if (!searchQuery) return listedInRegion;
    return listedInRegion.filter((vehicle) => {
      const names = (assignmentsByVehicle.get(vehicle.id) ?? []).flatMap((a) => [
        fullName(a.user),
        ...(a.kind === "TEMPORARY" && a.owner ? [fullName(a.owner)] : []),
      ]);
      const next = nextByVehicle.get(vehicle.id);
      if (next) names.push(fullName(next.user));
      return [vehicle.plate, ...names].some((text) =>
        normalizeSearch(text).includes(searchQuery),
      );
    });
  }, [listedInRegion, assignmentsByVehicle, nextByVehicle, searchQuery]);

  const totalShown = Object.values(regionCounts).reduce((a, b) => a + b, 0);

  const dayPrefix = isToday
    ? "Bugün"
    : date === tomorrow
      ? "Yarın"
      : formatDayLong(date);

  function changeDate(next: string) {
    setTarget(null);
    setDetailId(null);
    setDate(next);
  }

  function openCreate(
    vehicleId: number,
    startTime: string,
    endTime?: string,
    startDate: string = date,
  ) {
    setDetailId(null);
    // Talep için araç seçiliyorsa kişi ve saatler talepten gelir
    if (pendingRequest) {
      setTarget(requestTarget(pendingRequest, vehicleId));
      return;
    }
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
    setDetailId(null);
    setTarget({ mode: "edit", assignment });
  }

  /** Kişiye basınca: detay paneli */
  function openDetail(assignment: Assignment) {
    setDetailId(assignment.id);
  }

  /** Sabit araçta ya da boşluk bulunamazsa: bugünse ilk çeyrek saat, değilse 08:00 */
  function defaultStart() {
    return isToday ? nextQuarter(now) : "08:00";
  }

  /** Üstteki "Atama yap": araç seçili gelmez, kullanıcı formda seçer */
  function openQuickCreate() {
    setDetailId(null);
    if (pendingRequest) {
      setTarget(requestTarget(pendingRequest));
      return;
    }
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
  /** İşlemden sonra: listeyi yenile ve saati güncelle (yoksa araç bir dakika dolu görünür) */
  async function refresh() {
    await loadDay(date);
    setNow(new Date());
  }

  async function handleDone(message: string) {
    const fromRequest = target?.mode === "create" && !!target.request;
    showToast({ kind: "success", title: message });
    setTarget(null);
    if (fromRequest) {
      // Talep "Atandı" oldu: araç seçme modu kapanır, menüdeki sayı düşer
      setPendingRequest(null);
      window.history.replaceState(null, "", "/atamalar");
      notifyVehicleRequestsChanged();
    }
    await refresh();
  }

  /** Talep için araç seçmekten vazgeç: ekran normal atama ekranına döner */
  function leaveRequestMode() {
    setPendingRequest(null);
    setTarget(null);
    window.history.replaceState(null, "", "/atamalar");
  }

  /** Formda aynı atama açıksa kapatır */
  function closeFormFor(assignment: Assignment) {
    setTarget((t) =>
      t?.mode === "edit" && t.assignment.id === assignment.id ? null : t,
    );
  }

  /** "Şimdi bitir": önce onay toast'ı */
  function requestEnd(assignment: Assignment) {
    const plate = assignment.vehicle.plate;
    const owner = assignment.kind === "TEMPORARY" ? assignment.owner : null;

    showToast({
      kind: "confirm",
      title: `${plate} ataması şimdi bitsin mi?`,
      description: owner
        ? `Geçici atama bitecek, araç ${fullName(owner)} adına dönecek.`
        : `${fullName(assignment.user)} adına olan atama bitecek, araç boşa çıkacak. Kullanılan süre kayıtlı kalır.`,
      actionLabel: "Şimdi bitir",
      danger: true,
      onAction: () => void applyEnd(assignment),
    });
  }

  async function applyEnd(assignment: Assignment) {
    const plate = assignment.vehicle.plate;
    const owner = assignment.kind === "TEMPORARY" ? assignment.owner : null;

    try {
      await endAssignment(assignment.id, "now");
      closeFormFor(assignment);
      showToast({
        kind: "success",
        title: owner
          ? `Geçici atama bitirildi, ${plate} ${fullName(owner)} adına geri döndü.`
          : `Atama bitirildi, ${plate} boşa çıktı.`,
      });
      await refresh();
    } catch (err) {
      showToast({
        kind: "error",
        title: "Atama bitirilemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  /** Geçici geri alınmış aracı "Sahibine döndür": önce onay toast'ı */
  function requestReturnNow(pending: Assignment) {
    setEditingReturn(null);
    const plate = pending.vehicle.plate;
    showToast({
      kind: "confirm",
      title: `${plate} şimdi ${withDative(fullName(pending.user))} dönsün mü?`,
      description: `Dönüş ${formatShort(pending.startedAt)} için planlıydı. Araç hemen ${fullName(pending.user)} adına atanacak.`,
      actionLabel: "Sahibine döndür",
      onAction: () => void applyReturnNow(pending),
    });
  }

  async function applyReturnNow(pending: Assignment) {
    try {
      await returnToOwnerNow(pending.id);
      showToast({
        kind: "success",
        title: `${pending.vehicle.plate} ${fullName(pending.user)} adına döndü.`,
      });
      await refresh();
    } catch (err) {
      showToast({
        kind: "error",
        title: "Araç sahibine döndürülemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  /** "Servisten döndü": önce onay toast'ı */
  function requestEndService(hold: ServiceHold) {
    const vehicle = vehicles.find((v) => v.id === hold.vehicleId);
    const plate = vehicle?.plate ?? "Araç";
    showToast({
      kind: "confirm",
      title: `${plate} servisten döndü mü?`,
      description: "Kilit kalkacak, araç hemen atanabilir olacak. Servis kaydı geçmişte kalır.",
      actionLabel: "Servisten döndü",
      onAction: () => void applyEndService(hold, plate),
    });
  }

  async function applyEndService(hold: ServiceHold, plate: string) {
    try {
      await endServiceHold(hold.id);
      showToast({ kind: "success", title: `${plate} servisten döndü, atanabilir.` });
      await refresh();
    } catch (err) {
      showToast({
        kind: "error",
        title: "Servis kaydı kapatılamadı.",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  /** "İptal et" (sadece detay panelinden): önce onay toast'ı */
  function requestCancel(assignment: Assignment) {
    showToast({
      kind: "confirm",
      title: `${assignment.vehicle.plate} ataması iptal edilsin mi?`,
      description: `${fullName(assignment.user)} adına planlanan atama iptal edilecek. Kayıt silinmez, raporda iptal olarak görünür.`,
      actionLabel: "İptal et",
      danger: true,
      onAction: () => void applyCancel(assignment),
    });
  }

  async function applyCancel(assignment: Assignment) {
    try {
      await cancelAssignment(assignment.id, null);
      closeFormFor(assignment);
      setDetailId(null);
      showToast({
        kind: "success",
        title: `${assignment.vehicle.plate} için ${fullName(assignment.user)} adına planlanan atama iptal edildi.`,
      });
      await refresh();
    } catch (err) {
      showToast({
        kind: "error",
        title: "Atama iptal edilemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    }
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
    <div className="vehicle-compact-scale flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight md:text-xl">Atamalar</h1>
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
                    "h-8.5 rounded-[7px] px-3.5 text-[13px] transition-colors",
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

      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {pendingRequest && (() => {
        const requestDay = splitIso(
          Date.parse(pendingRequest.startAt) < Date.now()
            ? new Date()
            : pendingRequest.startAt,
        ).date;
        const isOtherDay = date !== requestDay;

        return (
          // İnce şerit: sayfa kaysa da üstte kalır
          <div
            role="status"
            className="overflow-hidden rounded-xl border border-sky-300 bg-sky-50 dark:border-sky-800 dark:bg-sky-950"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-sm">
              <CarFront className="size-4 shrink-0 text-sky-600 dark:text-sky-300" aria-hidden />
              <span className="font-medium text-sky-800 dark:text-sky-200">
                Talep için atama yapıyorsun:
              </span>
              <span className="min-w-0 flex-1 truncate">
                <span className="font-semibold">{fullName(pendingRequest.requester)}</span>
                <span className="text-muted-foreground">
                  {" · "}
                  <span className="tabular-nums">{vehicleRequestRange(pendingRequest)}</span>
                  {" · "}
                  {pendingRequest.destination}
                </span>
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={leaveRequestMode}
                  className="h-7 px-2 text-xs"
                >
                  Vazgeç
                </Button>
                <Button
                  type="button"
                  onClick={openQuickCreate}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <Plus className="size-3.5" aria-hidden />
                  Araç seç
                </Button>
              </div>
            </div>

            {isOtherDay && (
              <div className="flex flex-wrap items-center gap-2 border-t border-sky-200 px-3 py-1.5 text-xs text-warning dark:border-sky-800">
                <CircleAlert className="size-3.5 shrink-0" aria-hidden />
                Talep {formatDayLong(requestDay)} için, şu an başka bir gün açık.
                <button
                  type="button"
                  onClick={() => changeDate(requestDay)}
                  className="font-semibold underline-offset-2 hover:underline"
                >
                  Talebin gününe dön →
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {unsetCount > 0 && !isPast && (
        <div
          role="status"
          className="flex w-fit max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border border-warning-border bg-warning-muted px-2.5 py-1 text-xs text-warning"
        >
          <CircleAlert className="size-3.5 shrink-0" aria-hidden />
          <span>
            {unsetCount} aracın türü belirlenmemiş, atama yapılamıyor.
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
          {(hasRegions || onHoldCount > 0) && (
            <div
              role="group"
              aria-label="Bölgeye göre filtrele"
              className="-mb-3 flex flex-wrap items-center gap-1.5"
            >
              {hasRegions && (
                <>
                  <button
                    type="button"
                    aria-pressed={activeRegion === "all" && !showServiceOnly}
                    onClick={() => {
                      // "Tüm bölgeler" bütün filtreleri kaldırır ("Serviste" dahil)
                      setRegionFilter("all");
                      setServiceOnly(false);
                    }}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors",
                      activeRegion === "all" && !showServiceOnly
                        ? "border-foreground/30 bg-input font-medium text-foreground"
                        : "border-border bg-popover text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Tüm bölgeler
                    <span className="tabular-nums text-subtle">{totalShown}</span>
                  </button>

                  {regionOptions.map((region) => {
                    const tone = region === "NONE" ? null : LOCATION_TONES[region];
                    const selected = activeRegion === region;
                    return (
                      <button
                        key={region}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setRegionFilter(selected ? "all" : region)}
                        className={cn(
                          "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors",
                          selected
                            ? tone
                              ? tone.selected
                              : "border-amber-400 bg-amber-50 dark:bg-amber-950/40 font-medium text-amber-800 dark:text-amber-300"
                            : "border-border bg-popover text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <span
                          className={cn(
                            "size-2 shrink-0 rounded-full",
                            tone ? tone.dot : "border border-dashed border-amber-500",
                          )}
                          aria-hidden
                        />
                        {regionLabel(region)}
                        <span className="tabular-nums opacity-70">
                          {regionCounts[region]}
                        </span>
                      </button>
                    );
                  })}
                </>
              )}

              {/* Serviste olan araçlar: bölgeden ayrı, kırmızı filtre */}
              {onHoldCount > 0 && (
                <>
                  {hasRegions && (
                    <span className="mx-1 h-5 w-px bg-border" aria-hidden />
                  )}
                  <button
                    type="button"
                    aria-pressed={showServiceOnly}
                    onClick={() => setServiceOnly((v) => !v)}
                    title="Sadece serviste olan araçları göster"
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors",
                      showServiceOnly
                        ? "border-red-400 bg-red-100 font-medium text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
                        : "border-red-200 bg-popover text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/50",
                    )}
                  >
                    <Lock className="size-3.5" aria-hidden />
                    Serviste
                    <span className="tabular-nums opacity-70">{onHoldCount}</span>
                  </button>
                </>
              )}
            </div>
          )}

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
            ) : poolInRegion.length === 0 ? (
              <p className="rounded-xl border border-border bg-card px-5 py-6 text-sm text-muted-foreground">
                {regionLabel(activeRegion as Region)} bölgesinde boş araç yok.
              </p>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2 md:grid-cols-[repeat(auto-fill,minmax(160px,1fr))]">
                {poolInRegion.map((card) => (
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
                    onEdit={openDetail}
                    nextAssignment={nextByVehicle.get(card.vehicle.id)}
                    onReturnNow={requestReturnNow}
                    onEditReturn={setEditingReturn}
                    serviceHold={card.serviceHold}
                    onSendToService={
                      isPast ? undefined : () => setServiceVehicle(card.vehicle)
                    }
                    onEndService={requestEndService}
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

            {listedInRegion.length > 0 && (
              <div className="relative w-full max-w-[320px] md:max-w-[240px]">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <label htmlFor="listed-search" className="sr-only">
                  Atanmış araçlarda ara
                </label>
                <input
                  id="listed-search"
                  type="search"
                  value={listQuery}
                  onChange={(e) => setListQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && setListQuery("")}
                  placeholder="Plaka ya da kişi ara"
                  autoComplete="off"
                  className="h-8 w-full rounded-lg border border-input bg-popover pl-8 pr-8 text-[13px] placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
                />
                {listQuery && (
                  <button
                    type="button"
                    aria-label="Aramayı temizle"
                    onClick={() => setListQuery("")}
                    className="absolute right-1.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                )}
              </div>
            )}

            {searchQuery && listedMatches.length === 0 ? (
              <p className="rounded-xl border border-border bg-card px-5 py-6 text-sm text-muted-foreground">
                &ldquo;{listQuery.trim()}&rdquo; ile eşleşen atanmış araç yok.
              </p>
            ) : (
              <FixedVehicleList
                vehicles={listedMatches}
                assignmentsByVehicle={assignmentsByVehicle}
                date={date}
                now={now}
                readOnly={isPast}
                selectedVehicleId={selectedVehicleId}
                selectedAssignmentId={selectedAssignmentId}
                onAssign={openCreateFromList}
                onEdit={openEdit}
                onView={openDetail}
                onRequestEnd={requestEnd}
                onRequestCancel={requestCancel}
                onNoteSaved={() => {
                  showToast({ kind: "success", title: "Not kaydedildi." });
                  void refresh();
                }}
              />
            )}
          </section>

          {/* İkincil bilgiler: kapalı gelir, istenirse açılır */}
          {dayLog && (
            <div className="-mt-4 flex flex-col gap-2">
              <Collapsible
                title="İptal edilen atamalar"
                count={dayLog.totals.cancellations}
              >
                <CancellationsTable items={dayLog.cancellations} />
              </Collapsible>
              <Collapsible
                title="Gün içindeki işlemler"
                count={dayLog.totals.changes}
              >
                <ActivityList items={dayLog.activity} />
              </Collapsible>
            </div>
          )}
        </div>

        {target &&
          createPortal(
            <div className="fixed inset-0 z-[80] flex justify-end">
              {/* Arka plan: yanlışlıkla tıklayıp formu kaybetmemek için kapatmaz */}
              <div
                aria-hidden
                className="absolute inset-0 bg-black/40 animate-in fade-in"
              />
              <aside className="vehicle-compact-scale relative h-full w-full max-w-[420px] md:max-w-[340px] overflow-y-auto border-l border-border bg-background p-4 shadow-2xl animate-in slide-in-from-right">
                <AssignmentFormPanel
                  key={
                    target.mode === "edit"
                      ? `edit-${target.assignment.id}`
                      : `create-${target.vehicleId ?? "none"}-${target.startDate}-${target.startTime}-${target.endTime ?? ""}`
                  }
                  target={target}
                  selectedDate={date}
                  vehicles={activeVehicles}
                  people={people}
                  dayAssignments={assignments}
                  serviceHoldByVehicle={serviceHoldByVehicle}
                  now={now}
                  onCancel={() => setTarget(null)}
                  onDone={handleDone}
                  onOpenAssignment={openEdit}
                />
              </aside>
            </div>,
            document.body,
          )}
      </div>
      {serviceVehicle && (
        <ServiceHoldDialog
          key={serviceVehicle.id}
          vehicle={serviceVehicle}
          onClose={() => setServiceVehicle(null)}
          onSaved={async (message) => {
            setServiceVehicle(null);
            showToast({ kind: "success", title: message });
            await refresh();
          }}
        />
      )}
      {editingReturn && (
        <ReturnHoldDialog
          key={editingReturn.id}
          pendingReturn={editingReturn}
          onClose={() => setEditingReturn(null)}
          onSaved={async (message) => {
            setEditingReturn(null);
            showToast({ kind: "success", title: message });
            await refresh();
          }}
          onReturnNow={requestReturnNow}
        />
      )}
      {detailAssignment && (
        <AssignmentDetailDrawer
          assignment={detailAssignment}
          now={now}
          readOnly={isPast}
          onClose={() => setDetailId(null)}
          onEdit={openEdit}
          onRequestEnd={requestEnd}
          onRequestCancel={requestCancel}
        />
      )}
    </div>
  );
}
/** Günlük rapordaki gibi: ikincil bilgi, küçük dursun, dikkat çekmesin */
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