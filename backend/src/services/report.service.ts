import type {
  CancelledRecord,
  EventRecord,
  ReportRepository,
  UsageRecord,
} from "../repositories/report.repository.js";
import type {
  ActivityItem,
  CancelledItem,
  DailyVehicleReport,
  ReportVehicle,
  UsageSegment,
  VehicleUsageRow,
  WeeklyPersonRow,
  WeeklyVehicleReport,
  WeeklyVehicleRow,
} from "../types/report.js";
import { END_REASON_LABELS, fullName } from "../utils/assignment-labels.js";
import {
  formatIstanbulDateTime,
  istanbulDayStart,
  toDateOnly,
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
    note: record.note,
    description: null,
  };
}

/**
 * Açıklama (bölge): kişinin o gün girdiği "Yapılan" kayıtları,
 * yoksa "Planlanan" kayıtları, o da yoksa atama notu.
 */
function describeDay(
  entries: { type: "DONE" | "PLANNED"; description: string }[],
  note: string | null,
): string | null {
  const pick = (type: "DONE" | "PLANNED") =>
    entries.filter((e) => e.type === type).map((e) => e.description.trim());

  const done = pick("DONE");
  if (done.length) return done.join(" - ");

  const planned = pick("PLANNED");
  if (planned.length) return planned.join(" - ");

  return note;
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

/* ---------- Servis ---------- */

export class ReportService {
  constructor(private readonly reportRepository: ReportRepository) {}

  async daily(date: string): Promise<DailyVehicleReport> {
    const from = istanbulDayStart(date);
    const to = istanbulDayStart(addDays(date, 1));
    const now = new Date();

    const [{ rows, unused, cancellations, activity }, entries] =
      await Promise.all([
        this.collect(from, to, [date], now),
        this.reportRepository.findEntries(toDateOnly(date)),
      ]);

    // Her kullanım satırına kişinin o günkü kayıtlarını açıklama olarak ekle
    const entriesByUser = new Map<number, typeof entries>();
    for (const entry of entries) {
      const list = entriesByUser.get(entry.userId) ?? [];
      list.push(entry);
      entriesByUser.set(entry.userId, list);
    }

    for (const row of rows) {
      for (const segment of row.segments) {
        segment.description = describeDay(
          entriesByUser.get(segment.user.id) ?? [],
          segment.note,
        );
      }
    }

    return {
      date,
      generatedAt: now.toISOString(),
      vehicles: rows,
      unusedVehicles: unused,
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

  async weekly(anyDay: string): Promise<WeeklyVehicleReport> {
    const start = mondayOf(anyDay);
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const from = istanbulDayStart(start);
    const to = istanbulDayStart(addDays(start, 7));
    const now = new Date();

    const [{ rows, unused, cancellations, activity }, entriesByDay] =
      await Promise.all([
        this.collect(from, to, days, now),
        Promise.all(
          days.map((day) => this.reportRepository.findEntries(toDateOnly(day))),
        ),
      ]);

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
            const segFrom = Math.max(Date.parse(s.from), dayFrom.getTime());
            const segTo = Math.min(Date.parse(s.to), dayTo.getTime());
            const usedUntil = Math.min(segTo, now.getTime());
            return {
              ...s,
              from: new Date(segFrom).toISOString(),
              to: new Date(segTo).toISOString(),
              usedMinutes: Math.max(0, usedUntil - segFrom) / MINUTE_MS,
              // Kişinin o gün girdiği kayıtlar, yoksa atama notu
              description: describeDay(
                entriesByDayAndUser.get(day)?.get(s.user.id) ?? [],
                s.note,
              ),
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
    const [vehicles, usage, cancelled, events] = await Promise.all([
      this.reportRepository.findVehicles(),
      this.reportRepository.findUsage(from, to),
      this.reportRepository.findCancelled(from, to),
      this.reportRepository.findEvents(from, to),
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

    return {
      rows,
      unused,
      cancellations: cancelled.map(toCancelled),
      activity: events.map(toActivity),
    };
  }
}
