import { prisma } from "../config/env.js";
import { findCsysUserIds } from "../utils/csys-users.js";
import { collectPermissions, PERMISSION_SOURCES } from "../utils/effective-permissions.js";
import {
  countingStartOn,
  getDayRange,
  getIstanbulDate,
  isLateCheckDay,
  lateMinutesFor,
  resolveShift,
  type PdksShiftSource,
} from "./pdks.service.js";

/** Uyarıları görme ve alma izni. Kimde olacağı Yetkilendirme ekranından seçilir. */
export const LATE_ALERTS_PERMISSION = "pdks:late-alerts";

/** Bir haftada bu sayıdan fazla geç kalınırsa bildirim gider (4. geç kalmada) */
export const WEEKLY_LATE_LIMIT = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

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
 * Haftalık geç kalma kontrolü: bu hafta (pazartesiden bugüne) 3'ten fazla geç
 * kalan kişiler için "Geç kalma uyarılarını görüntüle" izni olanlara uygulama içi
 * uyarı oluşturur (ÇSYS > Geç Kalma Uyarıları, menü rozeti ve Bildirimler).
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

  // Yalnızca ÇSYS izni verilmiş kişiler kontrol edilir
  const csysUserIds = await findCsysUserIds();

  const [sessions, profiles, leaves, notices] = await Promise.all([
    prisma.pdksWorkSession.findMany({
      where: {
        startedAt: { gte: rangeStart, lt: rangeEnd },
        user: { isActive: true },
        userId: { in: [...csysUserIds] },
      },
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

/**
 * Uyarıyı alacak kişiler: "Geç kalma uyarılarını görüntüle" izni olan aktif
 * kullanıcılar (rolünden, ekip rolünden ya da kişiye özel; kişinin kendisi hariç).
 * Admin rolü de bu izni yalnızca kutusu işaretliyse alır.
 */
async function findRecipients(userId: number): Promise<number[]> {
  const users = await prisma.user.findMany({
    where: { isActive: true, id: { not: userId } },
    select: { id: true, ...PERMISSION_SOURCES },
  });
  return users
    .filter((user) => (collectPermissions(user) as string[]).includes(LATE_ALERTS_PERMISSION))
    .map((user) => user.id);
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

/** Sayfayı, rozeti ve bildirimleri yalnızca izni verilenler görür */
export function canViewLateAlerts(user: { permissions: readonly string[] }): boolean {
  return user.permissions.includes(LATE_ALERTS_PERMISSION);
}

export function countUnseenLateAlerts(recipientId: number): Promise<number> {
  return prisma.pdksLateAlert.count({ where: { recipientId, seenAt: null } });
}

/**
 * Son 60 günün uyarıları, en yenisi üstte. Sayfa yalnızca izni olanlara açık olduğu
 * için alıcıya bakılmaz: herkese giden uyarılar tek listede (izni sonradan verilen
 * kişi de geçmiş uyarıları görür). Aynı kişi + hafta + sayı için tek kayıt döner;
 * "yeni" bilgisi görüntüleyen kişinin kendi kopyasına göre belirlenir.
 */
export async function listLateAlerts(viewerId: number) {
  const alerts = await prisma.pdksLateAlert.findMany({
    where: { createdAt: { gte: new Date(Date.now() - 60 * DAY_MS) } },
    orderBy: { createdAt: "desc" },
    take: 2000,
    select: {
      id: true,
      recipientId: true,
      employeeId: true,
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

  // Aynı uyarının alıcı başına kopyalarından birini seç (görüntüleyeninki öncelikli)
  const unique = new Map<string, (typeof alerts)[number]>();
  for (const alert of alerts) {
    const key = `${alert.employeeId}|${alert.weekStart}|${alert.lateCount}`;
    const current = unique.get(key);
    if (!current || (alert.recipientId === viewerId && current.recipientId !== viewerId)) {
      unique.set(key, alert);
    }
  }

  return [...unique.values()].map(({ employee, recipientId, employeeId: _employeeId, seenAt, ...alert }) => ({
    ...alert,
    // Başkasına gitmiş eski uyarılar bu kişi için "yeni" sayılmaz
    seenAt: recipientId === viewerId ? seenAt : (seenAt ?? alert.createdAt),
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
