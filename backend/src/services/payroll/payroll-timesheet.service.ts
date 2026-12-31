/**
 * Aylık puantaj üretimi: ÇSYS giriş-çıkışları, onaylı izinler, onaylı fazla
 * mesai talepleri ve resmi tatillerden kişi başına ay özeti çıkarır.
 *
 * Kurallar:
 * - SGK ayı 30 gündür. Prim günü = çalıştığı takvim günü (en çok 30)
 *   − istirahat − ücretsiz izin − devamsızlık (gün sayıları yuvarlanır).
 * - İstirahat ve ücretsiz izin hafta sonu dahil takvim günü olarak sayılır;
 *   yıllık ve diğer ücretli izinler yalnız iş günlerinde sayılır (bilgi amaçlı).
 * - İş gününde giriş yoksa ve izin yoksa devamsızlık sayılır (yalnız ÇSYS'ye
 *   tabi kişilerde; ÇSYS'si olmayan kişinin puantajı tam ay kabul edilir).
 * - Bugünden sonraki günler planlandığı gibi (çalışılmış) sayılır.
 * - Fazla mesai: yalnız onaylı fazla mesai talebi olan iş günlerinde, günlük
 *   hedefin üstündeki süre. Hafta sonu çalışması ayrıca, resmi tatilde çalışma
 *   gün olarak tutulur.
 * - Geç kalma toplanır; kesintiye esas dakika elle girilir (varsayılan 0).
 */

import { prisma } from "../../config/env.js";
import { LEAVE_HOLIDAYS } from "../../constants/leave-holidays.js";
import { PdksRepository } from "../../repositories/pdks.repository.js";
import { findCsysUserIds } from "../../utils/csys-users.js";
import {
  calculateSession,
  countingStartOn,
  getDayRange,
  getIstanbulDate,
  lateMinutesFor,
  leaveAdjustedTargetMinutes,
  resolveShift,
} from "../pdks.service.js";

type LeaveBucket = "annual" | "paid" | "sick" | "unpaid" | "absent";

/** İzin türünün puantajdaki yeri */
export function leaveBucket(type: string | null): LeaveBucket {
  switch (type) {
    case "ANNUAL":
      return "annual";
    case "SICK":
      return "sick";
    case "UNPAID":
    case "OTHER_UNPAID":
    case "UNPAID_MATERNITY":
      return "unpaid";
    case "ABSENCE":
      return "absent";
    default:
      return "paid";
  }
}

export type TimesheetFigures = {
  workedDays: number;
  weekendDays: number;
  holidayDays: number;
  annualLeaveDays: number;
  paidLeaveDays: number;
  /** Ücretli izinlerin içinden engelli / süreğen hastalıklı çocuk izni */
  childCareLeaveDays: number;
  sickDays: number;
  unpaidLeaveDays: number;
  absentDays: number;
  outOfEmploymentDays: number;
  premiumDays: number;
  overtimeMinutes: number;
  weekendWorkMinutes: number;
  holidayWorkDays: number;
  lateMinutes: number;
  /** Kesintiye esas geç kalma: geç kalınan gün hedef tamamlanmadıysa eksik süre (en fazla o günkü geç kalma) */
  lateDeductionMinutes: number;
  noAttendanceData: boolean;
  /**
   * Aylık puantaj cetveli için gün gün kod (ayın günleri sırasıyla): çalışılan
   * günde ÇSYS'deki net saat (molalar düşülmüş, yarım saate yuvarlanmış; ör. 8.5),
   * İ yıllık / ücretli izin, Ü ücretsiz izin, R raporlu, T hafta tatili, RT resmi
   * tatil, D devamsız; boş: işe girişten önce / çıkıştan sonra ya da henüz gelmemiş gün.
   * ÇSYS'de izlenmeyen kişinin çalıştığı gün X.
   */
  dayCodes?: (string | number)[];
};

/**
 * Bir günün kesintiye esas geç kalması. Geç kalan kişi günlük hedefini (molalar düşülmüş net süre)
 * tamamladıysa kesinti yok; tamamlamadıysa eksik kalan süre kesilir, en fazla o gün geç kaldığı kadar.
 * Bugün henüz bitmediği için sayılmaz.
 */
export function lateDeductionFor(lateMinutes: number, targetMinutes: number, netSeconds: number, isToday: boolean): number {
  if (lateMinutes <= 0 || isToday) return 0;
  const shortfall = Math.max(0, targetMinutes - Math.floor(netSeconds / 60));
  return Math.min(lateMinutes, shortfall);
}

/** Prim günü: 30 üstü kırpılır, eksik günler düşülür */
export function premiumDaysFor(
  employedDays: number,
  monthDays: number,
  lost: { sick: number; unpaid: number; absent: number },
): number {
  const base = employedDays >= monthDays ? 30 : Math.min(30, employedDays);
  const missing = Math.round(lost.sick + lost.unpaid + lost.absent);
  return Math.max(0, base - missing);
}

function monthDates(year: number, month: number) {
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: count }, (_, index) => `${prefix}-${String(index + 1).padStart(2, "0")}`);
}

function dateOnly(value: Date | null | undefined) {
  return value ? value.toISOString().slice(0, 10) : null;
}

/**
 * Verilen kişiler için ayın puantaj rakamlarını hesaplar (veritabanına yazmaz).
 */
export async function computeTimesheets(year: number, month: number, userIds: number[]) {
  const result = new Map<number, TimesheetFigures>();
  if (userIds.length === 0) return result;

  const dates = monthDates(year, month);
  const first = dates[0];
  const last = dates[dates.length - 1];
  const now = new Date();
  const today = getIstanbulDate(now);
  const repository = new PdksRepository();

  const [csysIds, profiles, leaves, overtime, sessions, shiftOn] = await Promise.all([
    findCsysUserIds(),
    prisma.personnelProfile.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, officialStartDate: true, actualStartDate: true, leaveDate: true },
    }),
    prisma.userLeave.findMany({
      where: {
        userId: { in: userIds },
        status: "APPROVED",
        startDate: { lte: new Date(`${last}T00:00:00Z`) },
        endDate: { gte: new Date(`${first}T00:00:00Z`) },
      },
      select: {
        userId: true,
        type: true,
        period: true,
        startDate: true,
        endDate: true,
        startTime: true,
        endTime: true,
      },
    }),
    prisma.pdksOvertimeRequest.findMany({
      where: { userId: { in: userIds }, status: "APPROVED", date: { gte: first, lte: last } },
      select: { userId: true, date: true },
    }),
    repository.findAdminSessionsByDateRange(getDayRange(first).start, getDayRange(last).end),
    repository.findShiftBook(userIds),
  ]);

  const profileOf = new Map(profiles.map((profile) => [profile.userId, profile]));
  const overtimeDays = new Set(overtime.map((row) => `${row.userId}|${row.date}`));
  const sessionsByUserDay = new Map<string, typeof sessions>();
  for (const session of sessions) {
    const key = `${session.userId}|${getIstanbulDate(session.startedAt)}`;
    sessionsByUserDay.set(key, [...(sessionsByUserDay.get(key) ?? []), session]);
  }

  for (const userId of userIds) {
    const profile = profileOf.get(userId);
    const startDate = dateOnly(profile?.officialStartDate ?? profile?.actualStartDate);
    const endDate = dateOnly(profile?.leaveDate);
    const tracked = csysIds.has(userId);
    const userLeaves = leaves.filter((leave) => leave.userId === userId);

    const figures: TimesheetFigures = {
      workedDays: 0,
      weekendDays: 0,
      holidayDays: 0,
      annualLeaveDays: 0,
      paidLeaveDays: 0,
      childCareLeaveDays: 0,
      sickDays: 0,
      unpaidLeaveDays: 0,
      absentDays: 0,
      outOfEmploymentDays: 0,
      premiumDays: 0,
      overtimeMinutes: 0,
      weekendWorkMinutes: 0,
      holidayWorkDays: 0,
      lateMinutes: 0,
      lateDeductionMinutes: 0,
      noAttendanceData: !tracked,
      dayCodes: [],
    };
    const codes = figures.dayCodes!;
    const LEAVE_CODE: Record<LeaveBucket, string> = { annual: "İ", paid: "İ", sick: "R", unpaid: "Ü", absent: "D" };
    const add = (bucket: LeaveBucket, days: number, type?: string | null) => {
      if (type === "DISABLED_CHILD") figures.childCareLeaveDays += days;
      if (bucket === "annual") figures.annualLeaveDays += days;
      else if (bucket === "paid") figures.paidLeaveDays += days;
      else if (bucket === "sick") figures.sickDays += days;
      else if (bucket === "unpaid") figures.unpaidLeaveDays += days;
      else figures.absentDays += days;
    };

    let employedDays = 0;
    for (const date of dates) {
      if ((startDate && date < startDate) || (endDate && date > endDate)) {
        figures.outOfEmploymentDays += 1;
        codes.push("");
        continue;
      }
      employedDays += 1;

      const leaveDay = new Date(`${date}T00:00:00Z`);
      const dayLeaves = userLeaves.filter((leave) => leave.startDate <= leaveDay && leave.endDate >= leaveDay);
      const fullLeave = dayLeaves.find((leave) => leave.period === "FULL_DAY");
      const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
      const holiday = LEAVE_HOLIDAYS.get(date);
      const weekend = weekday === 0 || weekday === 6;
      const fullHoliday = Boolean(holiday && !holiday.half);
      const future = date > today;

      // İstirahat ve ücretsiz izin: takvim günü olarak, gün türüne bakmadan
      if (fullLeave && ["sick", "unpaid", "absent"].includes(leaveBucket(fullLeave.type))) {
        add(leaveBucket(fullLeave.type), 1, fullLeave.type);
        codes.push(LEAVE_CODE[leaveBucket(fullLeave.type)]);
        continue;
      }

      const shift = resolveShift(shiftOn(userId, date));
      const { end } = getDayRange(date);
      const daySessions = sessionsByUserDay.get(`${userId}|${date}`) ?? [];
      const calculationEnd = now.getTime() < end.getTime() ? now : end;
      let netSeconds = 0;
      for (const session of daySessions) {
        netSeconds += calculateSession(session, calculationEnd, countingStartOn(date, shift), end, shift.breaks).netSeconds;
      }
      const worked = daySessions.length > 0;

      if (weekend || fullHoliday) {
        if (worked && fullHoliday) figures.holidayWorkDays += 1;
        else if (worked) figures.weekendWorkMinutes += Math.floor(netSeconds / 60);
        if (fullHoliday && !weekend) figures.holidayDays += 1;
        else figures.weekendDays += 1;
        codes.push(fullHoliday && !weekend ? "RT" : "T");
        continue;
      }

      // İş günü
      if (fullLeave) {
        add(leaveBucket(fullLeave.type), 1, fullLeave.type);
        codes.push(LEAVE_CODE[leaveBucket(fullLeave.type)]);
        continue;
      }
      for (const leave of dayLeaves) {
        if (leave.period === "MORNING" || leave.period === "AFTERNOON") add(leaveBucket(leave.type), 0.5, leave.type);
      }

      if (!tracked || future) {
        figures.workedDays += 1;
        codes.push(future ? "" : "X");
        continue;
      }
      if (!worked) {
        const halfLeave = dayLeaves.some((leave) => leave.period === "MORNING" || leave.period === "AFTERNOON");
        if (date !== today) figures.absentDays += halfLeave ? 0.5 : 1;
        codes.push(date === today ? "" : "D");
        continue;
      }

      figures.workedDays += 1;
      // Çalışılan net saat, yarım saate yuvarlanmış (en az 0,5)
      codes.push(Math.max(0.5, Math.round((netSeconds / 3600) * 2) / 2));
      const late = lateMinutesFor(date, shift, daySessions[0]?.startedAt, dayLeaves);
      figures.lateMinutes += late;
      const targetMinutes = leaveAdjustedTargetMinutes(shift, dayLeaves);
      figures.lateDeductionMinutes += lateDeductionFor(late, targetMinutes, netSeconds, date === today);
      if (overtimeDays.has(`${userId}|${date}`)) {
        figures.overtimeMinutes += Math.max(0, Math.floor((netSeconds - targetMinutes * 60) / 60));
      }
    }

    figures.premiumDays = premiumDaysFor(employedDays, dates.length, {
      sick: figures.sickDays,
      unpaid: figures.unpaidLeaveDays,
      absent: figures.absentDays,
    });
    result.set(userId, figures);
  }

  return result;
}
