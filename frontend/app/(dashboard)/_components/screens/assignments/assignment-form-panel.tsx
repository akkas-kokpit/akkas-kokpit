"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, Wrench, X } from "lucide-react";
import { Check } from "lucide-react";
import { UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  END_REASON_LABELS,
  LOOKAHEAD_DAYS,
  cancelAssignment,
  createAssignment,
  dayRange,
  endAssignment,
  fetchAssignments,
  fetchAssignmentManagerNote,
  formatShort,
  fullName,
  returnToOwnerNow,
  splitIso,
  statusOf,
  toIso,
  serviceHoldEnd,
  todayInIstanbul,
  updateAssignment,
  type Assignment,
  type ServiceHold,
  type AssignmentKind,
  type EndMode,
} from "@/lib/assignments";
import { addDays } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import type { Person } from "@/lib/users";
import type { Vehicle } from "@/lib/vehicles";

import { fromLabel, timeWith, withDative } from "./day-availability";
import { looksUnavailable } from "./return-hold-dialog";

/** Talepten atama: kişi, iade zamanı ve talep bilgisi dolu gelir */
export type RequestPrefill = {
  id: number;
  userId: number;
  personName: string;
  destination: string;
  note: string | null;
  endDate: string;
  endTime: string;
};

export type FormTarget =
  | {
    mode: "create";
    /** Boşsa kullanıcı formda seçer (üstteki "Atama yap") */
    vehicleId?: number;
    /** Karttan ya da listeden açıldıysa araç kilitli gelir */
    lockVehicle?: boolean;
    startDate: string;
    startTime: string;
    endTime?: string;
    /** Araç talebinden açıldıysa */
    request?: RequestPrefill;
  }
  | { mode: "edit"; assignment: Assignment };

interface AssignmentFormPanelProps {
  target: FormTarget;
  selectedDate: string;
  vehicles: Vehicle[];
  people: Person[];
  /** Ekranda seçili günün atamaları */
  dayAssignments: Assignment[];
  /** Serviste olan araçlar (tamir, bakım): bu araçlara atama yapılamaz */
  serviceHoldByVehicle?: Map<number, ServiceHold>;
  now: Date;
  onCancel: () => void;
  onDone: (message: string) => void | Promise<void>;
  onOpenAssignment?: (assignment: Assignment) => void;
}

type PendingAction =
  | "cancel"
  | "end-now"
  | "for-day"
  | "permanent"
  | "return-now"
  | null;

/** "Geçici geri al" penceresinde açıklama kutusunun altındaki hazır seçenekler */
const RETURN_REASONS: { label: string; unavailable: boolean }[] = [
  { label: "Tamirde", unavailable: true },
  { label: "Periyodik bakımda", unavailable: true },
  { label: "Kaza sonrası serviste", unavailable: true },
  { label: "Muayenede", unavailable: true },
  { label: "İzinli", unavailable: false },
  { label: "Raporlu", unavailable: false },
];

/** "2026-12-22" → "22 Aralık Salı" */
function longDate(date: string) {
  return new Date(toIso(date, "12:00")).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    weekday: "long",
    timeZone: "Europe/Istanbul",
  });
}

/** Bir araçta sürücü dışında en fazla bu kadar ilave kişi olabilir */
const MAX_PASSENGERS = 4;

function addMinutes(date: string, time: string, minutes: number) {
  const shifted = new Date(Date.parse(toIso(date, time)) + minutes * 60_000);
  return splitIso(shifted);
}

function defaultEnd(date: string, time: string) {
  const [h] = time.split(":").map(Number);
  return h < 17 ? { date, time: "18:00" } : addMinutes(date, time, 120);
}

/** Sabit aracın bu aralıkta kimde olduğu (aralıkla kesişen ilk normal atama) */
function findOwner(
  assignments: Assignment[],
  vehicleId: number,
  startIso: string | null,
  endIso: string | null,
) {
  if (!startIso) return null;
  const start = Date.parse(startIso);
  const end = endIso ? Date.parse(endIso) : start + 1;

  return (
    assignments
      .filter(
        (a) =>
          a.vehicle.id === vehicleId &&
          a.kind === "REGULAR" &&
          Date.parse(a.startedAt) < end &&
          (!a.endedAt || Date.parse(a.endedAt) > start),
      )
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0] ?? null
  );
}

/** Kişinin bu aralıkta başka bir araçta atamasının olup olmadığı */
function findPersonConflict(
  assignments: Assignment[],
  userId: string,
  vehicleId: number,
  startIso: string | null,
  endIso: string | null,
  ignoreId?: number,
) {
  if (!userId || !startIso) return null;
  const start = Date.parse(startIso);
  const end = endIso ? Date.parse(endIso) : Infinity;

  return (
    assignments.find(
      (a) =>
        a.id !== ignoreId &&
        a.vehicle.id !== vehicleId &&
        String(a.user.id) === userId &&
        Date.parse(a.startedAt) < end &&
        (!a.endedAt || Date.parse(a.endedAt) > start),
    ) ?? null
  );
}

export function AssignmentFormPanel({
  target,
  selectedDate,
  vehicles,
  people,
  dayAssignments,
  serviceHoldByVehicle,
  now,
  onCancel,
  onDone,
  onOpenAssignment,
}: AssignmentFormPanelProps) {
  const existing = target.mode === "edit" ? target.assignment : null;
  /** Araç talebinden açıldıysa talep bilgisi */
  const request = target.mode === "create" ? (target.request ?? null) : null;
  const status = existing ? statusOf(existing, now) : "UPCOMING";
  const isEnded = status === "ENDED";
  const isActive = status === "ACTIVE";
  const isTemporary = existing?.kind === "TEMPORARY";
  const isPastAssignment =
    !!existing &&
    splitIso(existing.startedAt).date < todayInIstanbul();

  /** Sabit aracın asıl sahibi: not ve ilave kişi ekranda seçili güne ait */
  const isFixedOwnerEdit =
    !!existing && existing.vehicle.usageType === "FIXED" && !isTemporary;
  /**
   * Geçmişte başlamış ama süren sabit atama (3 Kasım'dan beri süren gibi):
   * sadece seçili günün notu ve ilave kişileri değiştirilebilir, geri alma
   * butonları da çalışır. Kişi, teslim ve ekipler kilitli kalır.
   */
  const isDayOnly = isPastAssignment && isFixedOwnerEdit && !isEnded;

  const isReadOnly = isEnded || (isPastAssignment && !isDayOnly);

  const initialStart = existing
    ? splitIso(existing.startedAt)
    : {
      date: target.mode === "create" ? target.startDate : "",
      time: target.mode === "create" ? target.startTime : "",
    };

  const initialVehicleId = existing
    ? existing.vehicle.id
    : target.mode === "create"
      ? (target.vehicleId ?? 0)
      : 0;

  const isVehicleLocked =
    !!existing || (target.mode === "create" && !!target.lockVehicle);

  const initialEnd = existing?.endedAt
    ? splitIso(existing.endedAt)
    : request
      ? { date: request.endDate, time: request.endTime }
      : target.mode === "create" && target.endTime
        ? { date: initialStart.date, time: target.endTime }
        : defaultEnd(initialStart.date, initialStart.time);

  const [vehicleId, setVehicleId] = useState(initialVehicleId);
  const [userId, setUserId] = useState(
    existing ? String(existing.user.id) : request ? String(request.userId) : "",
  );
  const [startDate, setStartDate] = useState(initialStart.date);
  const [startTime, setStartTime] = useState(initialStart.time);
  const [endDate, setEndDate] = useState(initialEnd.date);
  const [endTime, setEndTime] = useState(initialEnd.time);
  const [note, setNote] = useState(
    existing?.note ??
    (request ? [request.destination, request.note].filter(Boolean).join(" · ") : ""),
  );
  const [originalNote, setOriginalNote] = useState(existing?.note ?? "");
  const [isNoteLoading, setIsNoteLoading] = useState(!!existing);
  const [noteLoadError, setNoteLoadError] = useState(false);

  const noteChanged = note.trim() !== originalNote.trim();
  const isPastNote = selectedDate < todayInIstanbul();
  /** Sahibi olan sabit araçta: geçici mi kalıcı mı (bilerek seçilmeli) */
  const [handoverKind, setHandoverKind] = useState<AssignmentKind | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [cancelReason, setCancelReason] = useState("");
  /** "Geçici geri al": dönüş günü (o gün 08:00'de sahibine döner) ve neden */
  const tomorrow = addDays(todayInIstanbul(), 1);
  const [returnDate, setReturnDate] = useState(tomorrow);
  const [returnReason, setReturnReason] = useState("");
  /** Araç dönüşe kadar kimseye verilemez (tamir, bakım, muayene) */
  const [returnUnavailable, setReturnUnavailable] = useState(false);
  const returnDateValid =
    !!returnDate &&
    returnDate >= tomorrow &&
    returnDate <= addDays(todayInIstanbul(), 60);

  /** Ne için gidildiği (ekipler). Birden fazla seçilebilir, boş olabilir */
  const initialTeamIds = (existing?.teams ?? []).map((t) => t.id);
  const [teamIds, setTeamIds] = useState<number[]>(initialTeamIds);
  /** Kullanıcı ekip seçtiyse kişi değişince otomatik seçim yapılmaz */
  const [teamTouched, setTeamTouched] = useState(!!existing);
  const teamChanged =
    [...teamIds].sort((a, b) => a - b).join(",") !==
    [...initialTeamIds].sort((a, b) => a - b).join(",");

  /**
   * İlave kişiler: araçla birlikte gidenler. Birden fazla seçilebilir, boş olabilir.
   * Sabit atamada sadece seçili güne ait ilave kişiler düzenlenir.
   */
  const initialPassengerIds = isFixedOwnerEdit
    ? (existing?.dayPassengerIds ?? [])
    : (existing?.passengers ?? []).map((p) => p.id);
  /** Sabit atamada atamanın tamamına ait (eskiden eklenmiş) ilave kişiler: sadece gösterilir */
  const everyDayPassengers = isFixedOwnerEdit
    ? (existing?.passengers ?? []).filter(
      (p) => !(existing?.dayPassengerIds ?? []).includes(p.id),
    )
    : [];
  const [passengerIds, setPassengerIds] = useState<number[]>(initialPassengerIds);

  // Form açılınca seçili günün gerçek yönetici notunu getir.
  useEffect(() => {
    if (!existing) return;

    let cancelled = false;
    fetchAssignmentManagerNote(existing.id, selectedDate)
      .then((result) => {
        if (cancelled) return;
        const currentNote = result.note ?? "";
        setNote(currentNote);
        setOriginalNote(currentNote);
        setNoteLoadError(false);
        setIsNoteLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setNoteLoadError(true);
        setIsNoteLoading(false);
        setError("Yönetici notu yüklenemedi. Formu kapatıp tekrar açın.");
      });

    return () => {
      cancelled = true;
    };
  }, [existing?.id, selectedDate]);

  // Kullanıcı bir şeyi değiştirince eski kayıt hatası kalkar (not yükleme hatası hariç)
  const passengerKey = passengerIds.join(",");
  useEffect(() => {
    if (noteLoadError) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setError(null);
  }, [vehicleId, userId, startDate, startTime, endDate, endTime, passengerKey, handoverKind, noteLoadError]);

  /** Formda seçilen teslim gününün atamaları (ekrandaki günden farklı olabilir) */
  const [formDayAssignments, setFormDayAssignments] =
    useState<Assignment[]>(dayAssignments);
  useEffect(() => {
    if (!startDate) return;
    let cancelled = false;
    const lastDay = endDate && endDate > startDate ? endDate : startDate;
    const { from } = dayRange(startDate);
    // Sonraki atama iade için üst sınır olduğundan ileriye de bakılır
    const to = toIso(addDays(lastDay, LOOKAHEAD_DAYS), "00:00");

    fetchAssignments(from, to)
      .then((list) => {
        if (!cancelled) setFormDayAssignments(list);
      })
      .catch(() => {
        // yüklenemezse ekrandaki günün atamalarıyla devam edilir
      });

    return () => {
      cancelled = true;
    };
  }, [startDate, endDate]);

  const vehicle = vehicles.find((v) => v.id === vehicleId);
  const isFixed = vehicle?.usageType === "FIXED";

  const activePeople = useMemo(
    () => people.filter((p) => p.isActive || p.id === existing?.user.id),
    [people, existing],
  );

  /** Ekip seçenekleri: seçili kişinin ekipleri önce, diğerleri ada göre */
  const teamOptions = useMemo(() => {
    const all = new Map<number, string>();
    for (const p of people) {
      for (const t of p.teams ?? []) all.set(t.id, t.name);
    }
    for (const t of existing?.teams ?? []) all.set(t.id, t.name);

    const own = new Set(
      (people.find((p) => String(p.id) === userId)?.teams ?? []).map((t) => t.id),
    );
    return [...all]
      .map(([id, name]) => ({ id, name, own: own.has(id) }))
      .sort(
        (a, b) =>
          Number(b.own) - Number(a.own) || a.name.localeCompare(b.name, "tr-TR"),
      );
  }, [people, userId, existing]);

  // Yeni atamada kişinin tek ekibi varsa o ekip otomatik seçilir
  useEffect(() => {
    if (teamTouched) return;
    const own = people.find((p) => String(p.id) === userId)?.teams ?? [];
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTeamIds(own.length === 1 ? [own[0].id] : []);
  }, [userId, people, teamTouched]);

  const startIso = startDate && startTime ? toIso(startDate, startTime) : null;

  /** Teslimden sonra bu araçta başlayan ilk atama. İade bu saati geçemez. */
  const nextAssignment = useMemo(() => {
    if (!startIso || !vehicleId) return null;
    const start = Date.parse(startIso);
    return (
      formDayAssignments
        .filter((a) => {
          const isOwnerReturn =
            isTemporary &&
            !!existing?.owner &&
            !!existing.endedAt &&
            a.vehicle.id === vehicleId &&
            a.user.id === existing.owner.id &&
            a.startedAt === existing.endedAt;

          return (
            a.vehicle.id === vehicleId &&
            a.id !== existing?.id &&
            !isOwnerReturn &&
            Date.parse(a.startedAt) > start
          );
        })
        .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))[0] ??
      null
    );
  }, [formDayAssignments, vehicleId, startIso, existing, isTemporary]);

  const limitIso = nextAssignment?.startedAt ?? null;

  /**
   * Araç geçici geri alınmış ve dönüşe kadar kullanılamaz (tamir, bakım):
   * dönüşten önce başlayan yeni atama yapılamaz.
   */
  const vehicleOnHold =
    !existing &&
      !!nextAssignment?.vehicleUnavailable &&
      !!nextAssignment.resumedFromId &&
      !!startIso &&
      Date.parse(startIso) < Date.parse(nextAssignment.startedAt)
      ? nextAssignment
      : null;

  /** Seçilen araç serviste ve teslim zamanı servis dönüşünden önce: atanamaz */
  const vehicleServiceHold = (() => {
    if (existing || !vehicleId || !startIso) return null;
    const hold = serviceHoldByVehicle?.get(vehicleId);
    if (!hold) return null;
    const end = serviceHoldEnd(hold);
    return !end || Date.parse(startIso) < Date.parse(end) ? hold : null;
  })();

  function exceedsLimit(date: string, time: string) {
    return (
      !!limitIso &&
      !!date &&
      !!time &&
      Date.parse(toIso(date, time)) > Date.parse(limitIso)
    );
  }

  // Yeni atamada sabit aracın o saatteki sahibi

  // Yeni atamada sabit aracın o saatteki sahibi
  const windowEndIso = endDate && endTime ? toIso(endDate, endTime) : null;

  // Yeni atamada sabit aracın bu aralıktaki sahibi
  const owner =
    !existing && isFixed
      ? findOwner(formDayAssignments, vehicleId, startIso, windowEndIso)
      : null;
  const ownerIsSelected = owner !== null && String(owner.user.id) === userId;

  /** Bu atamanın türü ve iade saati gerekip gerekmediği */
  /**
   * Boştaki sabit araç ama ileride sahibine dönüş (ya da başka planlı atama) var:
   * örneğin geçici geri alınmış araç aradaki günlerde başkasına veriliyor.
   * Süreli verilir; backend bunu sahipsiz süreli atama olarak kaydeder.
   */
  const isFixedUntilNext =
    !existing && isFixed && !owner && nextAssignment !== null;

  /**
   * Seçilen kişinin kendi sabit aracı geçici geri alınmış (tamir vb.) ve ileride
   * kendisine dönecek: bu atama "yedek araç" olur, en geç o dönüşe kadar verilir.
   * Yoksa süresiz atama kişinin dönüş kaydıyla çakışır ("bu kişi şu araçta").
   */
  const personReturn = useMemo(() => {
    if (existing || !userId || !startIso) return null;
    const start = Date.parse(startIso);
    return (
      formDayAssignments
        .filter(
          (a) =>
            String(a.user.id) === userId &&
            !!a.resumedFromId &&
            a.kind === "REGULAR" &&
            a.vehicle.id !== vehicleId &&
            Date.parse(a.startedAt) > start,
        )
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0] ?? null
    );
  }, [existing, userId, startIso, formDayAssignments, vehicleId]);

  /** Boştaki sabit araç yedek olarak veriliyor: süreli atama olur */
  const isSpareVehicle = !existing && isFixed && !owner && !!personReturn;

  // Yedek araçta iade, kişinin kendi aracının dönüşüne kendiliğinden ayarlanır
  const personReturnId = personReturn?.id;
  useEffect(() => {
    if (!personReturn) return;
    const back = splitIso(personReturn.startedAt);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEndDate(back.date);
    setEndTime(back.time);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personReturnId]);

  const kind: AssignmentKind = existing
    ? existing.kind
    : isFixed &&
      (request ||
        (owner && handoverKind === "TEMPORARY") ||
        isFixedUntilNext ||
        isSpareVehicle)
      ? "TEMPORARY"
      : "REGULAR";
  const needsEnd =
    !isFixed ||
    kind === "TEMPORARY" ||
    // Sonrasında planlı atama varsa süresiz verilemez, iade zorunlu
    (!existing && nextAssignment !== null);
  const endIso =
    needsEnd && endDate && endTime ? toIso(endDate, endTime) : null;
  const endsAfterNext = needsEnd && exceedsLimit(endDate, endTime);

  /**
   * Yeni atamada araç teslim saatinde başkasında mı? (Teslimden sonra başlayanlar
   * nextAssignment ile ayrıca kontrol ediliyor.) Sahibi olan sabit araçta
   * geçici / kalıcı seçimi devreye girdiği için bakılmaz.
   */
  const vehicleBusy =
    !existing && !owner && vehicleId > 0 && startIso
      ? (formDayAssignments.find(
        (a) =>
          a.vehicle.id === vehicleId &&
          Date.parse(a.startedAt) <= Date.parse(startIso) &&
          (!a.endedAt || Date.parse(a.endedAt) > Date.parse(startIso)),
      ) ?? null)
      : null;

  // Kişi bu aralıkta başka bir araçta mı (kaydetmeden önce göstermek için).
  // Geçmişte başlamış sabit atamada kişi değişmediği için bakılmaz.
  const personConflict = isDayOnly
    ? null
    : findPersonConflict(
      formDayAssignments,
      userId,
      vehicleId,
      startIso,
      endIso,
      existing?.id,
    );

  /** Aracı alan kişi ilave kişi listesinde olamaz: seçilirse listeden düşer */
  const selectedPassengerIds = passengerIds.filter((id) => String(id) !== userId);
  const passengerChanged =
    [...selectedPassengerIds].sort((a, b) => a - b).join(",") !==
    [...initialPassengerIds].sort((a, b) => a - b).join(",");

  /**
   * Sabit araçta ilave kişi sadece bir güne ait: düzenlemede ekranda seçili gün,
   * yeni atamada teslim günü. Değişken araçta atamanın tüm aralığı.
   */
  const passengerDay = isFixedOwnerEdit
    ? selectedDate
    : !existing && isFixed && kind === "REGULAR" && startDate
      ? startDate
      : null;

  /** Kişi bu aralıkta başka bir araçta mı (ana kişi ya da ilave kişi olarak) */
  function findPassengerBusy(personId: number) {
    const range = passengerDay
      ? dayRange(passengerDay)
      : startIso
        ? { from: startIso, to: endIso }
        : null;
    if (!range) return null;
    const start = Date.parse(range.from);
    const end = range.to ? Date.parse(range.to) : Infinity;
    // Düzenlemede seçili günün listesi, ekrandaki günle aynı
    const source = isFixedOwnerEdit ? dayAssignments : formDayAssignments;
    return (
      source.find(
        (a) =>
          a.id !== existing?.id &&
          a.vehicle.id !== vehicleId &&
          (a.user.id === personId ||
            (a.passengers ?? []).some((p) => p.id === personId)) &&
          Date.parse(a.startedAt) < end &&
          (!a.endedAt || Date.parse(a.endedAt) > start),
      ) ?? null
    );
  }

  /** Seçilen ilave kişilerden o saatte başka araçta olan ilk kişi */
  const passengerConflict =
    selectedPassengerIds
      .map((id) => ({ id, busy: findPassengerBusy(id) }))
      .find((x) => x.busy !== null) ?? null;

  /** Araçtaki ilave kişi sayısı sınıra ulaştı mı (sabit atamada her gün olanlar da sayılır) */
  const passengerLimitReached =
    selectedPassengerIds.length + everyDayPassengers.length >= MAX_PASSENGERS;

  /** İlave kişi listesi: aktif kişiler, aracı alan ve zaten seçilenler hariç */
  const passengerOptions = activePeople.filter(
    (p) => String(p.id) !== userId && !selectedPassengerIds.includes(p.id),
  );

  /** Kişi listesinde, o aralıkta meşgul olanların yanına plaka yazmak için */
  const busyPlateByUser = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of activePeople) {
      const c = findPersonConflict(
        formDayAssignments,
        String(p.id),
        vehicleId,
        startIso,
        endIso,
        existing?.id,
      );
      if (c) map.set(p.id, c.vehicle.plate);
    }
    return map;
  }, [activePeople, formDayAssignments, vehicleId, startIso, endIso, existing]);

  const limit = limitIso ? splitIso(limitIso) : null;
  const limitLabel =
    limit && limitIso
      ? `${limit.date === startDate ? "" : `${formatShort(limitIso).split(" ")[0]} `}${timeWith(limit.time, "to")} kadar`
      : null;

  const personBack = personReturn ? splitIso(personReturn.startedAt) : null;
  const presets = [
    // Yedek araç: kişinin kendi aracı dönene kadar
    ...(personBack ? [{ label: "Kendi aracı dönene kadar", ...personBack }] : []),
    ...(limit && limitLabel ? [{ label: limitLabel, ...limit }] : []),
    { label: "Gün sonu 18:00", date: startDate, time: "18:00" },
    {
      label: "+2 saat",
      ...(startDate && startTime
        ? addMinutes(startDate, startTime, 120)
        : { date: "", time: "" }),
    },
    {
      label: "Yarın 18:00",
      date: startDate ? addDays(startDate, 1) : "",
      time: "18:00",
    },
  ];

  /** Sabit atamada seçili günün ilave kişilerini değiştirmek mümkün mü */
  const passengersLocked = isReadOnly || (isFixedOwnerEdit && isPastNote);

  const canSubmit =
    !isReadOnly &&
    // Geçmişte başlamış sabit atamada not ya da ilave kişi değişmiş olmalı
    !(isDayOnly && !noteChanged && !passengerChanged) &&
    !isSubmitting &&
    !isNoteLoading &&
    !noteLoadError &&
    !(existing && isPastNote) &&
    vehicleId > 0 &&
    userId !== "" &&
    !!startIso &&
    (!needsEnd || !!endIso) &&
    !endsAfterNext &&
    !vehicleBusy &&
    !vehicleOnHold &&
    !vehicleServiceHold &&
    !ownerIsSelected &&
    !personConflict &&
    !passengerConflict &&
    // Sahibi olan sabit araçta geçici / kalıcı seçimi zorunlu (talepte hep geçici)
    (!owner || !!request || handoverKind !== null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isReadOnly || !canSubmit || !startIso) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const person = activePeople.find((p) => String(p.id) === userId);

      if (existing) {
        await updateAssignment(existing.id, {
          // Geçmişte başlamış sabit atamada sadece güne ait alanlar gönderilir
          ...(isDayOnly
            ? {}
            : {
              // Başlamış ya da geçici atamada kişi ve teslim değişmez
              userId: Number(userId),
              startedAt: startIso,
              // Sabit aracın sahibinde iade zamanı yok
              ...(needsEnd ? { endedAt: endIso } : {}),
              // Ekipler değiştiyse gönderilir (boş liste = ekipleri kaldır)
              ...(teamChanged ? { teamIds } : {}),
            }),
          // İlave kişiler değiştiyse gönderilir (boş liste = hepsini kaldır).
          // Sabit atamada sadece seçili güne ait.
          ...(passengerChanged
            ? isFixedOwnerEdit
              ? {
                dayPassengers: {
                  date: selectedDate,
                  userIds: selectedPassengerIds,
                },
              }
              : { passengerIds: selectedPassengerIds }
            : {}),
          // Not değişmediyse genel atama notunu da değiştirme.
          ...(noteChanged
            ? { note: note.trim() || null, noteDate: selectedDate }
            : {}),
        });
        await onDone("Atama güncellendi.");
        return;
      }

      const result = await createAssignment({
        vehicleId,
        userId: Number(userId),
        kind,
        startedAt: startIso,
        endedAt: endIso,
        note: note.trim() || null,
        teamIds,
        passengerIds: selectedPassengerIds,
        ...(request ? { vehicleRequestId: request.id } : {}),
      });

      const name = person ? fullName(person) : "";

      if (kind === "TEMPORARY" && owner && endIso) {
        await onDone(
          `${vehicle?.plate} ${name} adına geçici olarak verildi. ${formatShort(endIso)} itibarıyla ${fullName(owner.user)} adına geri dönecek.`,
        );
        return;
      }

      const released = result.released.length
        ? ` Önceki atama bitti: ${result.released
          .map((r) => `${r.vehicle.plate} – ${fullName(r.user)}`)
          .join(", ")}.`
        : "";

      await onDone(`${vehicle?.plate} ${name} adına atandı.${released}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Atama kaydedilemedi.");
      setIsSubmitting(false);
    }
  }

  async function runAction(action: Exclude<PendingAction, null>) {
    if (!existing) return;

    setError(null);
    setIsSubmitting(true);

    try {
      if (action === "return-now") {
        await returnToOwnerNow(existing.id);
        await onDone(
          `${existing.vehicle.plate} şimdi ${fullName(existing.user)} adına döndü.`,
        );
        return;
      }

      if (action === "cancel") {
        await cancelAssignment(existing.id, cancelReason.trim() || null);
        await onDone(
          "Atama iptal edildi. Kayıt raporda görünmeye devam edecek.",
        );
        return;
      }

      const mode: EndMode = action === "end-now" ? "now" : action;
      if (mode === "for-day" && !returnDateValid) {
        setError("Dönüş günü yarın ya da daha sonrası olmalı.");
        setIsSubmitting(false);
        return;
      }
      await endAssignment(
        existing.id,
        mode,
        mode === "for-day"
          ? {
            returnDate,
            reason: returnReason.trim() || null,
            vehicleUnavailable: returnUnavailable,
          }
          : {},
      );

      const plate = existing.vehicle.plate;
      const messages: Record<EndMode, string> = {
        now:
          isTemporary && existing.owner
            ? `Geçici atama bitirildi, ${plate} ${fullName(existing.owner)} adına geri döndü.`
            : `Atama şimdi bitirildi, ${plate} boşa çıktı.`,
        "for-day": `${plate} geçici geri alındı. ${longDate(returnDate)} 08:00'de ${fullName(existing.user)} adına geri dönecek.`,
        permanent: `${plate} ${fullName(existing.user)} adından tamamen geri alındı.`,
      };
      await onDone(messages[mode]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "İşlem tamamlanamadı.");
      setIsSubmitting(false);
    }
  }

  const inputClass = "h-9 rounded-lg border border-input bg-background px-2.5 text-sm [color-scheme:dark] disabled:opacity-50"; "h-11 rounded-lg border border-input bg-background px-2.5 text-sm [color-scheme:dark] disabled:opacity-50";

  const isFixedOwnerRecord = !!existing && isFixed && !isTemporary;
  /** Geçici geri alınan sabit aracın, henüz başlamamış sahibine dönüş kaydı */
  const isOwnerReturnRecord =
    !!existing && isFixedOwnerRecord && !!existing.resumedFromId;

  /** Alttaki işlem butonları: başlamamışsa iptal, devam ediyorsa bitirme seçenekleri */
  const actions: {
    key: Exclude<PendingAction, null>;
    label: string;
    title: string;
    confirm: string;
  }[] =
    !existing || isReadOnly
      ? []
      : !isActive
        ? [
          ...(isOwnerReturnRecord
            ? [
              {
                key: "return-now" as const,
                label: "Şimdi sahibine döndür",
                title: `${existing.vehicle.plate} şimdi ${withDative(fullName(existing.user))} dönsün mü?`,
                confirm: `Dönüş tarihi beklenmeden araç hemen ${fullName(existing.user)} adına atanacak.`,
              },
            ]
            : []),
          {
            key: "cancel",
            label: "Atamayı iptal et",
            title: "Atama iptal edilsin mi?",
            confirm: isTemporary
              ? "Geçici atama iptal edilecek, araç sahibinde kalacak."
              : "Atama iptal edilecek. Kayıt silinmez, raporda iptal olarak görünür.",
          },
        ]
        : isFixedOwnerRecord
          ? [
            {
              key: "for-day",
              label: "Geçici geri al",
              title: `${existing.vehicle.plate} geçici geri alınsın mı?`,
              confirm: returnDateValid
                ? `Araç şimdi boşa çıkacak, ${longDate(returnDate)} 08:00'de ${fullName(existing.user)} adına kendiliğinden dönecek.`
                : "Dönüş gününü seç. Araç o gün 08:00'de sahibine döner.",
            },
            {
              key: "permanent",
              label: "Tamamen geri al",
              title: `${existing.vehicle.plate} tamamen geri alınsın mı?`,
              confirm: `Araç ${fullName(existing.user)} adından tamamen alınacak ve boşa çıkacak.`,
            },
          ]
          : isTemporary
            ? [
              {
                key: "end-now",
                label: "Şimdi bitir",
                title: "Geçici atama şimdi bitsin mi?",
                confirm: existing.owner
                  ? `Geçici atama şimdi bitecek, araç ${fullName(existing.owner)} adına dönecek.`
                  : "Geçici atama şimdi bitecek.",
              },
            ]
            : [];

  const pending = actions.find((a) => a.key === pendingAction);

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="relative flex flex-col gap-4 rounded-xl border border-ring/60 bg-card p-5.5"
    >
      <button
        type="button"
        onClick={onCancel}
        disabled={isSubmitting}
        aria-label="Kapat"
        className="absolute top-4 right-4 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
      >
        <X className="size-4" aria-hidden />
      </button>

      <div className="flex flex-col gap-1 pr-8">
        <h2 className="text-lg font-semibold">
          {existing
            ? isEnded
              ? "Bitmiş atama"
              : isTemporary
                ? "Geçici atamayı düzenle"
                : "Atamayı düzenle"
            : request
              ? "Talebe araç ata"
              : "Yeni atama"}
        </h2>
        {existing && (
          <p className="text-xs text-subtle">
            {fullName(existing.assignedBy)} tarafından,{" "}
            {formatShort(existing.createdAt)}
          </p>
        )}
      </div>

      {request && (
        <div className="flex flex-col gap-0.5 rounded-lg border border-teal-500/40 bg-teal-500/[0.06] px-3 py-2.5 text-[13px] leading-normal">
          <span className="font-medium">{request.personName} araç istiyor</span>
          <span className="text-muted-foreground">
            {request.destination}
            {request.note && ` · “${request.note}”`}
          </span>
          <span className="text-xs text-subtle">
            Kişi ve saatler talepten geldi. Aracı seç, saatleri gerekirse değiştir.
          </span>
        </div>
      )}

      {isDayOnly && existing && (
        <p className="rounded-lg border border-border bg-background px-3 py-2.5 text-[13px] leading-normal text-muted-foreground">
          Bu atama {formatShort(existing.startedAt).split(" ")[0]} tarihinden
          beri sürüyor. Seçili günün notunu ve ilave kişilerini
          değiştirebilirsin.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="assign-vehicle">Araç</Label>
        <select
          id="assign-vehicle"
          value={vehicleId}
          disabled={isVehicleLocked}
          onChange={(e) => {
            setVehicleId(Number(e.target.value));
            setHandoverKind(null);
          }}
          className={cn(inputClass, "text-[15px]")}
        >
          <option value={0} disabled>
            Araç seç
          </option>
          {vehicles.map((v) => (
            <option key={v.id} value={v.id}>
              {v.plate}, {v.brandModel}
              {serviceHoldByVehicle?.has(v.id) ? " · serviste" : ""}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="assign-user">Kişi</Label>
        <select
          id="assign-user"
          value={userId}
          disabled={isReadOnly || isActive || !!request}
          onChange={(e) => setUserId(e.target.value)}
          className={cn(inputClass, "text-[15px]")}
        >
          <option value="" disabled>
            Kişi seç
          </option>
          {activePeople.map((p) => {
            const busyPlate = busyPlateByUser.get(p.id);
            return (
              <option key={p.id} value={p.id}>
                {fullName(p)}
                {busyPlate ? ` · ${busyPlate}'te` : ""}
              </option>
            );
          })}
        </select>

        {personConflict && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-muted px-3 py-2.5 text-[13px] leading-normal text-warning"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Bu kişi {formatShort(personConflict.startedAt)}
              {personConflict.endedAt
                ? ` – ${formatShort(personConflict.endedAt)}`
                : " itibarıyla süresiz"}{" "}
              {personConflict.vehicle.plate} aracında. Saati değiştir ya da
              başka birini seç.
            </span>
          </div>
        )}
      </div>

      {/* İlave kişiler: araçla birlikte gidenler */}
      <div className="flex flex-col gap-2">
        <Label htmlFor="assign-passenger">
          İlave kişi{" "}
          <span className="font-normal text-subtle">
            {passengerDay
              ? `(sadece bu gün, en fazla ${MAX_PASSENGERS})`
              : `(isteğe bağlı, en fazla ${MAX_PASSENGERS})`}
          </span>
        </Label>

        {everyDayPassengers.length > 0 && (
          <p className="text-xs text-subtle">
            Her gün: {everyDayPassengers.map(fullName).join(", ")}
          </p>
        )}

        {selectedPassengerIds.length > 0 && (
          <ul aria-label="Seçilen ilave kişiler" className="flex flex-wrap gap-1">
            {selectedPassengerIds.map((id) => {
              const person = people.find((p) => p.id === id);
              const fromExisting = existing?.passengers?.find((p) => p.id === id);
              const name = person
                ? fullName(person)
                : fromExisting
                  ? fullName(fromExisting)
                  : `#${id}`;
              const busy = passengerConflict?.id === id;
              return (
                <li
                  key={id}
                  className={cn(
                    "inline-flex h-6 items-center gap-0.5 rounded-full border pl-2.5 pr-0.5 text-xs font-medium",
                    busy
                      ? "border-warning-border bg-warning-muted text-warning"
                      : "border-sidebar bg-sidebar text-white",
                  )}
                >
                  {name}
                  <button
                    type="button"
                    disabled={passengersLocked}
                    onClick={() =>
                      setPassengerIds((list) => list.filter((x) => x !== id))
                    }
                    aria-label={`${name} ilave kişilerden çıkar`}
                    className="flex size-4.5 items-center justify-center rounded-full hover:bg-white/20 disabled:opacity-50"
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="relative">
          <UserPlus
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle"
            aria-hidden
          />
          <select
            id="assign-passenger"
            value=""
            disabled={
              passengersLocked ||
              passengerLimitReached ||
              passengerOptions.length === 0
            }
            onChange={(e) => {
              const id = Number(e.target.value);
              if (id) setPassengerIds((list) => [...list, id]);
            }}
            className={cn(inputClass, "w-full pl-9 text-[15px]")}
          >
            <option value="" disabled>
              {passengerLimitReached
                ? `En fazla ${MAX_PASSENGERS} ilave kişi eklenebilir`
                : "İlave kişi ekle"}
            </option>
            {passengerOptions.map((p) => {
              const busy = findPassengerBusy(p.id);
              return (
                <option key={p.id} value={p.id}>
                  {fullName(p)}
                  {busy ? ` · ${busy.vehicle.plate}'te` : ""}
                </option>
              );
            })}
          </select>
        </div>

        {passengerConflict?.busy && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-muted px-3 py-2.5 text-[13px] leading-normal text-warning"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {(() => {
                const p = people.find((x) => x.id === passengerConflict.id);
                return p ? fullName(p) : "Seçilen kişi";
              })()}{" "}
              {formatShort(passengerConflict.busy.startedAt)}
              {passengerConflict.busy.endedAt
                ? ` – ${formatShort(passengerConflict.busy.endedAt)}`
                : " itibarıyla süresiz"}{" "}
              {passengerConflict.busy.vehicle.plate} aracında. Saati değiştir ya
              da bu kişiyi çıkar.
            </span>
          </div>
        )}
      </div>
      <fieldset
        className="flex flex-col gap-2"
        disabled={isReadOnly || isActive || isTemporary}
      >
        <legend className="mb-2 text-sm font-medium">Teslim</legend>
        <div className="flex gap-2">
          <input
            type="date"
            aria-label="Teslim tarihi"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setHandoverKind(null);
            }}
            className={cn(inputClass, "min-w-0 flex-1")}
          />
          <input
            type="time"
            aria-label="Teslim saati"
            value={startTime}
            step={300}
            onChange={(e) => setStartTime(e.target.value)}
            className={cn(inputClass, "w-[104px]")}
          />
        </div>
        {isReadOnly && existing && (
          <p className="text-xs text-subtle">
            Bu atama geçmiş veya tamamlanmış olduğu için düzenlenemez.
          </p>
        )}
      </fieldset>

      {vehicleBusy && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-muted px-3 py-2.5 text-[13px] leading-normal text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex flex-col gap-1">
            <span>
              Araç bu saatte {fullName(vehicleBusy.user)} adına atanmış (
              {formatShort(vehicleBusy.startedAt)}
              {vehicleBusy.endedAt
                ? ` – ${formatShort(vehicleBusy.endedAt)}`
                : ", süresiz"}
              ).
            </span>
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              {vehicleBusy.endedAt && (
                <button
                  type="button"
                  onClick={() => {
                    const end = splitIso(vehicleBusy.endedAt!);
                    setStartDate(end.date);
                    setStartTime(end.time);
                  }}
                  className="font-semibold underline-offset-2 hover:underline"
                >
                  Teslimi {timeWith(splitIso(vehicleBusy.endedAt).time, "to")} al
                </button>
              )}
              {onOpenAssignment && (
                <button
                  type="button"
                  onClick={() => onOpenAssignment(vehicleBusy)}
                  className="font-semibold underline-offset-2 hover:underline"
                >
                  Atamayı aç →
                </button>
              )}
            </span>
          </span>
        </div>
      )}

      {vehicleOnHold && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2.5 text-[13px] leading-normal text-orange-800 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-300"
        >
          <Wrench className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Araç {formatShort(vehicleOnHold.startedAt).split(" ")[0]}{" "}
            {timeWith(splitIso(vehicleOnHold.startedAt).time, "to")} kadar
            kullanılamaz
            {vehicleOnHold.note ? ` (${vehicleOnHold.note})` : ""}. Sonra{" "}
            {withDative(fullName(vehicleOnHold.user))} döner.
          </span>
        </div>
      )}

      {vehicleServiceHold && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-[13px] leading-normal text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
        >
          <Wrench className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Araç serviste
            {vehicleServiceHold.reason ? ` (${vehicleServiceHold.reason})` : ""}
            {serviceHoldEnd(vehicleServiceHold)
              ? `, dönüş ${formatShort(serviceHoldEnd(vehicleServiceHold)!)}`
              : ", dönüş tarihi belli değil"}
            . Servisten dönmeden atanamaz.
          </span>
        </div>
      )}

      {personReturn && (
        <div className="flex items-start gap-2 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2.5 text-[13px] leading-normal text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {fullName(personReturn.user)} adına olan {personReturn.vehicle.plate}{" "}
            geri alınmış
            {personReturn.note ? ` (${personReturn.note})` : ""},{" "}
            {formatShort(personReturn.startedAt)}&apos;de kendisine dönecek. Bu
            araç yedek olarak en geç o zamana kadar verilebilir.
          </span>
        </div>
      )}

      {ownerIsSelected && (
        <p className="text-sm text-muted-foreground">
          Araç bu saatte zaten bu kişide.
        </p>
      )}

      {/* Sahibi olan sabit araç: geçici mi kalıcı mı */}
      {/* Talepte sabit araç her zaman geçici verilir */}
      {owner && !ownerIsSelected && request && (
        <p className="rounded-lg border border-border bg-background px-3 py-2.5 text-[13px] leading-normal text-muted-foreground">
          Bu araç {fullName(owner.user)} adına. Talep süresince geçici verilir, iadeden
          sonra {fullName(owner.user)} adına geri döner.
        </p>
      )}

      {/* Sahibi olan sabit araç: geçici mi kalıcı mı */}
      {owner && !ownerIsSelected && !request && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">
            Bu araç {fullName(owner.user)} adına atanmış
          </legend>
          {(
            [
              {
                value: "TEMPORARY",
                title: "Geçici ver",
                description: `Belli saatler için. İadeden sonra araç ${fullName(owner.user)} adına geri döner.`,
              },
              {
                value: "REGULAR",
                title: "Kalıcı ver",
                description: `Araç artık bu kişinin olur. ${fullName(owner.user)} adına olan atama teslim saatinde biter.`,
              },
            ] as const
          ).map((option) => (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer gap-3 rounded-lg border px-3.5 py-3 transition-colors",
                handoverKind === option.value
                  ? "border-foreground bg-accent"
                  : "border-input hover:bg-accent/50",
              )}
            >
              <input
                type="radio"
                name="handover-kind"
                value={option.value}
                checked={handoverKind === option.value}
                onChange={() => setHandoverKind(option.value)}
                className="mt-0.5 size-4 accent-[var(--primary)]"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">{option.title}</span>
                <span className="text-xs text-muted-foreground">
                  {option.description}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-2" disabled={isReadOnly}>
        <legend className="mb-2 text-sm font-medium">İade</legend>

        {!needsEnd ? (
          <p className="text-sm text-muted-foreground">
            {existing?.endedAt && existing.endReason
              ? `Bu dönem ${formatShort(existing.endedAt)} itibarıyla bitiyor (${END_REASON_LABELS[existing.endReason].toLocaleLowerCase("tr-TR")}).`
              : "Süresiz. Sabit araç, başka birine verilene kadar bu kişide kalır."}
          </p>
        ) : (
          <>
            <div className="flex gap-2">
              <input
                type="date"
                aria-label="İade tarihi"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={cn(inputClass, "min-w-0 flex-1")}
              />
              <input
                type="time"
                aria-label="İade saati"
                value={endTime}
                step={300}
                onChange={(e) => setEndTime(e.target.value)}
                className={cn(inputClass, "w-[104px]")}
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {presets.map((preset) => {
                const isSelected =
                  preset.date === endDate && preset.time === endTime;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={
                      !preset.date || exceedsLimit(preset.date, preset.time)
                    }
                    onClick={() => {
                      setEndDate(preset.date);
                      setEndTime(preset.time);
                    }}
                    aria-pressed={isSelected}
                    className={cn(
                      "h-7.5 rounded-full border px-2.5 text-xs transition-colors disabled:opacity-40",
                      isSelected
                        ? "border-foreground bg-accent text-foreground"
                        : "border-input text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            {nextAssignment && (
              <div
                role={endsAfterNext ? "alert" : undefined}
                className={cn(
                  "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-[13px] leading-normal",
                  endsAfterNext
                    ? "border-warning-border bg-warning-muted text-warning"
                    : "border-border bg-background text-muted-foreground",
                )}
              >
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span className="flex flex-col gap-1">
                  <span>
                    {fromLabel(nextAssignment.startedAt)}{" "}
                    {withDative(fullName(nextAssignment.user))} atanmış. İade en
                    geç bu saat olabilir.
                    {!existing &&
                      isFixed &&
                      kind === "REGULAR" &&
                      " Süresiz vermek için önce o atamayı düzenle ya da iptal et."}
                  </span>
                  {onOpenAssignment && (
                    <button
                      type="button"
                      onClick={() => onOpenAssignment(nextAssignment)}
                      className="self-start font-semibold underline-offset-2 hover:underline"
                    >
                      Planlı atamayı aç →
                    </button>
                  )}
                </span>
              </div>
            )}
            {isTemporary && existing?.owner && (
              <p className="text-xs text-subtle">
                İadeden sonra araç {fullName(existing.owner)} adına geri döner.
              </p>
            )}
          </>
        )}
      </fieldset>

      {teamOptions.length > 0 && (
        <div className="flex flex-col gap-2">
          <span id="assign-team-label" className="text-sm font-medium">
            Ne için{" "}
            <span className="font-normal text-subtle">
              (isteğe bağlı, birden fazla seçilebilir)
            </span>
          </span>
          {/* Kişinin ekipleri önce gelir; seçili olana tekrar basınca seçim kalkar */}
          <div
            role="group"
            aria-labelledby="assign-team-label"
            className="flex flex-wrap gap-1"
          >
            {teamOptions.map((t) => {
              const selected = teamIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={isReadOnly || isDayOnly}
                  onClick={() => {
                    setTeamIds((list) =>
                      selected ? list.filter((id) => id !== t.id) : [...list, t.id],
                    );
                    setTeamTouched(true);
                  }}
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors disabled:opacity-50",
                    selected
                      ? "border-sidebar bg-sidebar font-semibold text-white"
                      : "border-border bg-card text-foreground hover:border-ring hover:bg-accent/40",
                  )}
                >
                  {selected && <Check className="size-3" aria-hidden />}
                  {t.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="assign-note">
          Not <span className="font-normal text-subtle">(isteğe bağlı)</span>
        </Label>
        <textarea
          id="assign-note"
          rows={2}
          maxLength={500}
          value={note}
          disabled={isReadOnly || isNoteLoading || noteLoadError || isPastNote}
          onChange={(e) => setNote(e.target.value)}
          placeholder={
            isNoteLoading
              ? "Yönetici notu yükleniyor..."
              : kind === "TEMPORARY"
                ? "Örneğin: Erkan Bey onayıyla, saha ziyareti."
                : "Örneğin: Ataşehir saha ziyareti, anahtar güvenlikte."
          }
          className="resize-y rounded-lg border border-input bg-background px-3 py-2.5 text-sm leading-normal placeholder:text-subtle disabled:opacity-50"
        />
      </div>

      {error && !pending && isReadOnly && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {!isReadOnly && (
        <div className="sticky bottom-0 z-10 -mx-5.5 flex flex-col items-center gap-2.5 border-t border-border bg-card px-5.5 py-3">
          {/* Kayıt hatası butonun hemen üstünde: kullanıcı aşağı kaydırmadan görür */}
          {error && !pending && (
            <div
              role="alert"
              className="flex w-full items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning animate-in fade-in slide-in-from-bottom-1"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="Uyarıyı kapat"
                className="-m-1 rounded p-1 opacity-70 hover:opacity-100"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          )}
          <Button
            type="submit"
            disabled={!canSubmit}
            className="h-11 font-semibold"
          >
            {isSubmitting
              ? "Kaydediliyor..."
              : existing
                ? "Değişiklikleri kaydet"
                : "Atamayı kaydet"}
          </Button>
        </div>
      )}

      {actions.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          {actions.map((action) => (
            <Button
              key={action.key}
              type="button"
              variant="ghost"
              onClick={() => setPendingAction(action.key)}
              disabled={isSubmitting}
              className={cn(
                "h-10 text-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:text-red-300 dark:text-red-400 dark:hover:bg-red-950",
                pendingAction === action.key && "bg-red-50 dark:bg-red-950",
              )}
            >
              {action.label}
            </Button>
          ))}
        </div>
      )}

      {/* Onay: başlık çubuğunun altında bildirim kutusu */}
      {pending &&
        createPortal(
          <div
            role="alertdialog"
            aria-label="Onay"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !isSubmitting) {
                setPendingAction(null);
                setError(null);
              }
            }}
            className="vehicle-compact-scale fixed bottom-4 right-4 z-[120] flex w-[min(380px,calc(100vw-32px))] md:w-[310px] flex-col gap-3 rounded-xl border border-border bg-popover p-4 text-sm shadow-lg animate-in fade-in slide-in-from-bottom-2"
          >
            <div className="flex items-start gap-3">
              <CircleAlert
                className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400"
                aria-hidden
              />
              <div className="flex min-w-0 flex-col gap-1">
                <p className="font-medium">{pending.title}</p>
                <p className="text-[13px] leading-normal text-muted-foreground">
                  {pending.confirm}
                </p>
              </div>
            </div>

            {pending.key === "cancel" && (
              <input
                type="text"
                autoFocus
                value={cancelReason}
                maxLength={300}
                onChange={(e) => setCancelReason(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (!isSubmitting) runAction("cancel");
                  }
                }}
                placeholder="İptal sebebi (isteğe bağlı)"
                aria-label="İptal sebebi"
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm placeholder:text-subtle"
              />
            )}

            {pending.key === "for-day" && (
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="return-date"
                    className="text-[13px] font-medium"
                  >
                    Dönüş günü
                  </label>
                  <input
                    id="return-date"
                    type="date"
                    autoFocus
                    min={tomorrow}
                    max={addDays(todayInIstanbul(), 60)}
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className={cn(inputClass, "w-full")}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "Yarın", days: 1 },
                      { label: "3 gün sonra", days: 3 },
                      { label: "1 hafta sonra", days: 7 },
                    ].map((preset) => {
                      const date = addDays(todayInIstanbul(), preset.days);
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setReturnDate(date)}
                          aria-pressed={returnDate === date}
                          className={cn(
                            "h-6.5 rounded-full border px-2.5 text-xs transition-colors",
                            returnDate === date
                              ? "border-foreground bg-accent text-foreground"
                              : "border-input text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="return-reason"
                    className="text-[13px] font-medium"
                  >
                    Açıklama{" "}
                    <span className="font-normal text-subtle">
                      (isteğe bağlı)
                    </span>
                  </label>
                  <input
                    id="return-reason"
                    type="text"
                    value={returnReason}
                    maxLength={200}
                    onChange={(e) => {
                      setReturnReason(e.target.value);
                      // "tamir", "bakım" gibi yazılınca araç kilitlenir
                      if (looksUnavailable(e.target.value)) setReturnUnavailable(true);
                    }}
                    placeholder="Araç neden geri alınıyor?"
                    className="h-9 rounded-lg border border-input bg-background px-3 text-sm placeholder:text-subtle"
                  />
                  {/* Hazır açıklamalar: basınca kutuya yazılır, sonra değiştirilebilir */}
                  <div className="flex flex-wrap gap-1.5">
                    {RETURN_REASONS.map((reason) => (
                      <button
                        key={reason.label}
                        type="button"
                        onClick={() => {
                          const selected = returnReason === reason.label;
                          setReturnReason(selected ? "" : reason.label);
                          // Tamir / bakım seçilince araç kullanılamaz işaretlenir
                          setReturnUnavailable(selected ? false : reason.unavailable);
                        }}
                        aria-pressed={returnReason === reason.label}
                        className={cn(
                          "h-6.5 rounded-full border px-2.5 text-xs transition-colors",
                          returnReason === reason.label
                            ? "border-foreground bg-accent text-foreground"
                            : "border-input text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {reason.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex cursor-pointer items-start gap-2 text-[13px] leading-snug">
                  <input
                    type="checkbox"
                    checked={returnUnavailable}
                    onChange={(e) => setReturnUnavailable(e.target.checked)}
                    className="mt-0.5 size-4 accent-[var(--primary)]"
                  />
                  <span className="flex flex-col">
                    <span className="font-medium">
                      Araç bu sürede kullanılamaz
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Tamir, bakım, muayene. İşaretliyse dönüşe kadar kimseye
                      atanamaz.
                    </span>
                  </span>
                </label>
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="text-[13px] leading-normal text-warning"
              >
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setPendingAction(null);
                  setError(null);
                }}
                disabled={isSubmitting}
                className="h-8"
              >
                Vazgeç
              </Button>
              <Button
                type="button"
                size="sm"
                autoFocus={pending.key !== "cancel" && pending.key !== "for-day"}
                onClick={() => runAction(pending.key)}
                disabled={
                  isSubmitting ||
                  (pending.key === "for-day" && !returnDateValid)
                }
                className="h-8 bg-red-600 font-semibold text-white hover:bg-red-700 dark:bg-red-500 dark:hover:bg-red-600"
              >
                {isSubmitting ? "İşleniyor..." : pending.label}
              </Button>
            </div>
          </div>,
          document.body,
        )}
    </form>
  );
}