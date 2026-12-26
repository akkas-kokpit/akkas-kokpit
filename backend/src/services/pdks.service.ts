
import { AppError } from "../errors/app-error.js";
import { PdksRepository } from "../repositories/pdks.repository.js";

import { prisma } from "../config/env.js";
import { activeAreas } from "./pdks-locations.service.js";
import { LEAVE_HOLIDAYS } from "../constants/leave-holidays.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { SpecialDayRule } from "../utils/shift-history.js";

type PdksEvent = {
  id: number;
  type: "CLOCK_IN" | "BREAK_START" | "BREAK_END" | "CLOCK_OUT";
  occurredAt: Date;
};

type PdksSession = {
  id: number;
  userId: number;
  startedAt: Date;
  endedAt: Date | null;
  status: "ACTIVE" | "COMPLETED";
  /** Uzaktan mesaide planlı molalar (öğle arası, 5 dk'lık molalar) düşülmez */
  isRemote?: boolean;
  events: PdksEvent[];
};

/** Gün içindeki dakika aralıkları [başlangıç, bitiş) */
export type BreakRanges = ReadonlyArray<readonly [number, number]>;

export const SCHEDULED_BREAKS = [
  [10 * 60, 10 * 60 + 5],
  [11 * 60, 11 * 60 + 5],
  [12 * 60 + 20, 13 * 60],
  [14 * 60 + 30, 14 * 60 + 35],
  [16 * 60, 16 * 60 + 5],
  [17 * 60 + 30, 17 * 60 + 35],
] as const satisfies BreakRanges;
export const DAILY_TARGET_MINUTES = 9 * 60 + 45 -
  SCHEDULED_BREAKS.reduce((total, [start, end]) => total + end - start, 0);

/** Kişiye mesai girilmemişse kullanılan genel mesai: 08.45–18.30 */
export const DEFAULT_WORKDAY_START = 8 * 60 + 45;
export const DEFAULT_WORKDAY_END = 18 * 60 + 30;

/** Mesai başlangıcından bu kadar dakika sonrasına kadar giriş geç sayılmaz */
export const LATE_TOLERANCE_MINUTES = 5;

const DAY_MS = 24 * 60 * 60 * 1000;
const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;

export function getIstanbulDate(date: Date): string {
  return new Date(date.getTime() + ISTANBUL_OFFSET_MS)
    .toISOString()
    .slice(0, 10);
}

export function getDayRange(date: string) {
  const start = new Date(`${date}T00:00:00+03:00`);

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(start.getTime()) ||
    getIstanbulDate(start) !== date
  ) {
    throw new AppError("Geçersiz tarih.", {
      statusCode: 400,
      code: "INVALID_DATE",
    });
  }

  return {
    start,
    end: new Date(start.getTime() + DAY_MS),
  };
}

/** Kişi kartı > İş bilgileri > Mesai / vardiya bilgisi */
export type PdksShiftSource = {
  shiftName: string | null;
  shiftStartTime: string | null;
  shiftEndTime: string | null;
  shiftDailyMinutes: number | null;
  /** ÇSYS > Özel Çalışma Günleri: o güne özel saat ve mola (varsa mesainin yerine geçer) */
  special?: SpecialDayRule | null;
} | null | undefined;

export type PdksShift = {
  name: string | null;
  startTime: string | null;
  endTime: string | null;
  /** Gün içindeki dakika; null = başlangıç sınırı yok */
  startMinutes: number | null;
  windowStart: number;
  windowEnd: number;
  dailyTargetMinutes: number;
  /** O gün otomatik düşülen planlı molalar */
  breaks: BreakRanges;
  /** Özel çalışma günü: o gün tatil olsa da iş günü sayılır */
  special: { id: number; note: string | null } | null;
};

function parseShiftTime(value: string | null | undefined): number | null {
  if (!value || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function scheduledBreakMinutesBetween(from: number, to: number, breaks: BreakRanges = SCHEDULED_BREAKS) {
  return breaks.reduce(
    (total, [start, end]) => total + Math.max(0, Math.min(to, end) - Math.max(from, start)),
    0,
  );
}

const formatShiftTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Özel çalışma gününün molaları */
export function specialDayBreaks(special: Pick<SpecialDayRule, "breakMode" | "breakStart" | "breakEnd">): BreakRanges {
  if (special.breakMode === "NORMAL") return SCHEDULED_BREAKS;
  if (special.breakMode === "CUSTOM") {
    const from = parseShiftTime(special.breakStart);
    const to = parseShiftTime(special.breakEnd);
    return from !== null && to !== null && from < to ? [[from, to]] : [];
  }
  return [];
}

export function resolveShift(source: PdksShiftSource): PdksShift {
  const special = source?.special;
  const specialStart = parseShiftTime(special?.startTime);
  const specialEnd = parseShiftTime(special?.endTime);
  if (special && specialStart !== null && specialEnd !== null && specialEnd > specialStart) {
    // O güne özel çalışma: saat, mola ve hedef bu kayıttan
    const breaks = specialDayBreaks(special);
    return {
      name: special.note?.trim() || "Özel çalışma günü",
      startTime: formatShiftTime(specialStart),
      endTime: formatShiftTime(specialEnd),
      startMinutes: specialStart,
      windowStart: specialStart,
      windowEnd: specialEnd,
      dailyTargetMinutes: specialEnd - specialStart - scheduledBreakMinutesBetween(specialStart, specialEnd, breaks),
      breaks,
      special: { id: special.id, note: special.note },
    };
  }

  const ownStart = parseShiftTime(source?.shiftStartTime);
  let ownEnd = parseShiftTime(source?.shiftEndTime);
  if (ownStart !== null && ownEnd !== null && ownEnd <= ownStart) ownEnd = null;

  // Mesai giriş/çıkış girilmemişse genel mesai: 08.45–18.30 (günlük net, molalar düşülerek).
  // Sadece başlangıç girildiyse süre genel mesainin günlük net süresi kadardır.
  // Herkes için başlangıçtan önceki QR girişi çalışmaya sayılmaz.
  const usesDefault = ownStart === null && ownEnd === null;
  const startMinutes = ownStart ?? (usesDefault ? DEFAULT_WORKDAY_START : null);
  const endMinutes = ownEnd ?? (usesDefault ? DEFAULT_WORKDAY_END : null);

  const windowStart = startMinutes ?? DEFAULT_WORKDAY_START;
  const windowEnd = endMinutes ??
    (startMinutes !== null ? startMinutes + (DEFAULT_WORKDAY_END - DEFAULT_WORKDAY_START) : DEFAULT_WORKDAY_END);

  // Günlük hedef: elle girildiyse o; yoksa saatlerden (planlı molalar düşülerek); yoksa genel hedef
  const dailyTargetMinutes = source?.shiftDailyMinutes ??
    (startMinutes !== null && endMinutes !== null
      ? endMinutes - startMinutes - scheduledBreakMinutesBetween(startMinutes, endMinutes)
      : DEFAULT_WORKDAY_END - DEFAULT_WORKDAY_START -
        scheduledBreakMinutesBetween(DEFAULT_WORKDAY_START, DEFAULT_WORKDAY_END));

  return {
    name: source?.shiftName ?? null,
    startTime: startMinutes !== null ? formatShiftTime(startMinutes) : null,
    endTime: endMinutes !== null ? formatShiftTime(endMinutes) : null,
    startMinutes,
    windowStart,
    windowEnd: Math.min(windowEnd, 24 * 60),
    dailyTargetMinutes,
    breaks: SCHEDULED_BREAKS,
    special: null,
  };
}

/**
 * O gün çalışma süresinin sayılmaya başladığı an.
 * Mesai başlangıcından önce QR okutulsa bile o süre çalışmaya sayılmaz.
 */
export function countingStartOn(date: string, shift: PdksShift): Date {
  const { start } = getDayRange(date);
  return shift.startMinutes === null
    ? start
    : new Date(start.getTime() + shift.startMinutes * 60_000);
}

type LeaveSlot = { period: string; startTime: string | null; endTime: string | null };

/** Geç kalma hafta sonu ve tam gün resmi tatilde aranmaz */
export function isLateCheckDay(date: string): boolean {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const holiday = LEAVE_HOLIDAYS.get(date);
  return weekday !== 0 && weekday !== 6 && !(holiday && !holiday.half);
}

function leaveCoversMinute(leaves: LeaveSlot[], minute: number): boolean {
  return leaves.some((leave) => {
    if (leave.period === "FULL_DAY") return true;
    if (leave.period === "MORNING") return minute < 780;
    if (leave.period === "AFTERNOON") return minute >= 780;
    const from = parseShiftTime(leave.startTime);
    const to = leave.endTime === "24:00" ? 1440 : parseShiftTime(leave.endTime);
    return from !== null && to !== null && minute >= from && minute < to;
  });
}

/** Onaylı izinler düşülmüş günlük net hedef (dk); her mesai dakikası en fazla bir kez sayılır */
export function leaveAdjustedTargetMinutes(shift: PdksShift, leaves: LeaveSlot[]): number {
  const ranges: Array<[number, number]> = [];
  for (const leave of leaves) {
    if (leave.period === "FULL_DAY") ranges.push([0, 1440]);
    if (leave.period === "MORNING") ranges.push([0, 780]);
    if (leave.period === "AFTERNOON") ranges.push([780, 1440]);
    if (leave.period === "HOURS") {
      const from = parseShiftTime(leave.startTime);
      const to = leave.endTime === "24:00" ? 1440 : parseShiftTime(leave.endTime);
      if (from !== null && to !== null && from < to) ranges.push([from, to]);
    }
  }
  let leaveMinutes = 0;
  for (let minute = shift.windowStart; minute < shift.windowEnd; minute++) {
    const covered = ranges.some(([from, to]) => minute >= from && minute < to);
    const isBreak = shift.breaks.some(([from, to]) => minute >= from && minute < to);
    if (covered && !isBreak) leaveMinutes++;
  }
  return Math.max(0, shift.dailyTargetMinutes - leaveMinutes);
}

/**
 * İlk giriş, mesai başlangıcı + toleranstan sonraysa kaç dakika geç kalındığı; değilse 0.
 * Mesai başlangıcını kapsayan onaylı izinde geç sayılmaz.
 */
export function lateMinutesFor(
  date: string,
  shift: PdksShift,
  firstClockIn: Date | null | undefined,
  leaves: LeaveSlot[],
): number {
  // Özel çalışma gününde (ör. cumartesi mesaisi) geç kalma o günün saatine göre aranır
  if (!firstClockIn || shift.startMinutes === null || !(shift.special || isLateCheckDay(date))) return 0;
  if (leaveCoversMinute(leaves, shift.startMinutes)) return 0;
  const minutes = Math.floor((firstClockIn.getTime() - countingStartOn(date, shift).getTime()) / 60_000);
  return minutes > LATE_TOLERANCE_MINUTES ? minutes : 0;
}

function scheduledBreakMilliseconds(start: number, end: number, breaks: BreakRanges = SCHEDULED_BREAKS): number {
  const elapsedScheduledBreak = (timestamp: number) => {
    const local = timestamp + ISTANBUL_OFFSET_MS;
    const day = Math.floor(local / DAY_MS);
    const time = local - day * DAY_MS;
    return breaks.reduce((total, [start, end]) => {
      const startMs = start * 60_000;
      const endMs = end * 60_000;
      return total + day * (endMs - startMs) +
        Math.max(0, Math.min(time, endMs) - startMs);
    }, 0);
  };

  return end > start ? elapsedScheduledBreak(end) - elapsedScheduledBreak(start) : 0;
}

function getLastEvent(session: PdksSession) {
  return [...session.events].sort(
    (a, b) =>
      a.occurredAt.getTime() - b.occurredAt.getTime() ||
      a.id - b.id,
  ).at(-1);
}

export function calculateSession(
  session: PdksSession,
  now: Date,
  rangeStart?: Date,
  rangeEnd?: Date,
  /** O günün planlı molaları (özel çalışma gününde farklı olabilir) */
  breaks: BreakRanges = SCHEDULED_BREAKS,
) {
  const start = Math.max(session.startedAt.getTime(), rangeStart?.getTime() ?? -Infinity);
  const end = Math.min(
    (session.endedAt ?? now).getTime(),
    rangeEnd?.getTime() ?? Infinity,
  );
  const grossSeconds = Math.max(0, Math.floor((end - start) / 1000));

  // Uzaktan mesaide planlı molalar otomatik düşülmez; sadece elle başlatılan mola sayılır
  const scheduled = session.isRemote
    ? () => 0
    : (from: number, to: number) => scheduledBreakMilliseconds(from, to, breaks);

  let breakMilliseconds = scheduled(start, end);
  let breakStart: Date | null = null;

  function addManualBreak(from: Date, to: Date) {
    const breakFrom = Math.max(start, from.getTime());
    const breakTo = Math.min(end, to.getTime());
    if (breakTo > breakFrom) {
      breakMilliseconds += breakTo - breakFrom - scheduled(breakFrom, breakTo);
    }
  }

  const events = [...session.events].sort(
    (a, b) =>
      a.occurredAt.getTime() - b.occurredAt.getTime() ||
      a.id - b.id,
  );

  for (const event of events) {
    if (event.type === "BREAK_START") {
      if (!breakStart) {
        breakStart = event.occurredAt;
      }
    }

    if (event.type === "BREAK_END" && breakStart) {
      addManualBreak(breakStart, event.occurredAt);

      breakStart = null;
    }
  }

  if (breakStart) {
    addManualBreak(breakStart, new Date(end));
  }

  const netSeconds = Math.max(0, Math.floor((end - start - breakMilliseconds) / 1000));
  const breakSeconds = grossSeconds - netSeconds;

  return {
    grossSeconds,
    breakSeconds,
    netSeconds,
  };
}

const PRESENCE_WINDOW_MS = 60 * 1000;

function getPresence(
  session: { presenceRequestedAt: Date | null; presenceConfirmedAt: Date | null },
  now: Date,
) {
  const { presenceRequestedAt: requestedAt, presenceConfirmedAt: confirmedAt } = session;
  if (!requestedAt) return null;

  const expiresAt = new Date(requestedAt.getTime() + PRESENCE_WINDOW_MS);
  const status = confirmedAt && confirmedAt >= requestedAt
    ? "CONFIRMED"
    : now >= expiresAt
      ? "MISSED"
      : "PENDING";

  return { requestedAt, expiresAt, confirmedAt, status };
}

export class PdksService {
  constructor(
    private readonly repository: PdksRepository,
  ) {}

  private overtimeRequired() {
    return new AppError("Günlük mesai tamamlandı. Devam etmek için ek mesai onayı gerekli.", {
      statusCode: 409,
      code: "PDKS_OVERTIME_REQUIRED",
    });
  }

  private async dailyNetSeconds(userId: number, now: Date, tx: Prisma.TransactionClient, shift: PdksShift) {
    const date = getIstanbulDate(now);
    const { end } = getDayRange(date);
    const start = countingStartOn(date, shift);
    const sessions = await tx.pdksWorkSession.findMany({
      where: {
        userId,
        startedAt: { lt: end },
        OR: [{ endedAt: null }, { endedAt: { gt: start } }],
        overtimeRequest: { is: null },
      },
      include: { events: true },
    });
    return sessions.reduce((total, session) => total + calculateSession(session, now, start, end, shift.breaks).netSeconds, 0);
  }

  private assertClockInAllowed(now: Date) {
    if (this.sessionCutoff({ startedAt: now }, now)) {
      throw this.workdayClosed();
    }
  }

  private workdayClosed() {
    return new AppError("Mesai günü saat 21.00’de sona erdi.", {
      statusCode: 409,
      code: "PDKS_WORKDAY_CLOSED",
    });
  }

  private sessionCutoff(session: Pick<PdksSession, "startedAt">, now: Date) {
    const { start } = getDayRange(getIstanbulDate(session.startedAt));
    // Eski kayıtlarda kapanış saati oturum başlangıcından önce olamaz.
    const cutoff = new Date(Math.max(start.getTime() + 21 * 60 * 60_000, session.startedAt.getTime()));
    return now >= cutoff ? cutoff : null;
  }

  private async completeAutomatically(session: PdksSession, cutoff: Date, tx: Prisma.TransactionClient) {
    const completed = await this.repository.completeSession(session.id, cutoff, tx);
    await tx.pdksWorkSession.update({
      where: { id: session.id },
      data: { endedAutomatically: true },
    });
    return { ...completed, endedAutomatically: true };
  }

  private async closeFinishedSession(userId: number, now: Date) {
    await this.repository.withUserLock(userId, async (tx) => {
      const session = await this.repository.findActiveSession(userId, tx);
      if (!session) return;
      const cutoff = this.sessionCutoff(session, now);
      if (cutoff) await this.completeAutomatically(session, cutoff, tx);
    });
  }

  async closeFinishedSessions() {
    const now = new Date();
    const { start } = getDayRange(getIstanbulDate(now));
    const startedBefore = now.getTime() >= start.getTime() + 21 * 60 * 60_000 ? now : start;
    const sessions = await prisma.pdksWorkSession.findMany({
      where: { status: "ACTIVE", endedAt: null, startedAt: { lt: startedBefore } },
      select: { userId: true },
    });
    for (const { userId } of sessions) {
      try {
        await this.closeFinishedSession(userId, now);
      } catch (error) {
        console.error("ÇSYS mesai oturumu kapatılamadı", { userId, error });
      }
    }
  }

  async getOvertime(userId: number) {
    const date = getIstanbulDate(new Date());
    const mine = await prisma.pdksOvertimeRequest.findUnique({
      where: { userId_date: { userId, date } },
    });
    return { mine, pending: [] };
  }

  async listOvertimeRequests(managerId: number) {
    return prisma.pdksOvertimeRequest.findMany({
      where: {
        date: getIstanbulDate(new Date()),
        status: "PENDING",
        userId: { not: managerId },
        user: { teamMemberships: { some: { team: { managerId } } } },
      },
      include: { user: { select: { firstName: true, lastName: true } } },
      orderBy: { createdAt: "asc" },
    });
  }

  async requestOvertime(userId: number, reason: unknown) {
    if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) {
      throw new AppError("Ek mesai gerekçesi 1 ile 500 karakter arasında olmalıdır.", { statusCode: 400, code: "PDKS_OVERTIME_INVALID_REASON" });
    }
    const text = reason.trim();
    await this.closeFinishedSession(userId, new Date());
    return this.repository.withUserLock(userId, async (tx) => {
      const now = new Date();
      const date = getIstanbulDate(now);
      const existing = await tx.pdksOvertimeRequest.findUnique({ where: { userId_date: { userId, date } } });
      if (existing) return existing;
      const shift = resolveShift(await this.repository.findShift(userId, date, tx));
      if (await this.dailyNetSeconds(userId, now, tx, shift) < shift.dailyTargetMinutes * 60) {
        throw new AppError("Ek mesai talebi için günlük hedefi tamamlayın.", { statusCode: 409, code: "PDKS_OVERTIME_TARGET_INCOMPLETE" });
      }
      const hasManager = await tx.teamMember.findFirst({
        where: { userId, team: { managerId: { not: userId }, manager: { isActive: true } } },
        select: { teamId: true },
      });
      if (!hasManager) {
        throw new AppError("Ek mesaiyi onaylayacak aktif ekip yöneticisi bulunamadı.", { statusCode: 409, code: "PDKS_OVERTIME_MANAGER_MISSING" });
      }
      return tx.pdksOvertimeRequest.create({ data: { userId, date, reason: text } });
    });
  }

  async decideOvertime(managerId: number, id: number, approved: unknown) {
    if (!Number.isSafeInteger(id) || id < 1 || typeof approved !== "boolean") {
      throw new AppError("Ek mesai kararı geçersiz.", { statusCode: 400, code: "PDKS_OVERTIME_INVALID_DECISION" });
    }
    const now = new Date();
    const result = await prisma.pdksOvertimeRequest.updateMany({
      where: {
        id, date: getIstanbulDate(now), status: "PENDING", userId: { not: managerId },
        user: { teamMemberships: { some: { team: { managerId } } } },
      },
      data: { status: approved ? "APPROVED" : "REJECTED", decidedById: managerId, decidedAt: now },
    });
    if (!result.count) {
      throw new AppError("İşlem yapılabilecek ek mesai talebi bulunamadı.", { statusCode: 404, code: "PDKS_OVERTIME_REQUEST_NOT_FOUND" });
    }
  }

  async startOvertime(userId: number, body?: unknown) {
    await this.closeFinishedSession(userId, new Date());
    return this.repository.withUserLock(userId, async (tx) => {
      const now = new Date();
      this.assertClockInAllowed(now);
      const date = getIstanbulDate(now);
      const request = await tx.pdksOvertimeRequest.findUnique({ where: { userId_date: { userId, date } } });
      if (request?.status !== "APPROVED") throw this.overtimeRequired();
      const active = await this.repository.findActiveSession(userId, tx);
      if (active && request.sessionId === active.id) return active;
      if (active || request.sessionId !== null) {
        throw new AppError("Bu ek mesai yeniden başlatılamıyor.", { statusCode: 409, code: "PDKS_OVERTIME_ALREADY_USED" });
      }
      const session = await this.repository.createSession(userId, now, tx, undefined, true);
      await tx.pdksOvertimeRequest.update({
        where: { id: request.id },
        data: { sessionId: session.id },
      });
      return session;
    });
  }

  async scanQr(userId: number, body: unknown) {
    const input = body as Record<string, unknown> | undefined;
    const qrCode = input?.qrCode;
    const expectedSessionId = input?.expectedSessionId;
    const latitude = input?.latitude;
    const longitude = input?.longitude;

    const validCoordinate = (value: unknown, max: number): value is number =>
      typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= max;

    const hasCoordinates =
      validCoordinate(latitude, 90) && validCoordinate(longitude, 180);

    if (
      typeof qrCode !== "string" ||
      qrCode.length === 0 ||
      (expectedSessionId !== null &&
        (typeof expectedSessionId !== "number" ||
          !Number.isSafeInteger(expectedSessionId) ||
          expectedSessionId < 1)) ||
      (!hasCoordinates && (latitude !== undefined || longitude !== undefined))
    ) {
      throw new AppError("QR okutma bilgileri geçersiz.", {
        statusCode: 400,
        code: "PDKS_INVALID_QR_INPUT",
      });
    }

    // QR kodları sabit (sunucu .env); geçerli konumlar Hesap Yönetimi > QR Lokasyonları'ndan
    const companyCode = process.env.PDKS_QR_CODE?.trim();
    const exitCode = process.env.PDKS_QR_OUT_CODE?.trim();
    const { areas } = await activeAreas();

    if (!companyCode || !exitCode || companyCode === exitCode || areas.length === 0) {
      throw new AppError("PDKS QR ayarları eksik veya geçersiz.", {
        statusCode: 503,
        code: "PDKS_QR_NOT_CONFIGURED",
      });
    }

    const action =
      qrCode === companyCode
        ? "CLOCK_IN"
        : qrCode === exitCode
          ? "CLOCK_OUT"
          : null;

    if (!action) {
      throw new AppError("Geçersiz PDKS QR kodu.", {
        statusCode: 400,
        code: "PDKS_INVALID_QR_CODE",
      });
    }

    console.info("[PDKS QR]", {
      koordinatGeldi: hasCoordinates,
      dogrulukMetre: input?.accuracy,
    });

    if (!hasCoordinates) {
      throw new AppError("Konum alınamadı. Konum iznini açıp tekrar deneyin.", {
        statusCode: 400,
        code: "PDKS_LOCATION_REQUIRED",
      });
    }

    const radians = (degrees: number) => (degrees * Math.PI) / 180;
    const distanceTo = (targetLatitude: number, targetLongitude: number) => {
      const latitudeDifference = radians(latitude - targetLatitude);
      const longitudeDifference = radians(longitude - targetLongitude);
      const a =
        Math.sin(latitudeDifference / 2) ** 2 +
        Math.cos(radians(targetLatitude)) *
          Math.cos(radians(latitude)) *
          Math.sin(longitudeDifference / 2) ** 2;
      return 2 * 6_371_000 * Math.asin(Math.sqrt(Math.min(1, a)));
    };

    // Aktif lokasyonlardan herhangi birinin yarıçapı içinde olmak yeterli
    const inside = areas.some((area) => distanceTo(area.latitude, area.longitude) <= area.radiusMeters);
    if (!inside) {
      throw new AppError("Ofis dışındasınız.", {
        statusCode: 403,
        code: "PDKS_OUTSIDE_OFFICE",
      });
    }

    const locationStatus = "INSIDE";

    return this.repository.withUserLock(userId, async (tx) => {
      const active = await this.repository.findActiveSession(userId, tx);

      if ((active?.id ?? null) !== expectedSessionId) {
        throw new AppError("Mesai durumu değişti. Ekranı yenileyip tekrar okutun.", {
          statusCode: 409,
          code: "PDKS_QR_SESSION_CHANGED",
        });
      }

      if (action === "CLOCK_IN" && active) {
  throw new AppError("Zaten aktif bir mesainiz var.", {
    statusCode: 409,
    code: "PDKS_ALREADY_ACTIVE",
  });
}

if (action === "CLOCK_OUT" && !active) {
  throw new AppError("Çıkış için aktif mesai bulunamadı.", {
    statusCode: 409,
    code: "PDKS_NO_ACTIVE_SESSION",
  });
}

      const now = new Date();
      const cutoff = active && this.sessionCutoff(active, now);
      if (active && cutoff) {
        const session = await this.completeAutomatically(active, cutoff, tx);
        return { action, locationStatus, warning: "Mesai saat 21.00’de otomatik sonlandırıldı.", session };
      }

      if (active && getLastEvent(active)?.type === "BREAK_START") {
        throw new AppError("Mesaiyi bitirmeden önce moladan dönmelisiniz.", {
          statusCode: 409,
          code: "PDKS_BREAK_ACTIVE",
        });
      }

      if (action === "CLOCK_IN") this.assertClockInAllowed(now);
      const session = active
        // Konum yalnızca QR'ın ofiste okutulduğunu doğrulamak için kullanılır; koordinat kaydedilmez
        ? await this.repository.completeSession(active.id, now, tx, locationStatus)
        : await this.repository.createSession(userId, now, tx, locationStatus, false);

      return { action, locationStatus, warning: null, session };
    });
  }


  // Mesai başlat
  async clockIn(userId: number, body?: unknown) {
    return this.repository.withUserLock(userId, async (tx) => {
      const active = await this.repository.findActiveSession(
        userId,
        tx,
      );

      if (active) {
        throw new AppError("Zaten aktif bir mesainiz var.", {
          statusCode: 409,
          code: "PDKS_ALREADY_ACTIVE",
        });
      }

      const now = new Date();
      this.assertClockInAllowed(now);
      return this.repository.createSession(userId, now, tx, undefined, true);
    });
  }

  async recordPresence(userId: number, body: unknown) {
    const input = body as Record<string, unknown> | undefined;
    const sessionId = input?.sessionId;
    const requestedAt = input?.requestedAt;

    if (
      typeof sessionId !== "number" || !Number.isSafeInteger(sessionId) || sessionId < 1 ||
      (requestedAt !== undefined && typeof requestedAt !== "string")
    ) {
      throw new AppError("Teyit bilgileri geçersiz.", {
        statusCode: 400,
        code: "PDKS_INVALID_PRESENCE_INPUT",
      });
    }

    return this.repository.withUserLock(userId, async (tx) => {
      const session = await this.repository.findActiveSession(userId, tx);
      if (session && this.sessionCutoff(session, new Date())) throw this.workdayClosed();
      if (!session || session.id !== sessionId || !session.isRemote ||
          getLastEvent(session)?.type === "BREAK_START") {
        throw new AppError("Teyit için aktif uzaktan mesai bulunamadı.", {
          statusCode: 409,
          code: "PDKS_PRESENCE_SESSION_CHANGED",
        });
      }

      const now = new Date();
      const currentRequest = session.presenceRequestedAt;
      const presence = getPresence(session, now);

      if (requestedAt === undefined) {
        if (currentRequest && now.getTime() - currentRequest.getTime() < PRESENCE_WINDOW_MS) {
          return presence;
        }
        const updated = await this.repository.updatePresence(session.id, {
          presenceRequestedAt: now,
          ...(currentRequest && presence?.status === "MISSED"
            ? { missedPresenceRequests: { push: currentRequest } }
            : {}),
        }, tx);
        return getPresence(updated, now);
      }

      if (currentRequest?.toISOString() !== requestedAt || presence?.status === "MISSED") {
        throw new AppError("Teyit süresi doldu veya teyit değişti.", {
          statusCode: 409,
          code: "PDKS_PRESENCE_EXPIRED",
        });
      }

      if (presence?.status === "CONFIRMED") return presence;
      const updated = await this.repository.updatePresence(session.id, {
        presenceConfirmedAt: now,
      }, tx);
      return getPresence(updated, now);
    });
  }

  // Molaya çık
  async startBreak(userId: number) {
    return this.repository.withUserLock(userId, async (tx) => {
      const session = await this.repository.findActiveSession(
        userId,
        tx,
      );

      if (session && this.sessionCutoff(session, new Date())) throw this.workdayClosed();
      if (!session) {
        throw new AppError("Aktif mesai bulunamadı.", {
          statusCode: 409,
          code: "PDKS_NO_ACTIVE_SESSION",
        });
      }

      const lastEvent = getLastEvent(session);

      if (
        lastEvent?.type !== "CLOCK_IN" &&
        lastEvent?.type !== "BREAK_END"
      ) {
        throw new AppError(
          "Zaten moladasınız veya işlem sırası geçersiz.",
          {
            statusCode: 409,
            code: "PDKS_INVALID_BREAK_START",
          },
        );
      }

      return this.repository.createEvent(
        session.id,
        "BREAK_START",
        new Date(),
        tx,
      );
    });
  }

  // Moladan dön
  async endBreak(userId: number) {
    return this.repository.withUserLock(userId, async (tx) => {
      const session = await this.repository.findActiveSession(
        userId,
        tx,
      );

      if (session && this.sessionCutoff(session, new Date())) throw this.workdayClosed();
      if (!session) {
        throw new AppError("Aktif mesai bulunamadı.", {
          statusCode: 409,
          code: "PDKS_NO_ACTIVE_SESSION",
        });
      }

      const lastEvent = getLastEvent(session);

      if (lastEvent?.type !== "BREAK_START") {
        throw new AppError("Aktif mola bulunamadı.", {
          statusCode: 409,
          code: "PDKS_NO_ACTIVE_BREAK",
        });
      }

      return this.repository.createEvent(
        session.id,
        "BREAK_END",
        new Date(),
        tx,
      );
    });
  }

  // Mesai bitir
  async clockOut(userId: number, body?: unknown) {
    return this.repository.withUserLock(userId, async (tx) => {
      const session = await this.repository.findActiveSession(
        userId,
        tx,
      );

      if (!session) {
        throw new AppError("Aktif mesai bulunamadı.", {
          statusCode: 409,
          code: "PDKS_NO_ACTIVE_SESSION",
        });
      }

      const now = new Date();
      const cutoff = this.sessionCutoff(session, now);
      if (cutoff) return this.completeAutomatically(session, cutoff, tx);

      const lastEvent = getLastEvent(session);

      if (lastEvent?.type === "BREAK_START") {
        throw new AppError(
          "Mesaiyi bitirmeden önce moladan dönmelisiniz.",
          {
            statusCode: 409,
            code: "PDKS_BREAK_ACTIVE",
          },
        );
      }

      const completed = await this.repository.completeSession(session.id, now, tx);
      await tx.pdksWorkSession.update({
        where: { id: session.id },
        data: { endedByButton: true },
      });
      return { ...completed, endedByButton: true };
    });
  }

  // Günlük çalışma özeti
  async getToday(userId: number, requestedDate?: string) {
    const now = new Date();
    const date = requestedDate ?? getIstanbulDate(now);
    const { start, end } = getDayRange(date);

    if (await this.repository.findActiveSession(userId)) await this.closeFinishedSession(userId, now);
    const [sessions, activeSession, overtimeRequest, shiftSource] =
      await Promise.all([
        this.repository.findSessionsByDateRange(
          userId,
          start,
          end,
        ),
        this.repository.findActiveSession(userId),
        prisma.pdksOvertimeRequest.findUnique({ where: { userId_date: { userId, date } } }),
        // O gün geçerli mesai: saat sonradan değiştiyse geçmiş gün eski saatle
        this.repository.findShift(userId, date),
      ]);

    const shift = resolveShift(shiftSource);
    const countingStartsAt = countingStartOn(date, shift);

    const calculationEnd =
      now.getTime() < end.getTime() ? now : end;

    let grossSeconds = 0;
    let breakSeconds = 0;
    let netSeconds = 0;
    let approvedOvertimeSeconds = 0;

    for (const session of sessions) {
      const result = calculateSession(
        session,
        calculationEnd,
        countingStartsAt,
        end,
        shift.breaks,
      );

      grossSeconds += result.grossSeconds;
      breakSeconds += result.breakSeconds;
      netSeconds += result.netSeconds;
      if (session.id === overtimeRequest?.sessionId) approvedOvertimeSeconds = result.netSeconds;
    }

    const leaveDate = new Date(`${date}T00:00:00Z`);
    const approvedLeaves = await prisma.userLeave.findMany({
      where: {
        userId,
        status: "APPROVED",
        startDate: { lte: leaveDate },
        endDate: { gte: leaveDate },
      },
      select: { period: true, startTime: true, endTime: true },
    });

    const dailyTargetMinutes = leaveAdjustedTargetMinutes(shift, approvedLeaves);
    const targetSeconds = dailyTargetMinutes * 60;
    const remainingSeconds = Math.max(
      0,
      targetSeconds - netSeconds,
    );
    const overtimeSeconds = Math.max(
      0,
      netSeconds - targetSeconds,
    );

    const events = sessions
      .flatMap((session) =>
        session.events
          .filter(
            (event) =>
              event.occurredAt >= start &&
              event.occurredAt < end,
          )
          .map((event) => ({
            ...event,
            sessionId: session.id,
            isRemote: session.isRemote,
          })),
      )
      .sort(
        (a, b) =>
          a.occurredAt.getTime() - b.occurredAt.getTime() ||
          a.id - b.id,
      );

    const currentStatus = activeSession
      ? getLastEvent(activeSession)?.type === "BREAK_START"
        ? "ON_BREAK"
        : "WORKING"
      : "NOT_WORKING";

    return {
      date,
      serverTime: now,
      status: currentStatus,
      activeSessionId: activeSession?.id ?? null,
      activeSessionIsOvertime: activeSession != null && activeSession.id === overtimeRequest?.sessionId,
      approvedOvertimeSeconds,
      activeSessionIsRemote: activeSession?.isRemote ?? false,
      presence: activeSession?.isRemote ? getPresence(activeSession, now) : null,
      dailyTargetMinutes,
      shift: { name: shift.name, startTime: shift.startTime, endTime: shift.endTime },
      /** Özel çalışma günü (ör. cumartesi mesaisi): o gün iş günü sayılır */
      specialDay: shift.special
        ? { id: shift.special.id, note: shift.special.note, startTime: shift.startTime, endTime: shift.endTime, targetMinutes: shift.dailyTargetMinutes }
        : null,
      countingStartsAt,
      firstClockIn: sessions[0]?.startedAt ?? null,
      // O günün kayıtlarına göre: o gün açık kalan mesai varsa çıkış yok
      lastClockOut: sessions.some((session) => session.endedAt === null)
        ? null
        : sessions.at(-1)?.endedAt ?? null,
      lateMinutes: lateMinutesFor(date, shift, sessions[0]?.startedAt, approvedLeaves),
      hasRemote: sessions.some((session) => session.isRemote),
      holiday: LEAVE_HOLIDAYS.get(date) ?? null,
      approvedLeaves,
      grossSeconds,
      breakSeconds,
      netSeconds,
      remainingSeconds,
      overtimeSeconds,
      events,
    };
  }

  // Geçmiş mesai kayıtları
  async getHistory(userId: number, page = 1, limit = 30) {
    const safePage = Number.isInteger(page)
      ? Math.max(1, page)
      : 1;

    const safeLimit = Number.isInteger(limit)
      ? Math.min(100, Math.max(1, limit))
      : 30;

    const skip = (safePage - 1) * safeLimit;

    const [sessions, total, shiftOn] = await Promise.all([
      this.repository.findHistory(userId, safeLimit, skip),
      this.repository.countHistory(userId),
      this.repository.findShiftBook([userId]),
    ]);

    const now = new Date();

    return {
      items: sessions.map((session) => {
        const date = getIstanbulDate(session.startedAt);
        const shift = resolveShift(shiftOn(userId, date));
        return {
          ...session,
          ...calculateSession(session, now, countingStartOn(date, shift), undefined, shift.breaks),
        };
      }),
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
    };
  }

  // Admin: Bir personelin aylık mesai raporu (ayın her günü)
  async getMonth(userId: number, requestedMonth?: string) {
    const today = getIstanbulDate(new Date());
    const month = requestedMonth ?? today.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new AppError("Geçersiz ay.", { statusCode: 400, code: "INVALID_MONTH" });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        teamMemberships: { select: { team: { select: { name: true } } } },
      },
    });
    if (!user) {
      throw new AppError("Personel bulunamadı.", { statusCode: 404, code: "EMPLOYEE_NOT_FOUND" });
    }

    // Gelecek iş günlerinin hedefi için kişinin bugünkü (güncel) mesaisi
    const shift = resolveShift(await this.repository.findShift(userId, getIstanbulDate(new Date())));
    // Özel çalışma günleri (ör. cumartesi mesaisi) gelecek günlerde de iş günü sayılır
    const shiftOn = await this.repository.findShiftBook([userId]);

    const [year, monthNumber] = month.split("-").map(Number);
    const dayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const dates = Array.from({ length: dayCount }, (_, index) =>
      `${month}-${String(index + 1).padStart(2, "0")}`);

    // Gelecek günler hesaplanmaz; geçmiş günler beşerli gruplarla
    const reports: Array<Awaited<ReturnType<PdksService["getToday"]>> | null> = [];
    for (let index = 0; index < dates.length; index += 5) {
      reports.push(...await Promise.all(dates.slice(index, index + 5).map((date) =>
        date > today ? Promise.resolve(null) : this.getToday(userId, date))));
    }

    return {
      month,
      today,
      lateToleranceMinutes: LATE_TOLERANCE_MINUTES,
      shift: { name: shift.name, startTime: shift.startTime, endTime: shift.endTime },
      dailyTargetMinutes: shift.dailyTargetMinutes,
      employee: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        departments: [...new Set(user.teamMemberships.map(({ team }) => team.name))],
      },
      days: dates.map((date, index) => ({
        date,
        weekday: new Date(`${date}T12:00:00Z`).getUTCDay(),
        holiday: LEAVE_HOLIDAYS.get(date) ?? null,
        special: (() => {
          const dayShift = resolveShift(shiftOn(userId, date));
          return dayShift.special
            ? { startTime: dayShift.startTime, endTime: dayShift.endTime, targetMinutes: dayShift.dailyTargetMinutes, note: dayShift.special.note }
            : null;
        })(),
        report: reports[index],
      })),
    };
  }

  /**
   * Mesai Takvimi: kapsamdaki personelin ay boyunca her günü için durum.
   * COMPLETE = günlük hedef tamamlandı, INCOMPLETE = hedefin altında,
   * ABSENT = iş günü hiç giriş yok, LEAVE = tam gün izin, OFF = hafta sonu / tatil,
   * EXTRA = hafta sonu / tatilde çalışma, IN_PROGRESS = bugün devam ediyor,
   * NOT_STARTED = bugün henüz giriş yok. Gelecek günler gönderilmez.
   */
  async getAdminCalendar(requestedMonth: string | undefined, scope: Set<number> | null) {
    const now = new Date();
    const today = getIstanbulDate(now);
    const month = requestedMonth ?? today.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new AppError("Geçersiz ay.", { statusCode: 400, code: "INVALID_MONTH" });
    }
    const [year, monthNumber] = month.split("-").map(Number);
    const dayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const dates = Array.from({ length: dayCount }, (_, index) =>
      `${month}-${String(index + 1).padStart(2, "0")}`);
    const pastDates = dates.filter((date) => date <= today);
    const holidays = dates.flatMap((date) => {
      const holiday = LEAVE_HOLIDAYS.get(date);
      return holiday ? [{ date, name: holiday.name, half: Boolean(holiday.half) }] : [];
    });

    const base = { month, today, lateToleranceMinutes: LATE_TOLERANCE_MINUTES, holidays, scope: scope ? "TEAM" : "ALL" };
    if (pastDates.length === 0) return { ...base, people: [] };

    const rangeStart = getDayRange(pastDates[0]).start;
    const rangeEnd = getDayRange(pastDates[pastDates.length - 1]).end;
    const [allEmployees, sessions, shiftOn, leaves] = await Promise.all([
      this.repository.findAdminEmployees(),
      this.repository.findAdminSessionsByDateRange(rangeStart, rangeEnd),
      this.repository.findShiftBook(),
      prisma.userLeave.findMany({
        where: {
          status: "APPROVED",
          startDate: { lte: new Date(`${pastDates[pastDates.length - 1]}T00:00:00Z`) },
          endDate: { gte: new Date(`${pastDates[0]}T00:00:00Z`) },
        },
        select: { userId: true, startDate: true, endDate: true, period: true, startTime: true, endTime: true },
      }),
    ]);

    const employees = scope ? allEmployees.filter((employee) => scope.has(employee.id)) : allEmployees;
    const sessionsByUserDay = new Map<string, typeof sessions>();
    for (const session of sessions) {
      const key = `${session.userId}|${getIstanbulDate(session.startedAt)}`;
      sessionsByUserDay.set(key, [...(sessionsByUserDay.get(key) ?? []), session]);
    }

    const people = employees.map((employee) => {
      // Kişinin bugünkü (güncel) mesaisi; günler aşağıda kendi tarihindeki mesaiyle hesaplanır
      const currentShift = resolveShift(shiftOn(employee.id, today));
      const days: Record<string, {
        kind: "COMPLETE" | "INCOMPLETE" | "ABSENT" | "LEAVE" | "OFF" | "EXTRA" | "IN_PROGRESS" | "NOT_STARTED";
        netSeconds: number;
        targetSeconds: number;
        lateMinutes: number;
        remote: boolean;
        leave: string | null;
        /** Özel çalışma günü: o günün saati (ör. "09:00–14:00") */
        special: string | null;
      }> = {};

      for (const date of pastDates) {
        const shift = resolveShift(shiftOn(employee.id, date));
        const { end } = getDayRange(date);
        const calculationEnd = now.getTime() < end.getTime() ? now : end;
        const daySessions = sessionsByUserDay.get(`${employee.id}|${date}`) ?? [];
        const leaveDate = new Date(`${date}T00:00:00Z`);
        const dayLeaves = leaves.filter((leave) =>
          leave.userId === employee.id && leave.startDate <= leaveDate && leave.endDate >= leaveDate);

        let netSeconds = 0;
        for (const session of daySessions) {
          netSeconds += calculateSession(session, calculationEnd, countingStartOn(date, shift), end, shift.breaks).netSeconds;
        }

        const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
        const holiday = LEAVE_HOLIDAYS.get(date);
        // Özel çalışma günü (ör. cumartesi mesaisi) tatil olsa da o kişi için iş günüdür
        const offDay = !shift.special && (weekday === 0 || weekday === 6 || Boolean(holiday && !holiday.half));
        const fullLeave = dayLeaves.some((leave) => leave.period === "FULL_DAY");
        const worked = daySessions.length > 0;
        const active = daySessions.some((session) => session.status === "ACTIVE" && session.endedAt === null);
        const targetSeconds = offDay || fullLeave ? 0 : leaveAdjustedTargetMinutes(shift, dayLeaves) * 60;

        const kind = offDay
          ? worked ? "EXTRA" : "OFF"
          : fullLeave && !worked ? "LEAVE"
          : !worked ? date === today ? "NOT_STARTED" : "ABSENT"
          : netSeconds >= targetSeconds ? "COMPLETE"
          : date === today && active ? "IN_PROGRESS"
          : "INCOMPLETE";

        const leaveText = dayLeaves.map(({ period, startTime, endTime }) =>
          period === "FULL_DAY" ? "Tam gün izin"
            : period === "MORNING" ? "Öğleden önce izin"
            : period === "AFTERNOON" ? "Öğleden sonra izin"
            : `Saatlik izin ${startTime ?? ""}–${endTime ?? ""}`).join(", ");

        days[date] = {
          kind,
          netSeconds,
          targetSeconds,
          lateMinutes: lateMinutesFor(date, shift, daySessions[0]?.startedAt, dayLeaves),
          remote: daySessions.some((session) => session.isRemote),
          leave: leaveText || null,
          special: shift.special ? `${shift.startTime}–${shift.endTime}` : null,
        };
      }

      return {
        id: employee.id,
        firstName: employee.firstName,
        lastName: employee.lastName,
        departments: [...new Set([
          ...employee.teamMemberships.map(({ team }) => team.name),
          ...employee.managedTeams.map(({ name }) => name),
        ])].sort((a, b) => a.localeCompare(b, "tr")),
        shift: { name: currentShift.name, startTime: currentShift.startTime, endTime: currentShift.endTime },
        days,
      };
    });

    return { ...base, people };
  }

  /**
   * Tüm Personel Takibi kapsamı: "pdks:view-all" olan (Admin) herkesi görür
   * (null döner). Diğerleri yalnız yönettiği ekiplerin üyelerini ve kendini.
   */
  async getAdminScope(actor: { id: number; permissions: readonly string[] }): Promise<Set<number> | null> {
    if (actor.permissions.includes("pdks:view-all")) return null;
    const members = await prisma.teamMember.findMany({
      where: { team: { managerId: actor.id } },
      select: { userId: true },
    });
    return new Set([actor.id, ...members.map((item) => item.userId)]);
  }

  /** Kapsam dışındaki personelin kaydı istenirse 403 */
  async assertInAdminScope(actor: { id: number; permissions: readonly string[] }, userId: number) {
    const scope = await this.getAdminScope(actor);
    if (scope && !scope.has(userId)) {
      throw new AppError("Bu personelin mesai kayıtlarını görme yetkiniz yok.", {
        statusCode: 403,
        code: "FORBIDDEN",
      });
    }
  }

  // Admin: Personellerin günlük mesai durumları (scope null = herkes)
  async getAdminEmployees(requestedDate?: string, scope: Set<number> | null = null) {
    const now = new Date();
    const date = requestedDate ?? getIstanbulDate(now);
    const { start, end } = getDayRange(date);

    const leaveDate = new Date(`${date}T00:00:00Z`);
    const [allEmployees, sessions, shiftOn, approvedLeaves] = await Promise.all([
      this.repository.findAdminEmployees(),
      this.repository.findAdminSessionsByDateRange(
        start,
        end,
      ),
      this.repository.findShiftBook(),
      prisma.userLeave.findMany({
        where: {
          status: "APPROVED",
          startDate: { lte: leaveDate },
          endDate: { gte: leaveDate },
        },
        select: { userId: true, period: true, startTime: true, endTime: true },
      }),
    ]);

    const employees = scope
      ? allEmployees.filter((employee) => scope.has(employee.id))
      : allEmployees;

    const calculationEnd =
      now.getTime() < end.getTime() ? now : end;

    const sessionsByUser = new Map<
      number,
      typeof sessions
    >();

    for (const session of sessions) {
      const userSessions =
        sessionsByUser.get(session.userId) ?? [];

      userSessions.push(session);
      sessionsByUser.set(session.userId, userSessions);
    }

    const items = employees.map((employee) => {
      const userSessions =
        sessionsByUser.get(employee.id) ?? [];

      const shift = resolveShift(shiftOn(employee.id, date));
      const countingStartsAt = countingStartOn(date, shift);

      let grossSeconds = 0;
      let breakSeconds = 0;
      let netSeconds = 0;

      for (const session of userSessions) {
        const result = calculateSession(
          session,
          calculationEnd,
          countingStartsAt,
          end,
          shift.breaks,
        );

        grossSeconds += result.grossSeconds;
        breakSeconds += result.breakSeconds;
        netSeconds += result.netSeconds;
      }

      const activeSession = userSessions.find(
        (session) =>
          session.status === "ACTIVE" &&
          session.endedAt === null,
      );

      const status = activeSession
        ? getLastEvent(activeSession)?.type === "BREAK_START"
          ? "ON_BREAK"
          : "WORKING"
        : userSessions.length > 0
          ? "COMPLETED"
          : "NOT_STARTED";

      const firstSession = userSessions[0];
      const activeSessionIsRemote = activeSession?.isRemote ?? false;

      // İlk giriş, mesai başlangıcı + toleranstan sonraysa geç kalmıştır
      const lateMinutes = lateMinutesFor(
        date,
        shift,
        firstSession?.startedAt,
        approvedLeaves.filter((leave) => leave.userId === employee.id),
      );
      const lastSession =
        userSessions[userSessions.length - 1];

      let presence: ReturnType<typeof getPresence> = null;

      for (const session of userSessions) {
        const requestedAt = session.presenceRequestedAt;
        if (!session.isRemote || !requestedAt || requestedAt < start ||
            requestedAt >= end || requestedAt > calculationEnd) continue;

        const cutoff = new Date(Math.min(
          calculationEnd.getTime(),
          session.endedAt?.getTime() ?? Infinity,
        ));
        const confirmedAt = session.presenceConfirmedAt;
        const candidate = getPresence({
          presenceRequestedAt: requestedAt,
          presenceConfirmedAt: confirmedAt && confirmedAt <= cutoff ? confirmedAt : null,
        }, cutoff);

        if (candidate && (!presence || candidate.requestedAt > presence.requestedAt)) {
          presence = candidate;
        }
      }

      const missedPresences = userSessions.flatMap((session) => {
        const currentPresence = getPresence(session, session.endedAt ?? now);
        const archived = session.missedPresenceRequests.map((requestedAt) => ({
          requestedAt,
          expiresAt: new Date(requestedAt.getTime() + PRESENCE_WINDOW_MS),
          confirmedAt: null,
          status: "MISSED" as const,
        }));

        if (currentPresence?.status === "MISSED") archived.push({
          requestedAt: currentPresence.requestedAt,
          expiresAt: currentPresence.expiresAt,
          confirmedAt: null,
          status: "MISSED",
        });

        return archived.filter(({ expiresAt }) => expiresAt >= start && expiresAt < end);
      });

      const activities = userSessions.flatMap((session) => session.events.flatMap<{ id: number; occurredAt: Date; kind: string }>((event) => {
        if (event.occurredAt < start || event.occurredAt >= end) return [];
        if (event.type === "CLOCK_IN") {
          const kind = event.locationStatus ? "QR_IN" : session.isRemote ? "REMOTE_IN" : "CLOCK_IN";
          return [{ id: event.id, occurredAt: event.occurredAt, kind }];
        }
        if (event.type === "CLOCK_OUT") {
          const kind = session.endedAutomatically ? "AUTO_OUT" : event.locationStatus ? "QR_OUT" : session.endedByButton ? "BUTTON_OUT" : "CLOCK_OUT";
          return [{ id: event.id, occurredAt: event.occurredAt, kind }];
        }
        return [];
      })).sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.id - b.id);

      return {
        activities,
        presence,
        missedPresences,
        userId: employee.id,
        firstName: employee.firstName,
        lastName: employee.lastName,
        departments: [...new Set([...employee.teamMemberships.map(({ team }) => team.name), ...employee.managedTeams.map(({ name }) => name)])].sort((a, b) => a.localeCompare(b, "tr")),        status,
        firstClockIn: firstSession?.startedAt ?? null,
        lastClockOut: activeSession
          ? null
          : lastSession?.endedAt ?? null,
        shift: { name: shift.name, startTime: shift.startTime, endTime: shift.endTime },
        countingStartsAt,
        activeSessionIsRemote,
        /** İlk girişin mesai başlangıcından kaç dakika sonra olduğu; 0 = geç değil */
        lateMinutes,
        grossSeconds,
        breakSeconds,
        netSeconds,
      };
    });

    return {
      date,
      serverTime: now,
      total: items.length,
      lateToleranceMinutes: LATE_TOLERANCE_MINUTES,
      scope: scope ? "TEAM" : "ALL",
      items,
    };
  }
}
