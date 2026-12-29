/**
 * Ek Ödeme ve Kesinti Fişleri (DİA PER1300).
 *
 * Her fiş tek bir kişiye, fiş tarihinin ayına yazılır ve o ayın bordrosuna
 * (Bordroya Aktar = Evet ise) yansır.
 *
 * Bordroya yansıma:
 * - Ek Kazanç, Brüt  → brüte eklenir (SGK ve vergiye tabi)
 * - Ek Kazanç, Net   → kişinin eline net tutar kadar fazla geçecek brüt bulunur
 * - Kesinti, Net     → netten düşülür (avans, icra, nafaka…)
 * - Kesinti, Brüt    → brütten düşülür
 * - Yardım, Net      → nete eklenir (vergisiz); 71 Yemek, 73 Çocuk, 74 Aile yardımında
 *   yalnız Personel Parametreleri → Sosyal Yardım muafiyetine kadar, aşan kısım SGK ve vergiye girer;
 *   76 Kreş Yardımı: doğrudan kreşe ödenen bedel SGK’ya tabi değil, GV muafiyeti çocuk başı aylık tutara kadar
 * - Yardım, Brüt     → brüte eklenir
 * Tutar boş bırakılıp Ödeme Türü Gün/Saat ile birim girilirse tutar ücretten
 * bulunur: Gün = aylık brüt / ay gün sayısı × birim, Saat = aylık brüt / (ay gün sayısı ×
 * günlük çalışma saati) × birim. Gün sayısı ve saat, kişiye uyan Personel Parametreleri
 * tanımından gelir (2026 GENEL: 30 gün, 7,5 saat → 225); hesap payroll.service.ts computeSlip.
 */

import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { toFixed2 } from "./money.js";
import {
  badRequest,
  m,
  markDirty,
  notFound,
  openPeriod,
  periodOfRecord,
  person,
  personSelect,
  recalculateUsers,
} from "./payroll.service.js";

export type FisCategory = "EARNING" | "DEDUCTION" | "AID";
export type PaymentUnit = "AY" | "GUN" | "SAAT";

export const CATEGORY_LABELS: Record<FisCategory, string> = {
  EARNING: "Ek Kazanç",
  DEDUCTION: "Kesinti",
  AID: "Yardım",
};

function kindFor(category: FisCategory, isNet: boolean) {
  if (category === "DEDUCTION") return isNet ? "NET_DEDUCTION" : "GROSS_DEDUCTION";
  if (category === "AID") return isNet ? "NET_EARNING" : "GROSS_EARNING";
  return isNet ? "NET_GROSSUP_EARNING" : "GROSS_EARNING";
}

function parseDay(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) badRequest("Tarih geçersiz.", "PAYROLL_FIS_DATE");
  return { date, year, month };
}

const userName = { select: { firstName: true, lastName: true } } as const;
const fisInclude = {
  user: { select: personSelect },
  createdBy: userName,
  updatedBy: userName,
  period: { select: { year: true, month: true, status: true } },
} as const;

type FisRow = Awaited<ReturnType<typeof prisma.payrollAdjustment.findFirstOrThrow<{ include: typeof fisInclude }>>>;

function fullName(user: { firstName: string; lastName: string } | null) {
  return user ? `${user.firstName} ${user.lastName}` : null;
}

function serializeFis(row: FisRow, typeNames: Map<string, string>) {
  return {
    id: row.id,
    category: row.category as FisCategory,
    date: row.date ? row.date.toISOString().slice(0, 10) : null,
    person: person(row.user),
    code: row.code,
    codeName: row.code ? (typeNames.get(row.code) ?? row.title) : row.title,
    title: row.title,
    note: row.note,
    quantity: row.quantity ? Number(row.quantity.toFixed(2)) : 0,
    paymentUnit: row.paymentUnit as PaymentUnit,
    amount: toFixed2(m(row.unitAmount ?? row.amount)),
    isNet: row.isNet,
    includeInPayroll: row.includeInPayroll,
    recurringId: row.recurringId,
    periodStatus: row.period.status,
    createdBy: fullName(row.createdBy),
    updatedBy: fullName(row.updatedBy) ?? fullName(row.createdBy),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function typeNameMap() {
  const types = await prisma.payrollAdjustmentType.findMany({ select: { code: true, name: true } });
  return new Map(types.map((type) => [type.code, type.name]));
}

/** Liste: seçilen yılın bütün fişleri (DİA: firma çalışma dönemi) */
export async function listFisler(year: number) {
  const [rows, names] = await Promise.all([
    prisma.payrollAdjustment.findMany({
      where: { period: { year } },
      include: fisInclude,
      orderBy: [{ date: "asc" }, { id: "asc" }],
    }),
    typeNameMap(),
  ]);
  return { fisler: rows.map((row) => serializeFis(row, names)) };
}

export async function getFis(id: number) {
  const row = await prisma.payrollAdjustment.findUnique({ where: { id }, include: fisInclude });
  if (!row) notFound("Fiş bulunamadı.", "PAYROLL_ADJUSTMENT_NOT_FOUND");
  return serializeFis(row, await typeNameMap());
}

export type FisInput = {
  category: FisCategory;
  date: string;
  userId: number;
  code: string;
  note: string | null;
  quantity: number;
  paymentUnit: PaymentUnit;
  amount: string;
  isNet: boolean;
  includeInPayroll: boolean;
};

async function fisData(input: FisInput) {
  const type = await prisma.payrollAdjustmentType.findUnique({ where: { code: input.code } });
  if (!type) badRequest("İşlem kodu bulunamadı.", "PAYROLL_FIS_CODE");
  if (type.category !== input.category) {
    badRequest(`${input.code} kodu bir ${CATEGORY_LABELS[type.category as FisCategory].toLocaleLowerCase("tr")} türü.`, "PAYROLL_FIS_CODE");
  }
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  const { date, year, month } = parseDay(input.date);
  const period = await openPeriod(year, month);
  return {
    period,
    year,
    month,
    data: {
      periodId: period.id,
      userId: input.userId,
      category: input.category,
      kind: kindFor(input.category, input.isNet),
      isNet: input.isNet,
      code: input.code,
      title: type.name,
      note: input.note,
      date,
      quantity: input.quantity > 0 ? input.quantity.toFixed(2) : null,
      paymentUnit: input.paymentUnit,
      unitAmount: input.amount,
      amount: input.amount,
      includeInPayroll: input.includeInPayroll,
    } as const,
  };
}

export async function createFis(input: FisInput, actorId: number) {
  const { period, year, month, data } = await fisData(input);
  const row = await prisma.payrollAdjustment.create({ data: { ...data, createdById: actorId, updatedById: actorId } });
  await recalculateUsers(year, month, [input.userId]);
  await markDirty(period.id);
  return getFis(row.id);
}

export async function updateFis(id: number, input: FisInput, actorId: number) {
  const before = await prisma.payrollAdjustment.findUnique({ where: { id }, include: { period: true } });
  if (!before) notFound("Fiş bulunamadı.", "PAYROLL_ADJUSTMENT_NOT_FOUND");
  await periodOfRecord(before.periodId);
  const { period, year, month, data } = await fisData(input);
  await prisma.payrollAdjustment.update({ where: { id }, data: { ...data, updatedById: actorId } });

  // Eski ve yeni ay/kişi yeniden hesaplanır
  if (before.period.year === year) {
    await recalculateUsers(year, Math.min(before.period.month, month), [...new Set([before.userId, input.userId])]);
  } else {
    await recalculateUsers(before.period.year, before.period.month, [before.userId]);
    await recalculateUsers(year, month, [input.userId]);
  }
  await markDirty(before.periodId);
  if (period.id !== before.periodId) await markDirty(period.id);
  return getFis(id);
}

export async function deleteFisler(ids: number[]) {
  const rows = await prisma.payrollAdjustment.findMany({ where: { id: { in: ids } }, include: { period: true } });
  for (const periodId of new Set(rows.map((row) => row.periodId))) await periodOfRecord(periodId);
  await prisma.payrollAdjustment.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
  const groups = new Map<string, { year: number; month: number; userIds: Set<number>; periodId: number }>();
  for (const row of rows) {
    const key = `${row.period.year}-${row.period.month}`;
    const group = groups.get(key) ?? { year: row.period.year, month: row.period.month, userIds: new Set(), periodId: row.periodId };
    group.userIds.add(row.userId);
    groups.set(key, group);
  }
  for (const group of [...groups.values()].sort((a, b) => a.year - b.year || a.month - b.month)) {
    await recalculateUsers(group.year, group.month, [...group.userIds]);
    await markDirty(group.periodId);
  }
  return { deleted: rows.length };
}

// ---------------------------------------------------------------------------
// İşlem kodları (kazanç / kesinti / yardım türleri)
// ---------------------------------------------------------------------------

export async function listAdjustmentTypes() {
  const [types, used] = await Promise.all([
    prisma.payrollAdjustmentType.findMany({ orderBy: { code: "asc" } }),
    prisma.payrollAdjustment.groupBy({ by: ["code"], _count: { _all: true } }),
  ]);
  const usage = new Map(used.map((row) => [row.code, row._count._all]));
  return {
    types: types.map((type) => ({
      id: type.id,
      category: type.category as FisCategory,
      code: type.code,
      name: type.name,
      isNet: type.isNet,
      isActive: type.isActive,
      usage: usage.get(type.code) ?? 0,
    })),
  };
}

export type AdjustmentTypeInput = { category: FisCategory; code: string; name: string; isNet: boolean; isActive: boolean };

function duplicate(): never {
  throw new AppError("Bu kod zaten var.", { statusCode: HTTP_STATUS.CONFLICT, code: "PAYROLL_FIS_CODE_EXISTS" });
}

export async function createAdjustmentType(input: AdjustmentTypeInput) {
  const exists = await prisma.payrollAdjustmentType.findUnique({ where: { code: input.code } });
  if (exists) duplicate();
  await prisma.payrollAdjustmentType.create({ data: input });
  return listAdjustmentTypes();
}

export async function updateAdjustmentType(id: number, input: AdjustmentTypeInput) {
  const row = await prisma.payrollAdjustmentType.findUnique({ where: { id } });
  if (!row) notFound("İşlem kodu bulunamadı.", "PAYROLL_FIS_CODE");
  if (input.code !== row.code) {
    if (await prisma.payrollAdjustmentType.findUnique({ where: { code: input.code } })) duplicate();
    if (await prisma.payrollAdjustment.count({ where: { code: row.code } })) {
      badRequest("Fişlerde kullanılan kodun numarası değiştirilemez.", "PAYROLL_FIS_CODE_USED");
    }
  }
  if (input.category !== row.category && (await prisma.payrollAdjustment.count({ where: { code: row.code } }))) {
    badRequest("Fişlerde kullanılan kodun türü değiştirilemez.", "PAYROLL_FIS_CODE_USED");
  }
  await prisma.payrollAdjustmentType.update({ where: { id }, data: input });
  return listAdjustmentTypes();
}

export async function deleteAdjustmentType(id: number) {
  const row = await prisma.payrollAdjustmentType.findUnique({ where: { id } });
  if (!row) notFound("İşlem kodu bulunamadı.", "PAYROLL_FIS_CODE");
  if (await prisma.payrollAdjustment.count({ where: { code: row.code } })) {
    badRequest("Fişlerde kullanılan kod silinemez; pasif yapabilirsiniz.", "PAYROLL_FIS_CODE_USED");
  }
  await prisma.payrollAdjustmentType.delete({ where: { id } });
  return listAdjustmentTypes();
}
