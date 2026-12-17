import { prisma } from "../config/env.js";
import type {
  AssignmentEndReason,
  AssignmentEventType,
  Prisma,
  VehicleLocation,
} from "../generated/prisma/client.js";

const personSelect = { id: true, firstName: true, lastName: true } as const;

const assignmentInclude = {
  vehicle: {
    select: {
      id: true,
      plate: true,
      brandModel: true,
      usageType: true,
      location: true,
      city: true,
    },
  },
  user: { select: { ...personSelect, phone: true } },
  assignedBy: { select: personSelect },
  endedBy: { select: personSelect },
  lentFrom: { select: { user: { select: personSelect } } },
  teams: {
    select: { team: { select: { id: true, name: true } } },
    orderBy: { team: { name: "asc" } },
  },
  // Şu an araçta olan ilave kişiler. Çıkarılanlar (removedAt dolu) ayrıca okunur.
  passengers: {
    where: { removedAt: null },
    select: { user: { select: personSelect } },
    orderBy: { user: { firstName: "asc" } },
  },
  // Atama bir araç talebi üzerine yapıldıysa talebin numarası
  vehicleRequest: { select: { id: true } },
} satisfies Prisma.VehicleAssignmentInclude;

export type AssignmentWithRelations = Prisma.VehicleAssignmentGetPayload<{
  include: typeof assignmentInclude;
}>;

type Tx = Prisma.TransactionClient;

/** Atama işlemi sırasında günlük yönetici notunu kaydeder. */
async function saveDailyManagerNote(
  tx: Tx,
  assignmentId: number,
  reportDate: Date,
  note: string,
  actorId: number,
): Promise<void> {
  const where = {
    assignmentId_reportDate: {
      assignmentId,
      reportDate,
    },
  };

  const existing = await tx.dailyVehicleManagerNote.findUnique({
    where,
  });

  if (existing?.note === note) return;

  if (!existing && !note) return;

  await tx.dailyVehicleManagerNote.upsert({
    where,
    create: {
      assignmentId,
      reportDate,
      note,
      createdById: actorId,
      updatedById: actorId,
    },
    update: {
      note,
      updatedById: actorId,
    },
  });

  await tx.dailyVehicleManagerNoteHistory.create({
    data: {
      assignmentId,
      reportDate,
      action: !note ? "CLEARED" : existing ? "UPDATED" : "CREATED",
      oldNote: existing?.note ?? null,
      newNote: note,
      actorId,
    },
  });
}

/** Atamanın başladığı günü İstanbul saatine göre belirler. */
function assignmentReportDate(startedAt: Date): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(startedAt);

  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);

  return new Date(
    Date.UTC(get("year"), get("month") - 1, get("day")),
  );
}

/** Verilen anın İstanbul'a göre günü: "2026-11-18" */
function istanbulDate(at: Date): string {
  return assignmentReportDate(at).toISOString().slice(0, 10);
}

/** "2026-11-18" → @db.Date alanına yazılan gün */
function dayValue(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

/** "2026-11-18" gününün İstanbul'a göre başlangıç ve bitiş anı */
function dayWindow(date: string): { start: Date; end: Date } {
  const start = new Date(`${date}T00:00:00+03:00`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

/**
 * Günlük ilave kişinin araçta sayıldığı süre: o günün tamamı, ama atama
 * bittiyse bittiği ana kadar. Atama 10:24'te bittiyse kişi 10:24'ten sonra boştadır.
 */
function seatWindow(seat: {
  date: Date;
  removedAt: Date | null;
  assignment: { startedAt: Date; endedAt: Date | null };
}): { start: number; end: number } {
  const day = dayWindow(seat.date.toISOString().slice(0, 10));
  return {
    start: Math.max(day.start.getTime(), seat.assignment.startedAt.getTime()),
    end: Math.min(
      day.end.getTime(),
      seat.assignment.endedAt?.getTime() ?? Infinity,
      // Kişi gün içinde çıkarıldıysa çıkarıldığı ana kadar
      seat.removedAt?.getTime() ?? Infinity,
    ),
  };
}

/** [start, end) aralıkları kesişiyor mu? */
function intersects(
  a: { start: number; end: number },
  b: { start: number; end: number },
): boolean {
  return a.start < b.end && b.start < a.end && a.start < a.end;
}

/** Sabit araçta o güne ait ilave kişiler */
export type DayPassengersInput = { date: string; userIds: number[] };

/** İlave kişi kaydı: removedAt doluysa kişi o ana kadar araçtaydı */
export type PassengerRow = {
  id: number;
  firstName: string;
  lastName: string;
  removedAt: Date | null;
};

function groupPassengerRows(
  rows: {
    assignmentId: number;
    removedAt: Date | null;
    user: { id: number; firstName: string; lastName: string };
  }[],
): Map<number, PassengerRow[]> {
  const map = new Map<number, PassengerRow[]>();
  for (const row of rows) {
    const list = map.get(row.assignmentId) ?? [];
    list.push({ ...row.user, removedAt: row.removedAt });
    map.set(row.assignmentId, list);
  }
  return map;
}

/** Bir araçta sürücü dışında en fazla bu kadar ilave kişi olabilir */
export const MAX_PASSENGERS = 4;

type AssignmentWindow = {
  vehicleId: number;
  userId: number;
  startedAt: Date;
  endedAt: Date | null;
};

type NewAssignment = AssignmentWindow & {
  assignedById: number;
  note: string | null;
  location: VehicleLocation | null;
  city: string | null;
  /** Ekipler: atamayla birlikte eşleşme kayıtları da oluşturulur */
  teams?: Prisma.VehicleAssignmentUncheckedCreateInput["teams"];
  /** İlave kişiler: atamayla birlikte eşleşme kayıtları da oluşturulur */
  passengers?: ReturnType<typeof passengersCreate>;
};

/** Çakışma kontrolünde ilave kişiler: yeni kayıtta "passengers", güncellemede "passengerIds" */
type PassengerSource = {
  passengers?: { create: { userId: number }[] };
  passengerIds?: number[];
};

function passengerIdsOf(window: PassengerSource): number[] {
  return (
    window.passengerIds ??
    window.passengers?.create.map((p) => p.userId) ??
    []
  );
}

/** İlave kişi listesini, atama oluştururken kullanılan biçime çevirir */
export function passengersCreate(userIds: number[]) {
  return { create: userIds.map((userId) => ({ userId })) };
}

/**
 * İlave kişi listesini değiştirir. Çıkarılan kişi silinmez: çıkarıldığı an
 * yazılır, o ana kadar araçta sayılır. Atama henüz başlamadıysa kişi hiç
 * araçta olmadığı için kayıt silinir. Tekrar eklenen kişinin işareti kalkar.
 */
async function syncPassengers(
  tx: Tx,
  item: { id: number; startedAt: Date },
  userIds: number[] | undefined,
  actorId: number,
): Promise<void> {
  if (userIds === undefined) return;

  const ids = [...new Set(userIds)];
  const rows = await tx.vehicleAssignmentPassenger.findMany({
    where: { assignmentId: item.id },
    select: { userId: true, removedAt: true },
  });
  const known = new Set(rows.map((row) => row.userId));
  const active = rows.filter((row) => !row.removedAt).map((row) => row.userId);
  const now = new Date();

  const removed = active.filter((id) => !ids.includes(id));
  if (removed.length > 0) {
    if (item.startedAt > now) {
      await tx.vehicleAssignmentPassenger.deleteMany({
        where: { assignmentId: item.id, userId: { in: removed } },
      });
    } else {
      await tx.vehicleAssignmentPassenger.updateMany({
        where: { assignmentId: item.id, userId: { in: removed } },
        data: { removedAt: now, removedById: actorId },
      });
    }
  }

  const readded = ids.filter((id) => known.has(id) && !active.includes(id));
  if (readded.length > 0) {
    await tx.vehicleAssignmentPassenger.updateMany({
      where: { assignmentId: item.id, userId: { in: readded } },
      data: { removedAt: null, removedById: null },
    });
  }

  const added = ids.filter((id) => !known.has(id));
  if (added.length > 0) {
    await tx.vehicleAssignmentPassenger.createMany({
      data: added.map((userId) => ({ assignmentId: item.id, userId })),
    });
  }
}

/** Ekip listesini, atama oluştururken kullanılan biçime çevirir */
export function teamsCreate(teamIds: number[]) {
  return { create: teamIds.map((teamId) => ({ teamId })) };
}

/** Ekip listesini değiştirir: eskiler silinir, yeniler eklenir */
function teamsReplace(teamIds: number[] | undefined) {
  return teamIds === undefined
    ? undefined
    : { deleteMany: {}, create: teamIds.map((teamId) => ({ teamId })) };
}

/** Çakışan atama bulunduğunda işlemi geri almak için fırlatılır. */
export class AssignmentConflictError extends Error {
  constructor(
    readonly kind: "vehicle" | "user" | "passenger",
    readonly assignment: AssignmentWithRelations,
    /** "passenger": çakışan kişi (ana kişi ya da ilave kişi) */
    readonly personId?: number,
    /** Çakışma başka bir sabit araçtaki günlük ilave kişi kaydından geliyorsa */
    readonly daySeat?: { date: string; personName: string },
  ) {
    super("Assignment conflict");
    this.name = "AssignmentConflictError";
  }
}

/** İş kuralına takılan durumlar (servis bunu kullanıcıya mesaj olarak döner) */
export class AssignmentRuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AssignmentRuleError";
  }
}

/* ---------- Yardımcılar ---------- */

const notCancelled = {
  cancelledAt: null,
} satisfies Prisma.VehicleAssignmentWhereInput;

/** Geçmiş tablosuna yazılan alanlar */
function snapshot(item: {
  userId: number;
  startedAt: Date;
  endedAt: Date | null;
  note: string | null;
  location: VehicleLocation | null;
  city: string | null;
  teams?: { team: { id: number } }[];
  passengers?: { user: { id: number } }[];
  endReason: AssignmentEndReason | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  vehicleUnavailable?: boolean;
}): Prisma.InputJsonObject {
  return {
    userId: item.userId,
    startedAt: item.startedAt.toISOString(),
    endedAt: item.endedAt?.toISOString() ?? null,
    note: item.note,
    location: item.location,
    city: item.city,
    teamIds: (item.teams ?? []).map((t) => t.team.id),
    passengerIds: (item.passengers ?? []).map((p) => p.user.id),
    endReason: item.endReason,
    cancelledAt: item.cancelledAt?.toISOString() ?? null,
    cancelReason: item.cancelReason,
    vehicleUnavailable: item.vehicleUnavailable ?? false,
  };
}

async function logEvent(
  tx: Tx,
  assignmentId: number,
  type: AssignmentEventType,
  actorId: number,
  before: AssignmentWithRelations | null,
  after: AssignmentWithRelations | null,
): Promise<void> {
  await tx.assignmentEvent.create({
    data: {
      assignmentId,
      type,
      actorId,
      before: before ? snapshot(before) : undefined,
      after: after ? snapshot(after) : undefined,
    },
  });
}

/**
 * Geçici geri alınmış ve "kullanılamaz" işaretli araç (tamir, bakım, muayene):
 * geri alındığı andan sahibine dönüşüne kadar kimseye verilemez.
 * Bekleme süresi = dönüş kaydının önceki atamasının bitişi → dönüş kaydının başlangıcı.
 */
async function assertVehicleAvailable(
  tx: Tx,
  window: { vehicleId: number; startedAt: Date; endedAt: Date | null },
  excludeIds: number[] = [],
): Promise<void> {
  const hold = await tx.vehicleAssignment.findFirst({
    where: {
      ...notCancelled,
      vehicleId: window.vehicleId,
      vehicleUnavailable: true,
      resumedFromId: { not: null },
      startedAt: { gt: window.startedAt },
      ...(excludeIds.length ? { id: { notIn: excludeIds } } : {}),
      resumedFrom: window.endedAt
        ? { endedAt: { lt: window.endedAt } }
        : { endedAt: { not: null } },
    },
    select: { startedAt: true, note: true },
    orderBy: { startedAt: "asc" },
  });

  if (!hold) {
    await assertNoServiceHold(tx, window);
    return;
  }

  const until = hold.startedAt.toLocaleString("tr-TR", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });
  throw new AssignmentRuleError(
    "VEHICLE_UNAVAILABLE",
    `Araç ${until} tarihine kadar kullanılamaz${hold.note ? ` (${hold.note})` : ""}. Tamir erken biterse önce aracı sahibine döndürün.`,
  );
}

/** Servis kaydının bittiği an: "Servisten döndü" denmişse o an, yoksa planlanan dönüş (boşsa belli değil) */
function serviceHoldEnd(hold: { endedAt: Date | null; expectedEndAt: Date | null }): Date | null {
  return hold.endedAt ?? hold.expectedEndAt;
}

/**
 * Araç serviste (tamir, bakım, muayene) iken kimseye atanamaz. Servis kaydı
 * atamadan bağımsızdır: kimseye atanmamış boş araç da serviste olabilir.
 */
async function assertNoServiceHold(
  tx: Tx,
  window: { vehicleId: number; startedAt: Date; endedAt: Date | null },
): Promise<void> {
  const candidates = await tx.vehicleServiceHold.findMany({
    where: {
      vehicleId: window.vehicleId,
      ...(window.endedAt ? { startedAt: { lt: window.endedAt } } : {}),
      OR: [{ endedAt: null }, { endedAt: { gt: window.startedAt } }],
    },
    orderBy: { startedAt: "asc" },
  });

  const hold = candidates.find((h) => {
    const end = serviceHoldEnd(h);
    return !end || end > window.startedAt;
  });
  if (!hold) return;

  const end = serviceHoldEnd(hold);
  const until = end
    ? `${end.toLocaleString("tr-TR", {
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Istanbul",
    })} tarihine kadar`
    : "dönüş tarihi belli olmadan";
  throw new AssignmentRuleError(
    "VEHICLE_IN_SERVICE",
    `Araç ${until} serviste${hold.reason ? ` (${hold.reason})` : ""}, atanamaz. Servisten döndüyse önce kartta "Servisten döndü"ye basın.`,
  );
}

async function assertNoOverlap(
  tx: Tx,
  window: AssignmentWindow & PassengerSource,
  excludeIds: number[] = [],
): Promise<void> {
  await assertVehicleAvailable(tx, window, excludeIds);

  const overlapsWindow: Prisma.VehicleAssignmentWhereInput = {
    ...notCancelled,
    ...(window.endedAt ? { startedAt: { lt: window.endedAt } } : {}),
    OR: [{ endedAt: null }, { endedAt: { gt: window.startedAt } }],
    ...(excludeIds.length ? { id: { notIn: excludeIds } } : {}),
  };

  const vehicleConflict = await tx.vehicleAssignment.findFirst({
    where: { ...overlapsWindow, vehicleId: window.vehicleId },
    include: assignmentInclude,
  });

  if (vehicleConflict) {
    throw new AssignmentConflictError("vehicle", vehicleConflict);
  }

  const userConflict = await tx.vehicleAssignment.findFirst({
    where: { ...overlapsWindow, userId: window.userId },
    include: assignmentInclude,
  });

  if (userConflict) {
    throw new AssignmentConflictError("user", userConflict);
  }

  // İlave kişiler: ilave kişi o saatte başka araçta olamaz (ana kişi ya da ilave kişi
  // olarak); ana kişi de başka bir araçta ilave kişi olamaz.
  const passengerIds = passengerIdsOf(window);
  const people = [window.userId, ...passengerIds];

  const passengerConflict = await tx.vehicleAssignment.findFirst({
    where: {
      ...overlapsWindow,
      AND: [
        {
          OR: [
            ...(passengerIds.length ? [{ userId: { in: passengerIds } }] : []),
            // Çıkarılan ilave kişi çıkarıldığı ana kadar araçta sayılır
            {
              passengers: {
                some: {
                  userId: { in: people },
                  OR: [
                    { removedAt: null },
                    { removedAt: { gt: window.startedAt } },
                  ],
                },
              },
            },
          ],
        },
      ],
    },
    include: assignmentInclude,
  });

  if (passengerConflict) {
    const busy = new Set([
      passengerConflict.userId,
      ...passengerConflict.passengers.map((p) => p.user.id),
    ]);
    throw new AssignmentConflictError(
      "passenger",
      passengerConflict,
      people.find((id) => busy.has(id)),
    );
  }

  // Günlük ilave kişiler (sabit araç): kişi o saatlerde başka bir araçta ilave
  // kişiyse bu aralıkta sürücü ya da ilave kişi olamaz. Günlük kayıt o günün
  // tamamını kapsar, atama bittiyse bittiği ana kadar.
  const firstDay = istanbulDate(window.startedAt);
  const lastDay = window.endedAt
    ? istanbulDate(new Date(window.endedAt.getTime() - 1))
    : null;
  const range = {
    start: window.startedAt.getTime(),
    end: window.endedAt?.getTime() ?? Infinity,
  };

  const daySeats = await tx.assignmentDayPassenger.findMany({
    where: {
      userId: { in: people },
      date: lastDay
        ? { gte: dayValue(firstDay), lte: dayValue(lastDay) }
        : { gte: dayValue(firstDay) },
      assignment: {
        ...notCancelled,
        ...(excludeIds.length ? { id: { notIn: excludeIds } } : {}),
      },
    },
    include: {
      assignment: { include: assignmentInclude },
      user: { select: personSelect },
    },
    orderBy: { date: "asc" },
  });
  const daySeat = daySeats.find((seat) =>
    intersects(seatWindow(seat), range),
  );

  if (daySeat) {
    throw new AssignmentConflictError(
      "passenger",
      daySeat.assignment,
      daySeat.userId,
      {
        date: daySeat.date.toISOString().slice(0, 10),
        personName: `${daySeat.user.firstName} ${daySeat.user.lastName}`,
      },
    );
  }
}

/**
 * Günlük ilave kişiler o gün başka bir araçta olamaz: ne sürücü, ne ilave kişi,
 * ne de başka bir sabit araçta günlük ilave kişi olarak.
 */
async function assertDayPassengersFree(
  tx: Tx,
  item: { id: number; startedAt: Date; endedAt: Date | null },
  date: string,
  userIds: number[],
): Promise<void> {
  if (userIds.length === 0) return;

  // Kişinin bu araçta sayılacağı süre: o günün tamamı (atamanın o güne düşen kısmı)
  const day = dayWindow(date);
  const start = item.startedAt > day.start ? item.startedAt : day.start;
  const end = item.endedAt && item.endedAt < day.end ? item.endedAt : day.end;
  if (start >= end) return;

  const other = await tx.vehicleAssignment.findFirst({
    where: {
      ...notCancelled,
      id: { not: item.id },
      startedAt: { lt: end },
      OR: [{ endedAt: null }, { endedAt: { gt: start } }],
      AND: [
        {
          OR: [
            { userId: { in: userIds } },
            {
              passengers: {
                some: {
                  userId: { in: userIds },
                  OR: [{ removedAt: null }, { removedAt: { gt: start } }],
                },
              },
            },
          ],
        },
      ],
    },
    include: assignmentInclude,
  });

  if (other) {
    const busy = new Set([
      other.userId,
      ...other.passengers.map((p) => p.user.id),
    ]);
    throw new AssignmentConflictError(
      "passenger",
      other,
      userIds.find((id) => busy.has(id)),
    );
  }

  const seats = await tx.assignmentDayPassenger.findMany({
    where: {
      date: dayValue(date),
      userId: { in: userIds },
      assignmentId: { not: item.id },
      assignment: notCancelled,
    },
    include: {
      assignment: { include: assignmentInclude },
      user: { select: personSelect },
    },
  });
  // Diğer araçtaki günlük kayıt sadece kişinin orada olduğu saatlerde engeller
  const seat = seats.find((s) =>
    intersects(seatWindow(s), {
      start: start.getTime(),
      end: end.getTime(),
    }),
  );

  if (seat) {
    throw new AssignmentConflictError("passenger", seat.assignment, seat.userId, {
      date,
      personName: `${seat.user.firstName} ${seat.user.lastName}`,
    });
  }
}

/** Atamanın o güne ait ilave kişilerini verilen listeyle değiştirir ([] = hepsini kaldır) */
async function replaceDayPassengers(
  tx: Tx,
  item: { id: number; userId: number; startedAt: Date; endedAt: Date | null },
  date: string,
  userIds: number[],
  actorId: number,
): Promise<void> {
  const ids = [...new Set(userIds)].filter((id) => id !== item.userId);

  // Sınır o günün toplamı için: atamanın kendi ilave kişileri + o güne eklenenler
  const everyDay = await tx.vehicleAssignmentPassenger.count({
    where: { assignmentId: item.id, userId: { notIn: ids }, removedAt: null },
  });
  if (everyDay + ids.length > MAX_PASSENGERS) {
    throw new AssignmentRuleError(
      "PASSENGER_LIMIT",
      `Bir araca en fazla ${MAX_PASSENGERS} ilave kişi eklenebilir.`,
    );
  }

  // Var olan kişiler aynen kalır; yeni eklenenler kontrol edilip yazılır.
  // Çıkarılan kişi silinmez, çıkarıldığı an yazılır (o ana kadar araçta sayılır).
  // İleri bir günden çıkarılan kişi hiç araçta olmadığı için silinir.
  const rows = await tx.assignmentDayPassenger.findMany({
    where: { assignmentId: item.id, date: dayValue(date) },
    select: { userId: true, removedAt: true },
  });
  const known = new Set(rows.map((row) => row.userId));
  const active = rows.filter((row) => !row.removedAt).map((row) => row.userId);
  const readded = ids.filter((id) => known.has(id) && !active.includes(id));
  const added = ids.filter((id) => !known.has(id));
  const removed = active.filter((id) => !ids.includes(id));

  await assertDayPassengersFree(tx, item, date, [...added, ...readded]);

  if (removed.length > 0) {
    const where = {
      assignmentId: item.id,
      date: dayValue(date),
      userId: { in: removed },
    };
    if (date > istanbulDate(new Date())) {
      await tx.assignmentDayPassenger.deleteMany({ where });
    } else {
      await tx.assignmentDayPassenger.updateMany({
        where,
        data: { removedAt: new Date(), removedById: actorId },
      });
    }
  }

  if (readded.length > 0) {
    await tx.assignmentDayPassenger.updateMany({
      where: {
        assignmentId: item.id,
        date: dayValue(date),
        userId: { in: readded },
      },
      data: { removedAt: null, removedById: null },
    });
  }

  if (added.length > 0) {
    await tx.assignmentDayPassenger.createMany({
      data: added.map((userId) => ({
        assignmentId: item.id,
        date: dayValue(date),
        userId,
        createdById: actorId,
      })),
    });
  }
}

/** Atamayı verilen anda, sebebiyle birlikte bitirir ve geçmişe yazar. */
async function endWith(
  tx: Tx,
  item: AssignmentWithRelations,
  at: Date,
  reason: AssignmentEndReason,
  actorId: number,
): Promise<AssignmentWithRelations> {
  const updated = await tx.vehicleAssignment.update({
    where: { id: item.id },
    data: { endedAt: at, endReason: reason, endedById: actorId },
    include: assignmentInclude,
  });
  await logEvent(tx, item.id, "ENDED", actorId, item, updated);
  return updated;
}

async function createLogged(
  tx: Tx,
  data: Prisma.VehicleAssignmentUncheckedCreateInput,
  actorId: number,
): Promise<AssignmentWithRelations> {
  const created = await tx.vehicleAssignment.create({
    data,
    include: assignmentInclude,
  });
  await logEvent(tx, created.id, "CREATED", actorId, null, created);
  return created;
}

async function cancelWith(
  tx: Tx,
  item: AssignmentWithRelations,
  actorId: number,
  reason: string | null,
): Promise<AssignmentWithRelations> {
  const updated = await tx.vehicleAssignment.update({
    where: { id: item.id },
    data: {
      cancelledAt: new Date(),
      cancelledById: actorId,
      cancelReason: reason,
    },
    include: assignmentInclude,
  });
  await logEvent(tx, item.id, "CANCELLED", actorId, item, updated);
  return updated;
}

async function updateWith(
  tx: Tx,
  item: AssignmentWithRelations,
  data: Prisma.VehicleAssignmentUncheckedUpdateInput,
  actorId: number,
): Promise<AssignmentWithRelations> {
  const updated = await tx.vehicleAssignment.update({
    where: { id: item.id },
    data,
    include: assignmentInclude,
  });
  await logEvent(tx, item.id, "UPDATED", actorId, item, updated);
  return updated;
}

function findResumeOf(tx: Tx, temporary: AssignmentWithRelations) {
  if (!temporary.lentFromId || !temporary.endedAt) {
    return null;
  }

  return tx.vehicleAssignment.findFirst({
    where: {
      ...notCancelled,
      vehicleId: temporary.vehicleId,
      startedAt: temporary.endedAt,
      OR: [
        { resumedFromId: temporary.lentFromId },
        // Sahiplik teslim anında başlıyordu, başlangıcı iadeye ertelendi
        { id: temporary.lentFromId },
      ],
    },
    include: assignmentInclude,
  });
}

/**
 * Talep üzerine yapılan atamada talebi "Atandı" yapar ve atamaya bağlar.
 * Atamayla aynı transaction'da çalışır: talep bu arada başkası tarafından
 * sonuçlandırıldıysa hata fırlatılır ve atama da geri alınır.
 */
async function linkVehicleRequest(
  tx: Tx,
  requestId: number | undefined,
  assignment: AssignmentWithRelations,
  actorId: number,
): Promise<AssignmentWithRelations> {
  if (requestId === undefined) return assignment;

  const result = await tx.vehicleRequest.updateMany({
    where: { id: requestId, status: "PENDING", requesterId: assignment.userId },
    data: {
      status: "ASSIGNED",
      assignmentId: assignment.id,
      decidedById: actorId,
      decidedAt: new Date(),
      requesterSeenAt: null,
    },
  });

  if (result.count === 0) {
    const request = await tx.vehicleRequest.findUnique({
      where: { id: requestId },
      select: { status: true, requesterId: true },
    });

    if (!request) {
      throw new AssignmentRuleError(
        "VEHICLE_REQUEST_NOT_FOUND",
        "Araç talebi bulunamadı.",
      );
    }
    if (request.requesterId !== assignment.userId) {
      throw new AssignmentRuleError(
        "VEHICLE_REQUEST_USER_MISMATCH",
        "Talebe atama yaparken aracı alan kişi talebi açan kişi olmalıdır.",
      );
    }
    throw new AssignmentRuleError(
      "VEHICLE_REQUEST_NOT_PENDING",
      request.status === "ASSIGNED"
        ? "Bu talebe az önce araç atandı. Listeyi yenileyin."
        : request.status === "CANCELLED"
          ? "Bu talep talep eden tarafından iptal edildi."
          : "Bu talep reddedilmiş, atama yapılamaz.",
    );
  }

  return { ...assignment, vehicleRequest: { id: requestId } };
}

/** Atama iptal edilince bağlı talep tekrar "Bekliyor" olur, başka araç atanabilir */
async function releaseVehicleRequest(tx: Tx, assignmentId: number): Promise<void> {
  await tx.vehicleRequest.updateMany({
    where: { assignmentId },
    data: {
      status: "PENDING",
      assignmentId: null,
      decidedById: null,
      decidedAt: null,
      requesterSeenAt: null,
    },
  });
}

/* ---------- Repository ---------- */

export class AssignmentRepository {
  /** Atamada seçilen ekiplerin hepsi var mı? */
  async teamsExist(ids: number[]): Promise<boolean> {
    if (ids.length === 0) return true;
    return (await prisma.team.count({ where: { id: { in: ids } } })) === ids.length;
  }

  /** [from, to) aralığıyla kesişen, iptal edilmemiş atamalar */
  findInRange(from: Date, to: Date): Promise<AssignmentWithRelations[]> {
    return prisma.vehicleAssignment.findMany({
      where: {
        ...notCancelled,
        startedAt: { lt: to },
        OR: [{ endedAt: null }, { endedAt: { gt: from } }],
      },
      include: assignmentInclude,
      orderBy: { startedAt: "asc" },
    });
  }

  findById(id: number): Promise<AssignmentWithRelations | null> {
    return prisma.vehicleAssignment.findUnique({
      where: { id },
      include: assignmentInclude,
    });
  }

  /** Seçili günün yönetici notlarını topluca getirir. */
  async findDailyManagerNotes(
    assignmentIds: number[],
    date: string,
  ): Promise<Map<number, string>> {
    if (assignmentIds.length === 0) return new Map();

    const reportDate = new Date(`${date}T00:00:00.000Z`);

    const notes = await prisma.dailyVehicleManagerNote.findMany({
      where: {
        assignmentId: { in: assignmentIds },
        reportDate,
      },
      select: {
        assignmentId: true,
        note: true,
      },
    });

    return new Map(
      notes.map((entry) => [entry.assignmentId, entry.note]),
    );
  }

  /**
   * Seçili günün günlük ilave kişileri (sabit araç). Gün içinde çıkarılanlar da
   * gelir: removedAt dolu, o ana kadar araçtaydılar.
   */
  async findDayPassengers(
    assignmentIds: number[],
    date: string,
  ): Promise<Map<number, PassengerRow[]>> {
    if (assignmentIds.length === 0) return new Map();

    const rows = await prisma.assignmentDayPassenger.findMany({
      where: { assignmentId: { in: assignmentIds }, date: dayValue(date) },
      select: {
        assignmentId: true,
        removedAt: true,
        user: { select: personSelect },
      },
      orderBy: { user: { firstName: "asc" } },
    });

    return groupPassengerRows(rows);
  }

  /** Atamalardan çıkarılmış ilave kişiler (çıkarıldıkları anla) */
  async findRemovedPassengers(
    assignmentIds: number[],
  ): Promise<Map<number, PassengerRow[]>> {
    if (assignmentIds.length === 0) return new Map();

    const rows = await prisma.vehicleAssignmentPassenger.findMany({
      where: { assignmentId: { in: assignmentIds }, removedAt: { not: null } },
      select: {
        assignmentId: true,
        removedAt: true,
        user: { select: personSelect },
      },
      orderBy: { removedAt: "asc" },
    });

    return groupPassengerRows(rows);
  }

  /**
   * Geçmişte başlamış sabit atamada sadece o güne ait alanları kaydeder:
   * seçilen günün notu ve ilave kişileri. Atamanın kendisi değişmez.
   */
  updateDayFields(
    item: AssignmentWithRelations,
    data: {
      note: string | null;
      noteDate?: string;
      dayPassengers?: DayPassengersInput;
    },
    actorId: number,
  ): Promise<AssignmentWithRelations> {
    return prisma.$transaction(async (tx) => {
      if (data.dayPassengers) {
        await replaceDayPassengers(
          tx,
          item,
          data.dayPassengers.date,
          data.dayPassengers.userIds,
          actorId,
        );
      }

      if (data.noteDate !== undefined) {
        await saveDailyManagerNote(
          tx,
          item.id,
          dayValue(data.noteDate),
          data.note ?? "",
          actorId,
        );
      }

      return tx.vehicleAssignment.findUniqueOrThrow({
        where: { id: item.id },
        include: assignmentInclude,
      });
    });
  }

  /** Belirli bir güne ait yönetici notunu getirir. */
  async findDailyManagerNote(
    assignmentId: number,
    date: string,
  ): Promise<string | null> {
    const reportDate = new Date(`${date}T00:00:00.000Z`);

    const managerNote = await prisma.dailyVehicleManagerNote.findUnique({
      where: {
        assignmentId_reportDate: {
          assignmentId,
          reportDate,
        },
      },
      select: {
        note: true,
      },
    });

    return managerNote?.note ?? null;
  }

  /**
   * Normal atama. Sabit araca süresiz atamada (kalıcı devir) aracın önceki sahibi
   * ve kişinin elindeki başka süresiz araç, teslim anında "devredildi" olarak biter.
   */
  createRegular(
    data: NewAssignment,
    options: {
      handOver: boolean;
      /** Sabit araçta ilave kişiler atamaya değil teslim gününe yazılır */
      dayPassengerIds?: number[];
      vehicleRequestId?: number;
    },
  ): Promise<{
    assignment: AssignmentWithRelations;
    released: AssignmentWithRelations[];
  }> {
    return prisma.$transaction(async (tx) => {
      const released: AssignmentWithRelations[] = [];

      // Tamirdeki araç kalıcı da verilemez (aşağıda dönüş kayıtları iptal edilmeden önce bakılır)
      await assertVehicleAvailable(tx, data);

      if (options.handOver) {
        const previous = await tx.vehicleAssignment.findMany({
          where: {
            ...notCancelled,
            endedAt: null,
            startedAt: { lt: data.startedAt },
            OR: [{ vehicleId: data.vehicleId }, { userId: data.userId }],
          },
          include: assignmentInclude,
        });

        for (const item of previous) {
          released.push(
            await endWith(
              tx,
              item,
              data.startedAt,
              "HANDED_OVER",
              data.assignedById,
            ),
          );
        }

        // Önceki sahibe ileride dönecek kayıtlar (geçici atama sonrası) artık geçersiz
        const futureReturns = await tx.vehicleAssignment.findMany({
          where: {
            ...notCancelled,
            vehicleId: data.vehicleId,
            kind: "REGULAR",
            resumedFromId: { not: null },
            startedAt: { gte: data.startedAt },
          },
          include: assignmentInclude,
        });

        for (const item of futureReturns) {
          await cancelWith(
            tx,
            item,
            data.assignedById,
            "Araç kalıcı olarak başkasına verildi",
          );
        }
      }

      await assertNoOverlap(tx, data);

      const assignment = await tx.vehicleAssignment.create({
        data: { ...data, kind: "REGULAR" },
        include: assignmentInclude,
      });
      await logEvent(
        tx,
        assignment.id,
        "CREATED",
        data.assignedById,
        null,
        assignment,
      );

      // Atama sırasında girilen notu başlangıç gününün raporuna kaydet.
      if (data.note?.trim()) {
        await saveDailyManagerNote(
          tx,
          assignment.id,
          assignmentReportDate(assignment.startedAt),
          data.note.trim(),
          data.assignedById,
        );
      }

      // Sabit araçta ilave kişiler sadece teslim gününe ait
      if (options.dayPassengerIds?.length) {
        await replaceDayPassengers(
          tx,
          assignment,
          istanbulDate(assignment.startedAt),
          options.dayPassengerIds,
          data.assignedById,
        );
      }

      return {
        assignment: await linkVehicleRequest(
          tx,
          options.vehicleRequestId,
          assignment,
          data.assignedById,
        ),
        released,
      };
    });
  }

  createTemporary(
    data: NewAssignment & { endedAt: Date },
    options: {
      /** Talep üzerine atama: talep, kişiye verilen kayda bağlanır */
      vehicleRequestId?: number;
    } = {},
  ): Promise<{
    assignment: AssignmentWithRelations;
    released: AssignmentWithRelations[];
  }> {
    return prisma.$transaction(async (tx) => {
      // Aralıkla kesişen ilk sahiplik: teslimde sürüyor ya da aralık içinde başlıyor
      const owner = await tx.vehicleAssignment.findFirst({
        where: {
          ...notCancelled,
          vehicleId: data.vehicleId,
          kind: "REGULAR",
          startedAt: { lt: data.endedAt },
          OR: [{ endedAt: null }, { endedAt: { gt: data.startedAt } }],
        },
        include: assignmentInclude,
        orderBy: { startedAt: "asc" },
      });

      // Araç bu saatlerde kimsede değil: zaten boş, süreli normal atama olur
      if (!owner) {
        await assertNoOverlap(tx, data);

        const assignment = await createLogged(
          tx,
          { ...data, kind: "REGULAR" },
          data.assignedById,
        );

        if (data.note?.trim()) {
          await saveDailyManagerNote(
            tx,
            assignment.id,
            assignmentReportDate(assignment.startedAt),
            data.note.trim(),
            data.assignedById,
          );
        }

        return {
          assignment: await linkVehicleRequest(
            tx,
            options.vehicleRequestId,
            assignment,
            data.assignedById,
          ),
          released: [],
        };
      }

      if (owner.userId === data.userId) {
        throw new AssignmentRuleError("SAME_USER", "Araç zaten bu kişide.");
      }

      const released: AssignmentWithRelations[] = [];
      let lendStart = data.startedAt;

      // Teslim ile sahipliğin başlangıcı arası boş: o kısım normal atama
      if (owner.startedAt > data.startedAt) {
        const freePart = { ...data, endedAt: owner.startedAt };

        await assertNoOverlap(tx, freePart);

        const freeAssignment = await createLogged(
          tx,
          { ...freePart, kind: "REGULAR" },
          data.assignedById,
        );

        if (data.note?.trim()) {
          await saveDailyManagerNote(
            tx,
            freeAssignment.id,
            assignmentReportDate(freeAssignment.startedAt),
            data.note.trim(),
            data.assignedById,
          );
        }

        lendStart = owner.startedAt;
      }

      if (owner.startedAt.getTime() === lendStart.getTime()) {
        // Sahiplik tam bu anda başlıyor: başlangıcı iade anına kayar
        if (owner.endedAt && owner.endedAt <= data.endedAt) {
          throw new AssignmentRuleError(
            "OWNER_INSIDE_RANGE",
            `Araç bu aralığın içinde ${owner.user.firstName} ${owner.user.lastName} adına kısa süreli kayıtlı. İade saatini daha erken seç.`,
          );
        }
        await updateWith(
          tx,
          owner,
          { startedAt: data.endedAt },
          data.assignedById,
        );
      } else {
        // Sahiplik teslimden önce başlamış: teslimde kesilir, iadede geri döner
        const ownerEnd = {
          endedAt: owner.endedAt,
          endReason: owner.endReason,
          endedById: owner.endedById,
        };

        released.push(
          await endWith(tx, owner, lendStart, "LENT", data.assignedById),
        );

        if (!ownerEnd.endedAt || ownerEnd.endedAt > data.endedAt) {
          await assertNoOverlap(tx, {
            vehicleId: data.vehicleId,
            userId: owner.userId,
            startedAt: data.endedAt,
            endedAt: ownerEnd.endedAt,
            passengerIds: owner.passengers.map((p) => p.user.id),
          });

          await createLogged(
            tx,
            {
              vehicleId: data.vehicleId,
              userId: owner.userId,
              assignedById: data.assignedById,
              kind: "REGULAR",
              startedAt: data.endedAt,
              ...ownerEnd,
              note: owner.note,
              location: owner.location,
              city: owner.city,
              teams: teamsCreate(owner.teams.map((t) => t.team.id)),
              passengers: passengersCreate(
                owner.passengers.map((p) => p.user.id),
              ),
              resumedFromId: owner.id,
            },
            data.assignedById,
          );
        }
      }

      const lent = { ...data, startedAt: lendStart };
      await assertNoOverlap(tx, lent);

      const assignment = await createLogged(
        tx,
        { ...lent, kind: "TEMPORARY", lentFromId: owner.id },
        data.assignedById,
      );

      if (data.note?.trim()) {
        await saveDailyManagerNote(
          tx,
          assignment.id,
          assignmentReportDate(assignment.startedAt),
          data.note.trim(),
          data.assignedById,
        );
      }

      return {
        assignment: await linkVehicleRequest(
          tx,
          options.vehicleRequestId,
          assignment,
          data.assignedById,
        ),
        released,
      };
    });
  }

  /**
   * Normal atamanın kişi / zaman / notunu değiştirir.
   * Kalıcı devirde teslim zamanı değişirse önceki sahibin bitişi de birlikte kayar.
   */
  update(
    item: AssignmentWithRelations,
    data: AssignmentWindow & {
      note: string | null;
      location: VehicleLocation | null;
      city: string | null;
      teamIds?: number[];
      passengerIds?: number[];
    },
    actorId: number,
    noteDate?: string,
    dayPassengers?: DayPassengersInput,
  ): Promise<AssignmentWithRelations> {
    return prisma.$transaction(async (tx) => {
      const startChanged =
        data.startedAt.getTime() !== item.startedAt.getTime();

      const handedOver = startChanged
        ? await tx.vehicleAssignment.findMany({
          where: {
            ...notCancelled,
            vehicleId: item.vehicleId,
            endReason: "HANDED_OVER",
            endedAt: item.startedAt,
          },
          include: assignmentInclude,
        })
        : [];

      await assertNoOverlap(tx, data, [
        item.id,
        ...handedOver.map((h) => h.id),
      ]);

      // Öne çekilirken önce önceki sahip kısalır, ileri atılırken sonra uzar
      const movesEarlier = data.startedAt < item.startedAt;

      if (movesEarlier) {
        for (const previous of handedOver) {
          await updateWith(tx, previous, { endedAt: data.startedAt }, actorId);
        }
      }

      // İlave kişiler: çıkarılan silinmez, çıkarıldığı an yazılır
      await syncPassengers(tx, item, data.passengerIds, actorId);

      const updated = await updateWith(
        tx,
        item,
        {
          userId: data.userId,
          startedAt: data.startedAt,
          endedAt: data.endedAt,
          note: noteDate !== undefined ? item.note : data.note,
          location: data.location,
          city: data.city,
          teams: teamsReplace(data.teamIds),
        },
        actorId,
      );

      if (!movesEarlier) {
        for (const previous of handedOver) {
          await updateWith(tx, previous, { endedAt: data.startedAt }, actorId);
        }
      }

      if (noteDate !== undefined) {
        const reportDate = new Date(`${noteDate}T00:00:00.000Z`);
        const dayStart = new Date(reportDate.getTime() - 3 * 60 * 60 * 1000);
        const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

        if (
          updated.startedAt >= dayEnd ||
          (updated.endedAt && updated.endedAt <= dayStart)
        ) {
          throw new AssignmentRuleError(
            "MANAGER_NOTE_INVALID_DATE",
            "Seçilen tarih güncellenmiş atamanın kullanım aralığında değil.",
          );
        }

        await saveDailyManagerNote(
          tx,
          updated.id,
          reportDate,
          data.note ?? "",
          actorId,
        );
      }

      // Sabit araçta seçilen güne ait ilave kişiler
      if (dayPassengers) {
        await replaceDayPassengers(
          tx,
          updated,
          dayPassengers.date,
          dayPassengers.userIds,
          actorId,
        );
      }

      return updated;
    });
  }

  /**
   * Geçici atamanın iade zamanını (ve notunu) değiştirir.
   * Aracın sahibine dönüş saati de birlikte kayar.
   */
  updateTemporary(
    item: AssignmentWithRelations,
    data: {
      userId: number;
      endedAt: Date;
      note: string | null;
      location: VehicleLocation | null;
      city: string | null;
      teamIds?: number[];
      passengerIds?: number[];
    },
    actorId: number,
    noteDate?: string,
  ): Promise<AssignmentWithRelations> {
    return prisma.$transaction(async (tx) => {
      const resume = await findResumeOf(tx, item);

      if (item.lentFrom?.user.id === data.userId) {
        throw new AssignmentRuleError(
          "SAME_USER",
          "Araç zaten bu kişinin sabit kullanımında.",
        );
      }

      if (resume?.endedAt && data.endedAt >= resume.endedAt) {
        throw new AssignmentRuleError(
          "RESUME_TOO_SHORT",
          "İade zamanı, aracın sahibine döndükten sonraki bitişinden önce olmalıdır.",
        );
      }

      const excludeIds = resume ? [item.id, resume.id] : [item.id];
      await assertNoOverlap(
        tx,
        {
          vehicleId: item.vehicleId,
          userId: data.userId,
          startedAt: item.startedAt,
          endedAt: data.endedAt,
          passengerIds:
            data.passengerIds ?? item.passengers.map((p) => p.user.id),
        },
        excludeIds,
      );

      if (resume) {
        await assertNoOverlap(
          tx,
          {
            vehicleId: item.vehicleId,
            userId: resume.userId,
            startedAt: data.endedAt,
            endedAt: resume.endedAt,
            passengerIds: resume.passengers.map((p) => p.user.id),
          },
          excludeIds,
        );
      }

      // Veritabanı kuralı her adımda çakışma aradığı için sıra önemli:
      // uzatırken önce dönüş kaydı ileri alınır, kısaltırken önce geçici atama kısalır.
      const isExtending = item.endedAt !== null && data.endedAt > item.endedAt;

      if (resume && isExtending) {
        await updateWith(tx, resume, { startedAt: data.endedAt }, actorId);
      }

      // İlave kişiler: çıkarılan silinmez, çıkarıldığı an yazılır
      await syncPassengers(tx, item, data.passengerIds, actorId);

      const updated = await updateWith(
        tx,
        item,
        {
          userId: data.userId,
          endedAt: data.endedAt,
          note: data.note,
          location: data.location,
          city: data.city,
          teams: teamsReplace(data.teamIds),
        },
        actorId,
      );

      if (resume && !isExtending) {
        await updateWith(tx, resume, { startedAt: data.endedAt }, actorId);
      }

      if (noteDate !== undefined) {
        const reportDate = new Date(`${noteDate}T00:00:00.000Z`);
        const dayStart = new Date(reportDate.getTime() - 3 * 60 * 60 * 1000);
        const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

        if (
          updated.startedAt >= dayEnd ||
          (updated.endedAt && updated.endedAt <= dayStart)
        ) {
          throw new AssignmentRuleError(
            "MANAGER_NOTE_INVALID_DATE",
            "Seçilen tarih güncellenmiş atamanın kullanım aralığında değil.",
          );
        }

        await saveDailyManagerNote(
          tx,
          updated.id,
          reportDate,
          data.note ?? "",
          actorId,
        );
      }

      return updated;
    });
  }

  /**
   * Başlamamış atamayı iptal eder (silmez).
   * - Geçici atama: sahibin ataması eski haline döner, geri dönüş kaydı da iptal olur.
   * - Kalıcı devir: devredilen önceki atama(lar) eski haline döner.
   */
  cancel(
    item: AssignmentWithRelations,
    actorId: number,
    reason: string | null,
  ): Promise<AssignmentWithRelations> {
    return prisma.$transaction(async (tx) => {
      const cancelled = await cancelWith(tx, item, actorId, reason);

      // Talep üzerine yapılan atama iptal edilirse talep tekrar bekler
      await releaseVehicleRequest(tx, item.id);

      if (item.kind === "TEMPORARY" && item.lentFromId) {
        const owner = await tx.vehicleAssignment.findUnique({
          where: { id: item.lentFromId },
          include: assignmentInclude,
        });
        const resume = await findResumeOf(tx, item);

        // Sahipliğin başlangıcı bu geçici atama yüzünden ertelenmişti: eski haline döner
        if (resume && owner && resume.id === owner.id) {
          await updateWith(tx, owner, { startedAt: item.startedAt }, actorId);
          return cancelled;
        }

        if (resume) {
          await cancelWith(tx, resume, actorId, "Geçici atama iptal edildi");

          // Dönüş kaydına bağlı sonraki geçici atamalar sahibin asıl kaydına bağlanır
          await tx.vehicleAssignment.updateMany({
            where: { lentFromId: resume.id },
            data: { lentFromId: item.lentFromId },
          });
          await tx.vehicleAssignment.updateMany({
            where: { resumedFromId: resume.id },
            data: { resumedFromId: item.lentFromId },
          });
        }

        if (owner && !owner.cancelledAt) {
          await updateWith(
            tx,
            owner,
            {
              endedAt: resume ? resume.endedAt : item.endedAt,
              endReason: resume ? resume.endReason : null,
              endedById: resume ? resume.endedById : null,
            },
            actorId,
          );
        }

        return cancelled;
      }

      // Bu atama yüzünden "devredildi" diye biten atamaları geri aç
      const handedOver = await tx.vehicleAssignment.findMany({
        where: {
          ...notCancelled,
          endReason: "HANDED_OVER",
          endedAt: item.startedAt,
          OR: [{ vehicleId: item.vehicleId }, { userId: item.userId }],
        },
        include: assignmentInclude,
      });

      for (const previous of handedOver) {
        await updateWith(
          tx,
          previous,
          { endedAt: null, endReason: null, endedById: null },
          actorId,
        );
      }

      return cancelled;
    });
  }

  /** [from, to) aralığıyla kesişen servis kayıtları (dönüşü geçmiş olanlar hariç) */
  async findServiceHolds(from: Date, to: Date) {
    const rows = await prisma.vehicleServiceHold.findMany({
      where: {
        startedAt: { lt: to },
        OR: [{ endedAt: null }, { endedAt: { gt: from } }],
      },
      orderBy: { startedAt: "asc" },
    });
    return rows.filter((h) => {
      const end = serviceHoldEnd(h);
      return !end || end > from;
    });
  }

  findServiceHoldById(id: number) {
    return prisma.vehicleServiceHold.findUnique({ where: { id } });
  }

  /**
   * Aracı servise alır: şu andan dönüşe kadar (dönüş boşsa belli değil) atanamaz.
   * Araç bu sürede birine atanmışsa ya da zaten servisteyse reddedilir.
   */
  createServiceHold(
    data: {
      vehicleId: number;
      startedAt: Date;
      expectedEndAt: Date | null;
      reason: string | null;
    },
    actorId: number,
  ) {
    return prisma.$transaction(async (tx) => {
      // Zaten serviste mi?
      await assertNoServiceHold(tx, {
        vehicleId: data.vehicleId,
        startedAt: data.startedAt,
        endedAt: data.expectedEndAt,
      });

      // Bu sürede araç birine atanmış mı?
      const busy = await tx.vehicleAssignment.findFirst({
        where: {
          ...notCancelled,
          vehicleId: data.vehicleId,
          ...(data.expectedEndAt ? { startedAt: { lt: data.expectedEndAt } } : {}),
          OR: [{ endedAt: null }, { endedAt: { gt: data.startedAt } }],
        },
        include: assignmentInclude,
        orderBy: { startedAt: "asc" },
      });
      if (busy) {
        const when = busy.startedAt.toLocaleString("tr-TR", {
          day: "numeric",
          month: "long",
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Europe/Istanbul",
        });
        throw new AssignmentRuleError(
          "VEHICLE_ASSIGNED_DURING_SERVICE",
          `Araç bu sürede ${busy.user.firstName} ${busy.user.lastName} adına atanmış (${when}). Servise almak için önce o atamayı bitirin ya da iptal edin.`,
        );
      }

      return tx.vehicleServiceHold.create({
        data: { ...data, createdById: actorId },
      });
    });
  }

  /** "Servisten döndü": servis kaydı şimdi biter, araç hemen atanabilir */
  endServiceHold(id: number, at: Date, actorId: number) {
    return prisma.vehicleServiceHold.update({
      where: { id },
      data: { endedAt: at, endedById: actorId },
    });
  }

  /**
   * Geçici geri alınmış aracın bekleyen dönüş kaydını değiştirir: dönüş anı,
   * açıklama ve "araç kullanılamaz" (tamir, bakım). Kullanılamaz yapılırken
   * aradaki sürede araç başkasına verilmişse işlem reddedilir.
   */
  updateReturnHold(
    item: AssignmentWithRelations,
    data: { startedAt: Date; note: string | null; vehicleUnavailable: boolean },
    actorId: number,
  ): Promise<AssignmentWithRelations> {
    return prisma.$transaction(async (tx) => {
      await assertNoOverlap(
        tx,
        {
          vehicleId: item.vehicleId,
          userId: item.userId,
          startedAt: data.startedAt,
          endedAt: item.endedAt,
          passengerIds: item.passengers.map((p) => p.user.id),
        },
        [item.id],
      );

      if (data.vehicleUnavailable && item.resumedFromId) {
        const takenFrom = await tx.vehicleAssignment.findUnique({
          where: { id: item.resumedFromId },
          select: { endedAt: true },
        });
        const holdStart = takenFrom?.endedAt;

        if (holdStart) {
          const inGap = await tx.vehicleAssignment.findFirst({
            where: {
              ...notCancelled,
              vehicleId: item.vehicleId,
              id: { not: item.id },
              startedAt: { lt: data.startedAt },
              OR: [{ endedAt: null }, { endedAt: { gt: holdStart } }],
            },
            include: assignmentInclude,
          });

          if (inGap) {
            throw new AssignmentRuleError(
              "VEHICLE_IN_USE_DURING_HOLD",
              `Araç bu sürede ${inGap.user.firstName} ${inGap.user.lastName} adına atanmış. Kullanılamaz yapmak için önce o atamayı bitirin ya da iptal edin.`,
            );
          }
        }
      }

      return updateWith(
        tx,
        item,
        {
          startedAt: data.startedAt,
          note: data.note,
          vehicleUnavailable: data.vehicleUnavailable,
        },
        actorId,
      );
    });
  }

  /**
   * Devam eden atamayı verilen anda bitirir.
   * - resumeAt verilirse (geçici geri alma) araç o anda sahibine geri döner.
   *   resumeNote doluysa dönüş kaydının notu olur ("Tamirde" gibi). Dönüş gününe
   *   ve sonrasına önceden eklenmiş günlük ilave kişiler dönüş kaydına taşınır.
   * - Geçici atama erken biterse araç hemen sahibine döner.
   * - cancelFutureOfOwner: sabit aracı tamamen geri alırken sahibin ileri tarihli
   *   geri dönüş kayıtları da iptal edilir.
   */
  end(
    item: AssignmentWithRelations,
    options: {
      at: Date;
      reason: AssignmentEndReason;
      actorId: number;
      resumeAt?: Date;
      resumeNote?: string | null;
      /** Araç dönüşe kadar kullanılamaz (tamir, bakım, muayene) */
      vehicleUnavailable?: boolean;
      cancelFutureOfOwner?: boolean;
    },
  ): Promise<AssignmentWithRelations> {
    return prisma.$transaction(async (tx) => {
      const { at, reason, actorId } = options;
      const resumeOfTemporary =
        item.kind === "TEMPORARY" ? await findResumeOf(tx, item) : null;

      const ended = await endWith(tx, item, at, reason, actorId);

      if (resumeOfTemporary) {
        await updateWith(tx, resumeOfTemporary, { startedAt: at }, actorId);
      }

      if (
        options.resumeAt &&
        (!item.endedAt || item.endedAt > options.resumeAt)
      ) {
        await assertNoOverlap(tx, {
          vehicleId: item.vehicleId,
          userId: item.userId,
          startedAt: options.resumeAt,
          endedAt: item.endedAt,
          passengerIds: item.passengers.map((p) => p.user.id),
        });

        const resume = await tx.vehicleAssignment.create({
          data: {
            vehicleId: item.vehicleId,
            userId: item.userId,
            assignedById: actorId,
            kind: "REGULAR",
            startedAt: options.resumeAt,
            endedAt: item.endedAt,
            endReason: item.endReason,
            endedById: item.endedById,
            note: options.resumeNote ?? item.note,
            location: item.location,
            city: item.city,
            teams: teamsCreate(item.teams.map((t) => t.team.id)),
            passengers: passengersCreate(
              item.passengers.map((p) => p.user.id),
            ),
            resumedFromId: item.id,
            vehicleUnavailable: options.vehicleUnavailable ?? false,
          },
          include: assignmentInclude,
        });
        await logEvent(tx, resume.id, "CREATED", actorId, null, resume);

        // Dönüş günü ve sonrasına önceden eklenmiş günlük ilave kişiler eski
        // kayıtta kalırsa o günlerde görünmez: dönüş kaydına taşınır.
        await tx.assignmentDayPassenger.updateMany({
          where: {
            assignmentId: item.id,
            date: { gte: dayValue(istanbulDate(options.resumeAt)) },
          },
          data: { assignmentId: resume.id },
        });
      }

      if (options.cancelFutureOfOwner) {
        const future = await tx.vehicleAssignment.findMany({
          where: {
            ...notCancelled,
            vehicleId: item.vehicleId,
            userId: item.userId,
            kind: "REGULAR",
            startedAt: { gt: at },
          },
          include: assignmentInclude,
        });

        for (const next of future) {
          await cancelWith(
            tx,
            next,
            actorId,
            "Araç sahibinden tamamen geri alındı",
          );
        }
      }

      return ended;
    });
  }
}