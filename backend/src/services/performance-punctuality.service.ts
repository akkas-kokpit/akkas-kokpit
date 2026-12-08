import { prisma } from "../config/env.js";
import { findCsysUserIds } from "../utils/csys-users.js";
import {
  countingStartOn,
  getDayRange,
  getIstanbulDate,
  isLateCheckDay,
  lateMinutesFor,
  resolveShift,
  type PdksShiftSource,
} from "./pdks.service.js";

/**
 * Dakiklik (karnedeki geç kalma bileşeni).
 *
 * Geç kalma, ÇSYS'deki kuralın aynısıyla bulunur (Tüm Personel Takibi ve
 * Geç Kalma Uyarıları ile aynı sonuç):
 * - Günün ilk QR girişi, kişinin mesai başlangıcından (girilmemişse genel
 *   mesai 08.45) 5 dakikadan fazla sonraysa o gün geç kalınmıştır.
 * - Hafta sonu, tam gün resmi tatil ve mesai başlangıcını kapsayan onaylı
 *   izin günleri sayılmaz. Hiç giriş yapılmayan gün geç kalma değildir.
 * - Yalnızca ÇSYS'ye tabi kişiler (Mesai Takibim izni) için hesaplanır;
 *   diğerlerinde bileşen boş kalır ve genel puana girmez.
 *
 * Puan: 100 − geç kalınan gün × günlük kesinti (en az 0). Dönem sürerken
 * bugüne kadarki günler sayılır.
 */

export type LateDay = {
  date: string;
  shiftStart: string;
  clockIn: string;
  minutes: number;
};

export type Punctuality = {
  /** ÇSYS'ye tabi değilse ya da dönemde hiç giriş yoksa null */
  score: number | null;
  checkedDays: number;
  lateDays: number;
  lateMinutes: number;
  days: LateDay[];
};

const DAY_MS = 86_400_000;

const formatTime = (date: Date) =>
  date.toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });

export async function punctualityFor(
  period: { startDate: Date; endDate: Date },
  userIds: number[],
  penaltyPerDay: number,
): Promise<Map<number, Punctuality>> {
  const result = new Map<number, Punctuality>();
  if (!userIds.length) return result;

  const today = getIstanbulDate(new Date());
  const first = period.startDate.toISOString().slice(0, 10);
  const periodLast = period.endDate.toISOString().slice(0, 10);
  const last = periodLast < today ? periodLast : today;
  if (last < first) return result;

  const dates: string[] = [];
  for (
    let ms = Date.parse(`${first}T12:00:00Z`);
    ms <= Date.parse(`${last}T12:00:00Z`);
    ms += DAY_MS
  ) {
    const date = new Date(ms).toISOString().slice(0, 10);
    if (isLateCheckDay(date)) dates.push(date);
  }
  if (!dates.length) return result;

  const csys = await findCsysUserIds();
  const ids = userIds.filter((id) => csys.has(id));
  if (!ids.length) return result;

  const [sessions, profiles, leaves] = await Promise.all([
    prisma.pdksWorkSession.findMany({
      where: {
        userId: { in: ids },
        startedAt: {
          gte: getDayRange(first).start,
          lt: getDayRange(last).end,
        },
      },
      select: { userId: true, startedAt: true },
      orderBy: { startedAt: "asc" },
    }),
    prisma.personnelProfile.findMany({
      where: { userId: { in: ids } },
      select: {
        userId: true,
        shiftName: true,
        shiftStartTime: true,
        shiftEndTime: true,
        shiftDailyMinutes: true,
      },
    }),
    prisma.userLeave.findMany({
      where: {
        userId: { in: ids },
        status: "APPROVED",
        startDate: { lte: new Date(`${last}T00:00:00Z`) },
        endDate: { gte: new Date(`${first}T00:00:00Z`) },
      },
      select: {
        userId: true,
        startDate: true,
        endDate: true,
        period: true,
        startTime: true,
        endTime: true,
      },
    }),
  ]);

  const shiftByUser = new Map<number, PdksShiftSource>(
    profiles.map((profile) => [profile.userId, profile]),
  );
  const firstIn = new Map<number, Map<string, Date>>();
  for (const session of sessions) {
    const date = getIstanbulDate(session.startedAt);
    const byDay = firstIn.get(session.userId) ?? new Map<string, Date>();
    if (!byDay.has(date)) byDay.set(date, session.startedAt);
    firstIn.set(session.userId, byDay);
  }

  for (const userId of ids) {
    const byDay = firstIn.get(userId);
    const shift = resolveShift(shiftByUser.get(userId));
    const days: LateDay[] = [];
    let checkedDays = 0;
    for (const date of dates) {
      const clockIn = byDay?.get(date);
      if (!clockIn) continue;
      checkedDays += 1;
      const day = new Date(`${date}T00:00:00Z`);
      const dayLeaves = leaves.filter(
        (leave) =>
          leave.userId === userId && leave.startDate <= day && leave.endDate >= day,
      );
      const minutes = lateMinutesFor(date, shift, clockIn, dayLeaves);
      if (minutes > 0) {
        days.push({
          date,
          shiftStart: formatTime(countingStartOn(date, shift)),
          clockIn: formatTime(clockIn),
          minutes,
        });
      }
    }
    result.set(userId, {
      score: checkedDays
        ? Math.max(0, 100 - days.length * penaltyPerDay)
        : null,
      checkedDays,
      lateDays: days.length,
      lateMinutes: days.reduce((sum, day) => sum + day.minutes, 0),
      days,
    });
  }
  return result;
}
