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

const istanbulDate = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);

type DbClient = Pick<typeof prisma, "pdksShiftHistory" | "personnelProfile">;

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
export async function findShiftOn(userId: number, date: string, db: DbClient = prisma): Promise<ShiftFields> {
  const row = await db.pdksShiftHistory.findFirst({
    where: { userId, effectiveFrom: { lte: date } },
    orderBy: { effectiveFrom: "desc" },
    select: SHIFT_SELECT,
  });
  if (row) return pick(row);
  const profile = await db.personnelProfile.findUnique({ where: { userId }, select: SHIFT_SELECT });
  return pick(profile);
}

/**
 * Çok kişi / çok gün için: kişi kartları ve tarihçe bir kez okunur, dönen
 * fonksiyon (kişi, gün) için o gün geçerli mesaiyi verir.
 */
export async function loadShiftBook(userIds?: number[]): Promise<(userId: number, date: string) => ShiftFields> {
  const where = userIds ? { userId: { in: userIds } } : {};
  const [profiles, history] = await Promise.all([
    prisma.personnelProfile.findMany({ where, select: { userId: true, ...SHIFT_SELECT } }),
    prisma.pdksShiftHistory.findMany({
      where,
      orderBy: { effectiveFrom: "asc" },
      select: { userId: true, effectiveFrom: true, ...SHIFT_SELECT },
    }),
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

  return (userId, date) => {
    const rows = historyByUser.get(userId);
    if (rows) {
      // Artan sırada; o gün ya da öncesinde başlayan son satır
      for (let i = rows.length - 1; i >= 0; i--) {
        if (rows[i].effectiveFrom <= date) return rows[i];
      }
    }
    return profileByUser.get(userId) ?? EMPTY;
  };
}
