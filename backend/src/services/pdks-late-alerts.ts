import { prisma } from "../config/env.js";
import {
  countingStartOn,
  getDayRange,
  getIstanbulDate,
  isLateCheckDay,
  lateMinutesFor,
  resolveShift,
  type PdksShiftSource,
} from "./pdks.service.js";

/** Bir haftada bu sayıdan fazla geç kalınırsa bildirim gider (3. geç kalmada) */
export const WEEKLY_LATE_LIMIT = 2;

/**
 * Geç kalma uyarısını her zaman alan kişiler (ad soyad, küçük harf).
 * Bunlara ek olarak kişinin bölüm (ekip) yöneticisi(leri) alır.
 */
const LATE_NOTICE_NAMES = ["erkan akkaş"];

const DAY_MS = 24 * 60 * 60 * 1000;

const normalizeName = (first: string, last: string) =>
  `${first} ${last}`.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");

/** İstanbul'a göre bu haftanın pazartesisinden bugüne kadar olan günler */
function weekDates(today: string): string[] {
  const todayMs = Date.parse(`${today}T12:00:00Z`);
  const weekday = new Date(todayMs).getUTCDay(); // 0 = pazar
  const back = (weekday + 6) % 7; // pazartesiden bu yana gün
  return Array.from({ length: back + 1 }, (_, index) =>
    new Date(todayMs - (back - index) * DAY_MS).toISOString().slice(0, 10));
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
}

type LateDay = { date: string; shiftStart: string; clockIn: Date; minutes: number };

/**
 * Haftalık geç kalma kontrolü: bu hafta (pazartesiden bugüne) 2'den fazla geç
 * kalan kişiler için Erkan Bey'e ve kişinin bölüm yöneticisine uygulama içi uyarı
 * oluşturur (ÇSYS > Geç Kalma Uyarıları, menü rozeti ve Bildirimler).
 * Aynı sayı için bir kez oluşur; kişi hafta içinde yeniden geç kalırsa yeni sayıyla
 * tekrar oluşur. .env'de PDKS_LATE_ALERTS=off yazılırsa hiç çalışmaz.
 */
export async function notifyWeeklyLateArrivals(now = new Date()): Promise<number> {
  if (process.env.PDKS_LATE_ALERTS?.trim().toLowerCase() === "off") return 0;

  const today = getIstanbulDate(now);
  const days = weekDates(today).filter(isLateCheckDay);
  if (days.length <= WEEKLY_LATE_LIMIT) return 0;

  const weekStart = weekDates(today)[0];
  const rangeStart = getDayRange(days[0]).start;
  const rangeEnd = getDayRange(today).end;

  const [sessions, profiles, leaves, notices] = await Promise.all([
    prisma.pdksWorkSession.findMany({
      where: { startedAt: { gte: rangeStart, lt: rangeEnd }, user: { isActive: true } },
      select: { userId: true, startedAt: true },
      orderBy: { startedAt: "asc" },
    }),
    prisma.personnelProfile.findMany({
      select: { userId: true, shiftName: true, shiftStartTime: true, shiftEndTime: true, shiftDailyMinutes: true },
    }),
    prisma.userLeave.findMany({
      where: {
        status: "APPROVED",
        startDate: { lte: new Date(`${today}T00:00:00Z`) },
        endDate: { gte: new Date(`${days[0]}T00:00:00Z`) },
      },
      select: { userId: true, startDate: true, endDate: true, period: true, startTime: true, endTime: true },
    }),
    prisma.pdksLateNotice.findMany({ where: { weekStart } }),
  ]);

  const shiftByUser = new Map<number, PdksShiftSource>(profiles.map((p) => [p.userId, p]));
  const notifiedByUser = new Map<number, number>(notices.map((n) => [n.userId, n.notifiedCount]));

  // Kişi → gün → ilk giriş
  const firstIn = new Map<number, Map<string, Date>>();
  for (const session of sessions) {
    const date = getIstanbulDate(session.startedAt);
    const byDay = firstIn.get(session.userId) ?? new Map<string, Date>();
    if (!byDay.has(date)) byDay.set(date, session.startedAt);
    firstIn.set(session.userId, byDay);
  }

  let sent = 0;
  for (const [userId, byDay] of firstIn) {
    const shift = resolveShift(shiftByUser.get(userId));
    const lateDays: LateDay[] = [];
    for (const date of days) {
      const clockIn = byDay.get(date);
      if (!clockIn) continue;
      const leaveDate = new Date(`${date}T00:00:00Z`);
      const dayLeaves = leaves.filter((leave) =>
        leave.userId === userId && leave.startDate <= leaveDate && leave.endDate >= leaveDate);
      const minutes = lateMinutesFor(date, shift, clockIn, dayLeaves);
      if (minutes > 0) {
        lateDays.push({ date, shiftStart: formatTime(countingStartOn(date, shift)), clockIn, minutes });
      }
    }

    const count = lateDays.length;
    if (count <= WEEKLY_LATE_LIMIT || count <= (notifiedByUser.get(userId) ?? 0)) continue;

    try {
      const delivered = await createLateAlerts(userId, lateDays, weekStart);
      if (!delivered) continue;
      await prisma.pdksLateNotice.upsert({
        where: { userId_weekStart: { userId, weekStart } },
        create: { userId, weekStart, notifiedCount: count },
        update: { notifiedCount: count, notifiedAt: new Date() },
      });
      sent++;
    } catch (error) {
      console.error("[ÇSYS] Geç kalma uyarısı oluşturulamadı", { userId, error });
    }
  }
  return sent;
}

/** Uyarıyı alacak kişiler: Erkan Bey + kişinin aktif ekip yöneticileri (kişinin kendisi hariç) */
async function findRecipients(userId: number): Promise<number[]> {
  const [teams, people] = await Promise.all([
    prisma.team.findMany({
      where: { members: { some: { userId } }, manager: { isActive: true } },
      select: { managerId: true },
    }),
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, firstName: true, lastName: true },
    }),
  ]);
  const fixed = people
    .filter((p) => LATE_NOTICE_NAMES.includes(normalizeName(p.firstName, p.lastName)))
    .map((p) => p.id);
  const managers = teams.map((t) => t.managerId);
  return [...new Set([...fixed, ...managers])].filter((id) => id !== userId);
}

/** Alıcılara uygulama içi uyarı yazar; alıcı yoksa false */
async function createLateAlerts(userId: number, lateDays: LateDay[], weekStart: string): Promise<boolean> {
  const recipients = await findRecipients(userId);
  if (recipients.length === 0) {
    console.warn("[ÇSYS] Geç kalma uyarısı için alıcı bulunamadı", { userId });
    return false;
  }
  const days = lateDays.map((d) => ({
    date: d.date,
    shiftStart: d.shiftStart,
    clockIn: d.clockIn.toISOString(),
    minutes: d.minutes,
  }));
  await prisma.pdksLateAlert.createMany({
    data: recipients.map((recipientId) => ({
      recipientId,
      employeeId: userId,
      weekStart,
      lateCount: lateDays.length,
      days,
    })),
  });
  return true;
}

/* ------------------------------------------------------------------ */
/* Uyarıları okuma (Geç Kalma Uyarıları sayfası, rozet, Bildirimler)   */
/* ------------------------------------------------------------------ */

/** Sayfayı görebilir mi: Erkan Bey, Admin, ekip yöneticisi ya da daha önce uyarı almış */
export async function canViewLateAlerts(user: { id: number; role: string }): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  const [me, managed, received] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: { firstName: true, lastName: true } }),
    prisma.team.count({ where: { managerId: user.id } }),
    prisma.pdksLateAlert.count({ where: { recipientId: user.id } }),
  ]);
  return managed > 0 || received > 0 ||
    Boolean(me && LATE_NOTICE_NAMES.includes(normalizeName(me.firstName, me.lastName)));
}

export function countUnseenLateAlerts(recipientId: number): Promise<number> {
  return prisma.pdksLateAlert.count({ where: { recipientId, seenAt: null } });
}

/** Son 60 günün uyarıları, en yenisi üstte */
export async function listLateAlerts(recipientId: number) {
  const alerts = await prisma.pdksLateAlert.findMany({
    where: { recipientId, createdAt: { gte: new Date(Date.now() - 60 * DAY_MS) } },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      weekStart: true,
      lateCount: true,
      days: true,
      createdAt: true,
      seenAt: true,
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          teamMemberships: { select: { team: { select: { name: true } } } },
        },
      },
    },
  });
  return alerts.map(({ employee, ...alert }) => ({
    ...alert,
    employee: {
      id: employee.id,
      firstName: employee.firstName,
      lastName: employee.lastName,
      departments: [...new Set(employee.teamMemberships.map(({ team }) => team.name))],
    },
  }));
}

export async function markLateAlertsSeen(recipientId: number): Promise<void> {
  await prisma.pdksLateAlert.updateMany({
    where: { recipientId, seenAt: null },
    data: { seenAt: new Date() },
  });
}
