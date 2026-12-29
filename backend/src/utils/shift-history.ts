import { prisma } from "../config/env.js";

/**
 * Mesai / vardiya tarihçesi.
 *
 * Kişi kartında mesai saati değişince değişiklik o günden itibaren geçerli olur;
 * geçmiş günler (geç kalma, günlük hedef, takvim, aylık rapor, performans) o
 * gün geçerli olan saatle hesaplanır. Hiç değişiklik yapılmamış kişide tarihçe
 * boştur ve kişi kartındaki güncel bilgi her gün için kullanılır.
 */

export type ShiftFields = {
  shiftName: string | null;
  shiftStartTime: string | null;
  shiftEndTime: string | null;
  shiftDailyMinutes: number | null;
};

/** ÇSYS > Özel Çalışma Günleri: o gün kişiye uygulanan çalışma saati ve mola */
export type SpecialDayRule = {
  id: number;
  date: string;
  startTime: string;
  endTime: string;
  breakMode: "NONE" | "NORMAL" | "CUSTOM";
  breakStart: string | null;
  breakEnd: string | null;
  note: string | null;
};

/** O gün geçerli mesai; o güne özel çalışma günü varsa special dolu */
export type ShiftOnDay = ShiftFields & { special: SpecialDayRule | null };

type SpecialDayRow = SpecialDayRule & { allTeams: boolean; teamIds: number[] };

const SPECIAL_SELECT = {
  id: true,
  date: true,
  startTime: true,
  endTime: true,
  breakMode: true,
  breakStart: true,
  breakEnd: true,
  note: true,
  allTeams: true,
  teamIds: true,
} as const;

function toRule(row: SpecialDayRow): SpecialDayRule {
  return {
    id: row.id,
    date: row.date,
    startTime: row.startTime,
    endTime: row.endTime,
    breakMode: row.breakMode,
    breakStart: row.breakStart,
    breakEnd: row.breakEnd,
    note: row.note,
  };
}

/**
 * Kişinin o günkü özel çalışma günü: önce kişinin ekibine özel kayıt,
 * yoksa tüm şirket kaydı. Ekip = üyesi olduğu ya da yönettiği ekipler.
 */
function pickSpecial(rows: SpecialDayRow[], teams: Set<number> | undefined): SpecialDayRule | null {
  const own = rows.find((row) => !row.allTeams && row.teamIds.some((id) => teams?.has(id)));
  const all = rows.find((row) => row.allTeams);
  const found = own ?? all;
  return found ? toRule(found) : null;
}

const istanbulDate = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);

type DbClient = Pick<typeof prisma, "pdksShiftHistory" | "personnelProfile" | "pdksSpecialDay" | "teamMember" | "team">;

/** İlk değişiklikte eski saatlerin saklandığı "her zaman geçerli" başlangıç tarihi */
const BASELINE_DATE = "0000-01-01";

const SHIFT_SELECT = {
  shiftName: true,
  shiftStartTime: true,
  shiftEndTime: true,
  shiftDailyMinutes: true,
} as const;

const EMPTY: ShiftFields = { shiftName: null, shiftStartTime: null, shiftEndTime: null, shiftDailyMinutes: null };

function pick(source: Partial<ShiftFields> | null | undefined): ShiftFields {
  return {
    shiftName: source?.shiftName ?? null,
    shiftStartTime: source?.shiftStartTime ?? null,
    shiftEndTime: source?.shiftEndTime ?? null,
    shiftDailyMinutes: source?.shiftDailyMinutes ?? null,
  };
}

function sameShift(a: ShiftFields, b: ShiftFields): boolean {
  return a.shiftName === b.shiftName &&
    a.shiftStartTime === b.shiftStartTime &&
    a.shiftEndTime === b.shiftEndTime &&
    a.shiftDailyMinutes === b.shiftDailyMinutes;
}

/**
 * Kişi kartı kaydedildikten sonra çağrılır: mesai değiştiyse bugünden geçerli
 * bir tarihçe satırı yazar. İlk değişiklikte eski saatler başlangıç satırı
 * olarak saklanır (geçmiş günler onlarla hesaplanır). Aynı gün birden çok
 * değişiklik olursa bugünkü satır güncellenir.
 */
export async function recordShiftChange(
  userId: number,
  before: Partial<ShiftFields> | null | undefined,
  after: Partial<ShiftFields> | null | undefined,
  now = new Date(),
): Promise<void> {
  const old = pick(before);
  const next = pick(after);
  if (sameShift(old, next)) return;

  const today = istanbulDate(now);
  await prisma.$transaction(async (tx) => {
    const existing = await tx.pdksShiftHistory.count({ where: { userId } });
    if (existing === 0) {
      await tx.pdksShiftHistory.create({ data: { userId, effectiveFrom: BASELINE_DATE, ...old } });
    }
    await tx.pdksShiftHistory.upsert({
      where: { userId_effectiveFrom: { userId, effectiveFrom: today } },
      create: { userId, effectiveFrom: today, ...next },
      update: { ...next },
    });
  });
}

/** Bir kişinin belirli bir gündeki mesaisi (tek kişi, tek gün) */
export async function findShiftOn(userId: number, date: string, db: DbClient = prisma): Promise<ShiftOnDay> {
  const special = await findSpecialDayOn(userId, date, db);
  const row = await db.pdksShiftHistory.findFirst({
    where: { userId, effectiveFrom: { lte: date } },
    orderBy: { effectiveFrom: "desc" },
    select: SHIFT_SELECT,
  });
  if (row) return { ...pick(row), special };
  const profile = await db.personnelProfile.findUnique({ where: { userId }, select: SHIFT_SELECT });
  return { ...pick(profile), special };
}

/** Kişinin üyesi olduğu ve yönettiği ekipler */
async function teamsOf(userIds: number[] | undefined, db: DbClient = prisma): Promise<Map<number, Set<number>>> {
  const where = userIds ? { userId: { in: userIds } } : {};
  const [members, managed] = await Promise.all([
    db.teamMember.findMany({ where, select: { userId: true, teamId: true } }),
    db.team.findMany({
      where: userIds ? { managerId: { in: userIds } } : {},
      select: { id: true, managerId: true },
    }),
  ]);
  const result = new Map<number, Set<number>>();
  const add = (userId: number, teamId: number) => {
    const set = result.get(userId) ?? new Set<number>();
    set.add(teamId);
    result.set(userId, set);
  };
  for (const member of members) add(member.userId, member.teamId);
  for (const team of managed) add(team.managerId, team.id);
  return result;
}

/** Tek kişi, tek gün: o gün kişiye uygulanan özel çalışma günü (yoksa null) */
export async function findSpecialDayOn(userId: number, date: string, db: DbClient = prisma): Promise<SpecialDayRule | null> {
  const rows = await db.pdksSpecialDay.findMany({ where: { date }, select: SPECIAL_SELECT, orderBy: { id: "asc" } });
  if (rows.length === 0) return null;
  const teams = rows.some((row) => !row.allTeams) ? (await teamsOf([userId], db)).get(userId) : undefined;
  return pickSpecial(rows, teams);
}

/** Çok kişi / çok gün: (kişi, gün) → o gün uygulanan özel çalışma günü */
export async function loadSpecialDayBook(userIds?: number[]): Promise<(userId: number, date: string) => SpecialDayRule | null> {
  const rows = await prisma.pdksSpecialDay.findMany({ select: SPECIAL_SELECT, orderBy: { id: "asc" } });
  if (rows.length === 0) return () => null;
  const byDate = new Map<string, SpecialDayRow[]>();
  for (const row of rows) byDate.set(row.date, [...(byDate.get(row.date) ?? []), row]);
  const teams = rows.some((row) => !row.allTeams) ? await teamsOf(userIds) : new Map<number, Set<number>>();
  return (userId, date) => {
    const dayRows = byDate.get(date);
    return dayRows ? pickSpecial(dayRows, teams.get(userId)) : null;
  };
}

/**
 * Çok kişi / çok gün için: kişi kartları ve tarihçe bir kez okunur, dönen
 * fonksiyon (kişi, gün) için o gün geçerli mesaiyi verir.
 */
export async function loadShiftBook(userIds?: number[]): Promise<(userId: number, date: string) => ShiftOnDay> {
  const where = userIds ? { userId: { in: userIds } } : {};
  const [profiles, history, specialOn] = await Promise.all([
    prisma.personnelProfile.findMany({ where, select: { userId: true, ...SHIFT_SELECT } }),
    prisma.pdksShiftHistory.findMany({
      where,
      orderBy: { effectiveFrom: "asc" },
      select: { userId: true, effectiveFrom: true, ...SHIFT_SELECT },
    }),
    loadSpecialDayBook(userIds),
  ]);

  const profileByUser = new Map<number, ShiftFields>(
    profiles.map((p: ShiftFields & { userId: number }) => [p.userId, pick(p)]),
  );
  const historyByUser = new Map<number, Array<ShiftFields & { effectiveFrom: string }>>();
  for (const row of history as Array<ShiftFields & { userId: number; effectiveFrom: string }>) {
    const list = historyByUser.get(row.userId) ?? [];
    list.push({ ...pick(row), effectiveFrom: row.effectiveFrom });
    historyByUser.set(row.userId, list);
  }

  const baseOn = (userId: number, date: string): ShiftFields => {
    const rows = historyByUser.get(userId);
    if (rows) {
      // Artan sırada; o gün ya da öncesinde başlayan son satır
      for (let i = rows.length - 1; i >= 0; i--) {
        if (rows[i].effectiveFrom <= date) return rows[i];
      }
    }
    return profileByUser.get(userId) ?? EMPTY;
  };
  return (userId, date) => ({ ...baseOn(userId, date), special: specialOn(userId, date) });
}
