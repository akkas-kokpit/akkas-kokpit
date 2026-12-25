import type {
  CancelledRecord,
  EventRecord,
  ManagerNoteEventRecord,
  NoteHistoryRecord,
  ReportRepository,
  UsageRecord,
} from "../repositories/report.repository.js";
import type {
  ActivityItem,
  CancelledItem,
  DailyVehicleReport,
  OwnTransportItem,
  ReportVehicle,
  UsageSegment,
  VehicleUsageRow,
  WeeklyPersonRow,
  WeeklyVehicleReport,
  WeeklyVehicleRow,
} from "../types/report.js";
import { END_REASON_LABELS, fullName } from "../utils/assignment-labels.js";
import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  formatIstanbulDateTime,
  istanbulDayStart,
  toDateOnly,
  todayInIstanbul,
} from "../utils/istanbul-date.js";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Doluluk hesabındaki mesai saatleri */
const WORK_START_HOUR = 8;
const WORK_END_HOUR = 18;

const USAGE_ORDER = { POOL: 0, FIXED: 1 } as const;

/* ---------- Tarih yardımcıları ---------- */

/** "2026-10-13" + 1 → "2026-10-14" */
function addDays(date: string, days: number): string {
  const base = new Date(`${date}T00:00:00Z`);
  return new Date(base.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Verilen günün haftasının pazartesisi */
function mondayOf(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 pazar … 6 cumartesi
  return addDays(date, weekday === 0 ? -6 : 1 - weekday);
}

function overlapMs(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function workWindow(date: string): [number, number] {
  const start = istanbulDayStart(date).getTime();
  return [start + WORK_START_HOUR * HOUR_MS, start + WORK_END_HOUR * HOUR_MS];
}

/* ---------- Dönüştürücüler ---------- */

function toSegment(
  record: UsageRecord,
  from: Date,
  to: Date,
  now: Date,
): UsageSegment {
  const start = record.startedAt.getTime();
  const end = record.endedAt?.getTime() ?? Infinity;
  const segFrom = Math.max(start, from.getTime());
  const segTo = Math.min(end, to.getTime());
  const usedUntil = Math.min(segTo, now.getTime());

  return {
    assignmentId: record.id,
    kind: record.kind,
    user: record.user,
    startedAt: record.startedAt.toISOString(),
    endedAt: record.endedAt?.toISOString() ?? null,
    from: new Date(segFrom).toISOString(),
    to: new Date(segTo).toISOString(),
    usedMinutes: Math.max(0, usedUntil - segFrom) / MINUTE_MS,
    isOngoing: start <= now.getTime() && end > now.getTime(),
    isPlanned: start > now.getTime(),
    endReason: record.endReason,
    endedBy: record.endedBy,
    owner: record.lentFrom?.user ?? null,
    // Rapor aralığında araçta bulunmuş ilave kişiler; çıkarılanlar çıkış saatiyle
    passengers: record.passengers
      .filter((p) => !p.removedAt || p.removedAt.getTime() > segFrom)
      .map((p) => ({ ...p.user, until: p.removedAt?.toISOString() ?? null })),
    note: record.note,
    description: null,
  };
}


type Person = { id: number; firstName: string; lastName: string };
/** İlave kişi; until doluysa o ana kadar araçtaydı, sonra çıkarıldı */
type Passenger = Person & { until?: string | null };

/** Atama → o güne ait ilave kişiler (sabit araç), çıkarılanlar çıkış saatiyle */
function groupDayPassengers(
  rows: { assignmentId: number; removedAt: Date | null; user: Person }[],
): Map<number, Passenger[]> {
  const map = new Map<number, Passenger[]>();
  for (const row of rows) {
    const list = map.get(row.assignmentId) ?? [];
    list.push({ ...row.user, until: row.removedAt?.toISOString() ?? null });
    map.set(row.assignmentId, list);
  }
  return map;
}

/**
 * Çıkış saati sadece kişinin o dönem içinde çıkarıldığı günde gösterilir:
 * 18'inde çıkarılan kişi 17'sinde bütün gün araçtaydı.
 */
function untilWithin(passengers: Passenger[], endMs: number): Passenger[] {
  return passengers.map((p) =>
    p.until && Date.parse(p.until) >= endMs ? { ...p, until: null } : p,
  );
}

/** Atamanın ilave kişilerine o güne ait olanları ekler (aynı kişi iki kez yazılmaz) */
function withDayPassengers(
  passengers: Passenger[],
  dayList: Passenger[] = [],
): Passenger[] {
  const known = new Set(passengers.map((p) => p.id));
  return [...passengers, ...dayList.filter((p) => !known.has(p.id))];
}

/** Personelin o gün girdiği günlük açıklamalar */
function describeDay(
  entries: { description: string }[],
): string | null {
  const descriptions = entries
    .map((entry) => entry.description.trim())
    .filter(Boolean);

  return descriptions.length > 0
    ? descriptions.join(" - ")
    : null;
}

/** Kişi → o gün sürücü ya da ilave kişi olarak bulunduğu araçlar */
function collectDayVehicles(
  usages: { vehicleId: number; userIds: number[] }[],
): Map<number, Set<number>> {
  const map = new Map<number, Set<number>>();
  for (const usage of usages) {
    for (const userId of usage.userIds) {
      const set = map.get(userId) ?? new Set<number>();
      set.add(usage.vehicleId);
      map.set(userId, set);
    }
  }
  return map;
}

/**
 * Satırın açıklaması: sürücünün bu araçla yazdıkları, ardından ilave kişilerin
 * bu araçla yazdıkları ("Ayşe Yılmaz: Tuzla ziyareti").
 *
 * Kayıt, yazıldığı araca göre ayrılır: kişi gün içinde iki araç kullandıysa
 * her araç kendi notlarını gösterir. Bağlı olduğu araç kişinin o günkü
 * araçlarından biri değilse (eski kayıt) not kişinin bütün satırlarında görünür.
 */
function describeWithPassengers(
  driverEntries: { vehicleId: number; description: string }[],
  passengers: Person[],
  entriesByUser: Map<number, { vehicleId: number; description: string }[]>,
  vehicleId: number,
  driverDayVehicles: Set<number> | undefined,
): string | null {
  const parts = [
    describeDay(
      driverEntries.filter(
        (entry) =>
          entry.vehicleId === vehicleId ||
          !driverDayVehicles?.has(entry.vehicleId),
      ),
    ),
  ];

  for (const person of passengers) {
    const text = describeDay(
      (entriesByUser.get(person.id) ?? []).filter(
        (entry) => entry.vehicleId === vehicleId,
      ),
    );
    if (text) parts.push(`${person.firstName} ${person.lastName}: ${text}`);
  }

  const result = parts.filter(Boolean).join(" - ");
  return result || null;
}

type OwnTransportRecord = Awaited<
  ReturnType<ReportRepository["findOwnTransportEntries"]>
>[number];

/** Kişinin o gün sürücü olduğu son şirket aracının plakası */
function assignedPlateOn(
  rows: VehicleUsageRow[],
  userId: number,
  date: string,
): string | null {
  const dayFrom = istanbulDayStart(date).getTime();
  const dayTo = istanbulDayStart(addDays(date, 1)).getTime();
  let latest: { plate: string; startedAt: string } | null = null;

  for (const row of rows) {
    for (const segment of row.segments) {
      if (
        segment.user.id === userId &&
        Date.parse(segment.from) < dayTo &&
        Date.parse(segment.to) > dayFrom &&
        (!latest || segment.startedAt > latest.startedAt)
      ) {
        latest = { plate: row.vehicle.plate, startedAt: segment.startedAt };
      }
    }
  }
  return latest?.plate ?? null;
}

/**
 * Şahsi araç / toplu taşıma kayıtlarını gün + kişi + ulaşım bazında toplar.
 * Kişinin o gün şirket aracı var ama onunla hiç kayıt girmemişse araç
 * "kullanılmadı" sayılır (Günlük görünüm ile aynı kural).
 */
function toOwnTransport(
  records: OwnTransportRecord[],
  rows: VehicleUsageRow[],
  usedCompanyVehicle: (date: string, userId: number) => boolean,
): OwnTransportItem[] {
  const groups = new Map<
    string,
    { item: OwnTransportItem; entries: { description: string }[] }
  >();

  for (const record of records) {
    if (record.transportMode === "COMPANY_VEHICLE") continue;
    const date = record.entryDate.toISOString().slice(0, 10);
    const plate =
      record.transportMode === "PERSONAL_VEHICLE" ? record.personalPlate : null;
    const key = [date, record.user.id, record.transportMode, plate].join("|");
    const group = groups.get(key) ?? {
      item: {
        date,
        user: record.user,
        mode: record.transportMode,
        plate,
        description: null,
        unusedPlate: usedCompanyVehicle(date, record.user.id)
          ? null
          : assignedPlateOn(rows, record.user.id, date),
      },
      entries: [],
    };
    group.entries.push(record);
    groups.set(key, group);
  }

  return [...groups.values()]
    .map(({ item, entries }) => ({ ...item, description: describeDay(entries) }))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        fullName(a.user).localeCompare(fullName(b.user), "tr"),
    );
}

function toCancelled(record: CancelledRecord): CancelledItem {
  return {
    assignmentId: record.id,
    kind: record.kind,
    vehicle: record.vehicle,
    user: record.user,
    startedAt: record.startedAt.toISOString(),
    endedAt: record.endedAt?.toISOString() ?? null,
    cancelledAt: record.cancelledAt?.toISOString() ?? "",
    cancelledBy: record.cancelledBy,
    reason: record.cancelReason,
  };
}

type EventSnapshot = {
  userId?: number;
  startedAt?: string;
  endedAt?: string | null;
  note?: string | null;
  endReason?: keyof typeof END_REASON_LABELS | null;
  cancelReason?: string | null;
};

function asSnapshot(value: unknown): EventSnapshot {
  return value && typeof value === "object" ? (value as EventSnapshot) : {};
}

function formatTime(value: string | null | undefined): string {
  return value ? formatIstanbulDateTime(new Date(value)) : "süresiz";
}

/** Geçmiş kaydını okunur bir cümleye çevirir */
function describeEvent(event: EventRecord): string {
  const before = asSnapshot(event.before);
  const after = asSnapshot(event.after);
  const { kind, resumedFromId, vehicle } = event.assignment;

  switch (event.type) {
    case "CREATED": {
      const range = `${formatTime(after.startedAt)} – ${formatTime(after.endedAt)}`;
      if (kind === "TEMPORARY") return `Geçici verildi (${range})`;
      if (resumedFromId)
        return `Araç sahibine geri dönüyor (${formatTime(after.startedAt)})`;
      if (vehicle.usageType === "FIXED")
        return `Kalıcı atandı (${formatTime(after.startedAt)} itibarıyla)`;
      return `Atandı (${range})`;
    }

    case "ENDED": {
      const reason = after.endReason
        ? END_REASON_LABELS[after.endReason]
        : "Bitirildi";
      return `${reason} (${formatTime(after.endedAt)})`;
    }

    case "CANCELLED":
      return after.cancelReason
        ? `İptal edildi: ${after.cancelReason}`
        : "İptal edildi";

    case "UPDATED": {
      const changes: string[] = [];

      if (before.userId !== after.userId) changes.push("kişi değişti");
      if (before.startedAt !== after.startedAt) {
        changes.push(
          `teslim ${formatTime(before.startedAt)} → ${formatTime(after.startedAt)}`,
        );
      }
      if (before.endedAt !== after.endedAt) {
        changes.push(
          `iade ${formatTime(before.endedAt)} → ${formatTime(after.endedAt)}`,
        );
      }
      if (before.note !== after.note) changes.push("not değişti");

      return changes.length
        ? `Düzenlendi: ${changes.join(", ")}`
        : "Düzenlendi";
    }
  }
}

/**
 * Sabit araçta sadece notu değişen atama kaydı. Aynı değişiklik not geçmişinden
 * "Yönetici notu değiştirildi" olarak geldiği için işlemler listesinde iki kez görünmesin.
 */
function isFixedNoteOnlyChange(event: EventRecord): boolean {
  if (event.type !== "UPDATED") return false;
  if (event.assignment.vehicle.usageType !== "FIXED") return false;
  const before = asSnapshot(event.before);
  const after = asSnapshot(event.after);
  return (
    (before.note ?? null) !== (after.note ?? null) &&
    before.userId === after.userId &&
    before.startedAt === after.startedAt &&
    before.endedAt === after.endedAt
  );
}

/** Not geçmişi penceresindeki bir kayıt */
export type NoteHistoryItem = {
  id: number;
  reportDate: string;
  at: string;
  action: NoteHistoryRecord["action"];
  note: string;
  isCurrent: boolean;
  actor: NoteHistoryRecord["actor"];
  assignment: {
    id: number;
    kind: NoteHistoryRecord["assignment"]["kind"];
    user: NoteHistoryRecord["assignment"]["user"];
    startedAt: string;
    endedAt: string | null;
  };
};

function toActivity(event: EventRecord): ActivityItem {
  return {
    id: event.id,
    at: event.createdAt.toISOString(),
    actor: event.actor,
    type: event.type,
    vehicle: {
      id: event.assignment.vehicle.id,
      plate: event.assignment.vehicle.plate,
      brandModel: event.assignment.vehicle.brandModel,
    },
    user: event.assignment.user,
    description: describeEvent(event),
  };
}

function toManagerNoteActivity(
  event: ManagerNoteEventRecord,
): ActivityItem {
  const actionLabel =
    event.action === "CREATED"
      ? "Yönetici notu eklendi"
      : event.action === "CLEARED"
        ? "Yönetici notu silindi"
        : "Yönetici notu değiştirildi";

  const reportDate = event.reportDate
    .toISOString()
    .slice(0, 10);

  return {
    // Atama olaylarının ID'leriyle çakışmaması için negatif ID.
    id: -event.id,
    at: event.createdAt.toISOString(),
    actor: event.actor,
    type: "UPDATED",
    vehicle: event.assignment.vehicle,
    user: event.assignment.user,
    description: `${actionLabel} (${reportDate} tarihli not)`,
  };
}

/* ---------- Servis ---------- */

export class ReportService {
  constructor(private readonly reportRepository: ReportRepository) { }

  async daily(date: string): Promise<DailyVehicleReport> {
    const from = istanbulDayStart(date);
    const to = istanbulDayStart(addDays(date, 1));
    const now = new Date();



    const [
      { rows, unused, cancellations, activity },
      entries,
      managerNotes,
      dayPassengerRows,
      ownTransportRecords,
    ] = await Promise.all([
      this.collect(from, to, [date], now),
      this.reportRepository.findEntries(toDateOnly(date)),
      this.reportRepository.findManagerNotes(toDateOnly(date)),
      this.reportRepository.findDayPassengers(toDateOnly(date)),
      this.reportRepository.findOwnTransportEntries(
        toDateOnly(date),
        toDateOnly(date),
      ),
    ]);
    const dayPassengers = groupDayPassengers(dayPassengerRows);

    // Her kullanım satırına kişinin o günkü kayıtlarını açıklama olarak ekle
    const entriesByUser = new Map<number, typeof entries>();
    for (const entry of entries) {
      const list = entriesByUser.get(entry.userId) ?? [];
      list.push(entry);
      entriesByUser.set(entry.userId, list);
    }

    const managerNotesByAssignment = new Map(
      managerNotes.map((item) => [item.assignmentId, item.note]),
    );

    // İlave kişiler: atamanınkiler + sabit araçta o güne ait olanlar
    for (const row of rows) {
      for (const segment of row.segments) {
        segment.passengers = untilWithin(
          withDayPassengers(
            segment.passengers,
            dayPassengers.get(segment.assignmentId),
          ),
          Date.parse(segment.to),
        );
      }
    }

    // Kişi → o gün bulunduğu araçlar (notları araca göre ayırmak için)
    const dayVehicles = collectDayVehicles(
      rows.flatMap((row) =>
        row.segments.map((segment) => ({
          vehicleId: row.vehicle.id,
          userIds: [segment.user.id, ...segment.passengers.map((p) => p.id)],
        })),
      ),
    );

    for (const row of rows) {
      for (const segment of row.segments) {
        // Personelin bu araçla yazdıkları + ilave kişilerin bu araçla yazdıkları
        segment.description = describeWithPassengers(
          entriesByUser.get(segment.user.id) ?? [],
          segment.passengers,
          entriesByUser,
          row.vehicle.id,
          dayVehicles.get(segment.user.id),
        );

        // Yöneticinin seçilen güne ait notu (sabit ve değişken araçta aynı)
        segment.note =
          managerNotesByAssignment.get(segment.assignmentId) ?? null;
      }
    }
    return {
      date,
      generatedAt: now.toISOString(),
      vehicles: rows,
      unusedVehicles: unused,
      ownTransport: toOwnTransport(ownTransportRecords, rows, (_, userId) =>
        entriesByUser.has(userId),
      ),
      cancellations,
      activity,
      totals: {
        vehicles: rows.length + unused.length,
        used: rows.length,
        unused: unused.length,
        cancellations: cancellations.length,
        changes: activity.length,
      },
    };
  }

  async updateManagerNote(
    actorId: number,
    assignmentId: number,
    date: string,
    note: string,
  ) {
    // Tarih ve atama kimliği kontrolü
    const validDate =
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) &&
      new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;

    if (
      !validDate ||
      !Number.isInteger(assignmentId) ||
      assignmentId <= 0
    ) {
      throw new AppError("Geçersiz tarih veya atama bilgisi.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "INVALID_MANAGER_NOTE_INPUT",
      });
    }

    // Geçmiş tarihler düzenlenemez
    if (date < todayInIstanbul()) {
      throw new AppError(
        "Geçmiş günlere ait yönetici notları düzenlenemez.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "MANAGER_NOTE_DATE_LOCKED",
        },
      );
    }

    // Not kontrolü
    if (typeof note !== "string" || note.length > 5000) {
      throw new AppError("Geçersiz yönetici notu.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "INVALID_MANAGER_NOTE",
      });
    }

    const normalizedNote = note.trim();

    // Atamanın seçilen günle örtüştüğünü doğrula
    const from = istanbulDayStart(date);
    const to = istanbulDayStart(addDays(date, 1));

    const assignments = await this.reportRepository.findUsage(from, to);

    const assignmentExists = assignments.some(
      (assignment) => assignment.id === assignmentId,
    );

    if (!assignmentExists) {
      throw new AppError(
        "Seçilen tarihte bu araca ait geçerli bir atama bulunamadı.",
        {
          statusCode: HTTP_STATUS.NOT_FOUND,
          code: "MANAGER_NOTE_ASSIGNMENT_NOT_FOUND",
        },
      );
    }

    // İşlem sırasında gün değişmişse geçmişe kayıt yapılmasını engelle
    if (date < todayInIstanbul()) {
      throw new AppError(
        "Gün değiştiği için geçmiş tarihin notu güncellenemez.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "MANAGER_NOTE_DATE_LOCKED",
        },
      );
    }

    // Not sadece seçilen güne yazılır (sabit ve değişken araçta aynı)
    return this.reportRepository.upsertManagerNote(
      assignmentId,
      toDateOnly(date),
      normalizedNote,
      actorId,
    );
  }

  /**
   * Aracın tüm yönetici notları, en yeni üstte.
   * Not güne bağlı: şu an süren atamanın bugünkü son notu "güncel".
   * Diğer günlerin notları ve biten atamaların notları geçmişte kalır.
   */
  async noteHistory(vehicleId: number): Promise<NoteHistoryItem[]> {
    if (!Number.isInteger(vehicleId) || vehicleId <= 0) {
      throw new AppError("Geçersiz araç bilgisi.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "INVALID_VEHICLE_ID",
      });
    }

    const now = new Date();
    const [vehicle, records] = await Promise.all([
      this.reportRepository.findVehicleWithActiveAssignments(vehicleId, now),
      this.reportRepository.findVehicleNoteHistory(vehicleId),
    ]);

    if (!vehicle) {
      throw new AppError("Araç bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "VEHICLE_NOT_FOUND",
      });
    }

    const today = todayInIstanbul();
    const activeIds = new Set(vehicle.assignments.map((a) => a.id));

    /** Her atama + gün için sadece en son kayıt geçerli */
    const seenDays = new Set<string>();

    return records.map((record) => {
      const reportDate = record.reportDate.toISOString().slice(0, 10);
      const hasNote = record.action !== "CLEARED" && !!record.newNote.trim();

      const key = `${record.assignmentId}|${reportDate}`;
      const isLatestOfDay = !seenDays.has(key);
      seenDays.add(key);
      const isCurrent =
        isLatestOfDay &&
        hasNote &&
        reportDate === today &&
        activeIds.has(record.assignmentId);

      return {
        id: record.id,
        reportDate,
        at: record.createdAt.toISOString(),
        action: record.action,
        note: record.newNote,
        isCurrent,
        actor: record.actor,
        assignment: {
          id: record.assignment.id,
          kind: record.assignment.kind,
          user: record.assignment.user,
          startedAt: record.assignment.startedAt.toISOString(),
          endedAt: record.assignment.endedAt?.toISOString() ?? null,
        },
      };
    });
  }

  async weekly(anyDay: string): Promise<WeeklyVehicleReport> {
    const start = mondayOf(anyDay);
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const from = istanbulDayStart(start);
    const to = istanbulDayStart(addDays(start, 7));
    const now = new Date();

    const [
      { rows, unused, cancellations, activity },
      entriesByDay,
      managerNotesByDay,
      dayPassengersByDay,
      ownTransportRecords,
    ] = await Promise.all([
      this.collect(from, to, days, now),
      Promise.all(
        days.map((day) => this.reportRepository.findEntries(toDateOnly(day))),
      ),
      Promise.all(
        days.map((day) => this.reportRepository.findManagerNotes(toDateOnly(day))),
      ),
      Promise.all(
        days.map((day) =>
          this.reportRepository.findDayPassengers(toDateOnly(day)),
        ),
      ),
      this.reportRepository.findOwnTransportEntries(
        toDateOnly(start),
        toDateOnly(addDays(start, 6)),
      ),
    ]);

    // Gün → atama → o güne ait ilave kişiler (sabit araç)
    const dayPassengersByDayAndAssignment = new Map(
      days.map(
        (day, index) =>
          [day, groupDayPassengers(dayPassengersByDay[index] ?? [])] as const,
      ),
    );

    // Gün → kişi → o gün girdiği kayıtlar (açıklama için)
    const entriesByDayAndUser = new Map(
      days.map((day, index) => {
        const byUser = new Map<number, (typeof entriesByDay)[number]>();
        for (const entry of entriesByDay[index] ?? []) {
          byUser.set(entry.userId, [
            ...(byUser.get(entry.userId) ?? []),
            entry,
          ]);
        }
        return [day, byUser] as const;
      }),
    );

    const managerNotesByDayAndAssignment = new Map(
      days.map((day, index) => [
        day,
        new Map(
          (managerNotesByDay[index] ?? []).map((item) => [
            item.assignmentId,
            item.note,
          ]),
        ),
      ] as const),
    );

    // Gün → kişi → o gün bulunduğu araçlar (notları araca göre ayırmak için)
    const dayVehiclesByDay = new Map(
      days.map((day) => {
        const dayFrom = istanbulDayStart(day).getTime();
        const dayTo = istanbulDayStart(addDays(day, 1)).getTime();
        return [
          day,
          collectDayVehicles(
            rows.flatMap((row) =>
              row.segments
                .filter(
                  (s) => Date.parse(s.from) < dayTo && Date.parse(s.to) > dayFrom,
                )
                .map((s) => ({
                  vehicleId: row.vehicle.id,
                  userIds: [
                    s.user.id,
                    ...withDayPassengers(
                      s.passengers,
                      dayPassengersByDayAndAssignment
                        .get(day)
                        ?.get(s.assignmentId),
                    ).map((p) => p.id),
                  ],
                })),
            ),
          ),
        ] as const;
      }),
    );

    const vehicles: WeeklyVehicleRow[] = rows.map((row) => ({
      ...row,
      days: days.map((day) => {
        const dayFrom = istanbulDayStart(day);
        const dayTo = istanbulDayStart(addDays(day, 1));
        const segments = row.segments
          .filter(
            (s) =>
              Date.parse(s.from) < dayTo.getTime() &&
              Date.parse(s.to) > dayFrom.getTime(),
          )
          .map((s) => {
            // İlave kişiler: atamanınkiler (o günden önce çıkarılanlar hariç)
            // + sabit araçta o güne ait olanlar
            const passengers = untilWithin(
              withDayPassengers(
                s.passengers.filter(
                  (p) => !p.until || Date.parse(p.until) > dayFrom.getTime(),
                ),
                dayPassengersByDayAndAssignment.get(day)?.get(s.assignmentId),
              ),
              Math.min(Date.parse(s.to), dayTo.getTime()),
            );
            const segFrom = Math.max(Date.parse(s.from), dayFrom.getTime());
            const segTo = Math.min(Date.parse(s.to), dayTo.getTime());
            const usedUntil = Math.min(segTo, now.getTime());
            return {
              ...s,
              from: new Date(segFrom).toISOString(),
              to: new Date(segTo).toISOString(),
              usedMinutes: Math.max(0, usedUntil - segFrom) / MINUTE_MS,

              // Personelin günlük açıklaması + ilave kişilerin bu araçla yazdıkları
              description: describeWithPassengers(
                entriesByDayAndUser.get(day)?.get(s.user.id) ?? [],
                passengers,
                entriesByDayAndUser.get(day) ?? new Map(),
                row.vehicle.id,
                dayVehiclesByDay.get(day)?.get(s.user.id),
              ),

              passengers,

              // O güne ait yönetici notu (sabit ve değişken araçta aynı)
              note:
                managerNotesByDayAndAssignment.get(day)?.get(s.assignmentId) ??
                null,
            };
          });

        return {
          date: day,
          segments,
          usedMinutes: segments.reduce((sum, s) => sum + s.usedMinutes, 0),
        };
      }),
    }));

    // Kişi bazında: değişken araçlardaki toplam kullanım ve kullandığı araçlar
    const people = new Map<number, WeeklyPersonRow>();
    for (const row of rows) {
      for (const segment of row.segments) {
        const entry = people.get(segment.user.id) ?? {
          user: segment.user,
          poolMinutes: 0,
          vehicles: [],
        };
        if (row.vehicle.usageType === "POOL")
          entry.poolMinutes += segment.usedMinutes;
        if (!entry.vehicles.includes(row.vehicle.plate))
          entry.vehicles.push(row.vehicle.plate);
        people.set(segment.user.id, entry);
      }
    }

    return {
      start,
      end: days[6],
      days,
      generatedAt: now.toISOString(),
      vehicles,
      people: [...people.values()].sort(
        (a, b) =>
          b.poolMinutes - a.poolMinutes ||
          fullName(a.user).localeCompare(fullName(b.user), "tr"),
      ),
      ownTransport: toOwnTransport(ownTransportRecords, rows, (day, userId) =>
        entriesByDayAndUser.get(day)?.has(userId) ?? false,
      ),
      cancellations,
      activity,
      totals: {
        vehicles: rows.length + unused.length,
        used: rows.length,
        cancellations: cancellations.length,
        changes: activity.length,
      },
    };
  }

  private async collect(from: Date, to: Date, days: string[], now: Date) {
    const [
      vehicles,
      usage,
      cancelled,
      events,
      managerNoteEvents,
    ] = await Promise.all([
      this.reportRepository.findVehicles(),
      this.reportRepository.findUsage(from, to),
      this.reportRepository.findCancelled(from, to),
      this.reportRepository.findEvents(from, to),
      this.reportRepository.findManagerNoteEvents(from, to),
    ]);

    // Doluluk oranının paydası: aralıkta şu ana kadar geçmiş mesai süresi
    const elapsedWorkMs = days.reduce((sum, day) => {
      const [workStart, workEnd] = workWindow(day);
      return sum + overlapMs(workStart, workEnd, -Infinity, now.getTime());
    }, 0);

    const rows: VehicleUsageRow[] = [];
    const unused: ReportVehicle[] = [];

    for (const vehicle of vehicles) {
      const segments = usage
        .filter((record) => record.vehicleId === vehicle.id)
        .map((record) => toSegment(record, from, to, now))
        // Bir dakikadan kısa dönemler (aynı anda açılıp kapanan kayıtlar) rapora girmez
        .filter(
          (segment) =>
            Date.parse(segment.to) - Date.parse(segment.from) >= MINUTE_MS,
        );

      if (segments.length === 0) {
        if (vehicle.isActive) unused.push(vehicle);
        continue;
      }

      const usedMinutes = segments.reduce((sum, s) => sum + s.usedMinutes, 0);

      const workMs = segments.reduce((sum, s) => {
        const segFrom = Date.parse(s.from);
        const segUntil = Math.min(Date.parse(s.to), now.getTime());
        return (
          sum +
          days.reduce((daySum, day) => {
            const [workStart, workEnd] = workWindow(day);
            return daySum + overlapMs(segFrom, segUntil, workStart, workEnd);
          }, 0)
        );
      }, 0);

      rows.push({
        vehicle,
        segments,
        usedMinutes,
        workMinutes: workMs / MINUTE_MS,
        utilization:
          vehicle.usageType === "POOL" && elapsedWorkMs > 0
            ? Math.min(1, workMs / elapsedWorkMs)
            : null,
      });
    }

    const byUsageThenPlate = (a: ReportVehicle, b: ReportVehicle) =>
      (a.usageType ? USAGE_ORDER[a.usageType] : 99) -
      (b.usageType ? USAGE_ORDER[b.usageType] : 99) ||
      a.plate.localeCompare(b.plate, "tr");

    rows.sort((a, b) => byUsageThenPlate(a.vehicle, b.vehicle));
    unused.sort(byUsageThenPlate);

    const activity = [
      ...events
        .filter((event) => !isFixedNoteOnlyChange(event))
        .map(toActivity),
      ...managerNoteEvents.map(toManagerNoteActivity),
    ].sort(
      (a, b) =>
        new Date(a.at).getTime() - new Date(b.at).getTime(),
    );

    return {
      rows,
      unused,
      cancellations: cancelled.map(toCancelled),
      activity,
    };
  }
}