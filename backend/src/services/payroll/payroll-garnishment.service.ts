/**
 * Personel İcra/Nafaka Takibi (DİA PER1090).
 *
 * Dosyanın kesintisi bordro hesabında yapılır (garnishment-rules.ts):
 * nafaka önce, icra dosyaları İşlem Tarihi ve Sıra No sırasıyla.
 * Her ay kesilen tutar PayrollGarnishmentDeduction'a yazılır.
 *
 * - Tahsil Edilen: bordrolardan kesilen toplam
 * - Ödenen Tutar: önceki kesilen + tahsil edilen
 * - Kalan Tutar: toplam − ödenen
 */

import { prisma } from "../../config/env.js";
import { max, toFixed2, ZERO } from "./money.js";
import { normalizeIban } from "./payroll-bank.service.js";
import { parseRatio } from "./garnishment-rules.js";
import { badRequest, m, notFound, person, personSelect, recalculateUsers } from "./payroll.service.js";

export const GARNISHMENT_TYPE_LABELS = { ICRA: "İcra Dosyası", NAFAKA: "Nafaka Dosyası" } as const;
export type GarnishmentType = keyof typeof GARNISHMENT_TYPE_LABELS;

const userName = { select: { firstName: true, lastName: true } } as const;
const include = {
  user: { select: { ...personSelect, payrollPersonnelCard: { select: { departmentCode: true } } } },
  createdBy: userName,
  updatedBy: userName,
  deductions: { include: { period: { select: { year: true, month: true, status: true } } } },
} as const;

type Row = Awaited<ReturnType<typeof prisma.payrollGarnishment.findFirstOrThrow<{ include: typeof include }>>>;

const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
const fullName = (user: { firstName: string; lastName: string } | null) => (user ? `${user.firstName} ${user.lastName}` : null);

function serialize(row: Row) {
  const collected = row.deductions.reduce((total, d) => total + m(d.amount), ZERO);
  const paid = m(row.previouslyPaid) + collected;
  const { payrollPersonnelCard, ...user } = row.user;
  return {
    id: row.id,
    type: row.type as GarnishmentType,
    isClosed: row.isClosed,
    fileNo: row.fileNo,
    sequence: row.sequence,
    person: person(user),
    department: payrollPersonnelCard?.departmentCode ?? null,
    date: day(row.date)!,
    endDate: day(row.endDate),
    office: row.office,
    bankName: row.bankName,
    accountNo: row.accountNo,
    creditor: row.creditor,
    iban: row.iban,
    note: row.note,
    totalAmount: toFixed2(m(row.totalAmount)),
    previouslyPaid: toFixed2(m(row.previouslyPaid)),
    monthlyAmount: toFixed2(m(row.monthlyAmount)),
    ratio: row.ratio,
    collected: toFixed2(collected),
    paid: toFixed2(paid),
    remaining: toFixed2(max(ZERO, m(row.totalAmount) - paid)),
    deductions: row.deductions
      .map((d) => ({ year: d.period.year, month: d.period.month, closed: d.period.status === "CLOSED", amount: toFixed2(m(d.amount)) }))
      .sort((a, b) => a.year - b.year || a.month - b.month),
    createdBy: fullName(row.createdBy),
    updatedBy: fullName(row.updatedBy) ?? fullName(row.createdBy),
  };
}

export async function listGarnishments(status: "active" | "closed" | "all") {
  const rows = await prisma.payrollGarnishment.findMany({
    where: status === "all" ? {} : { isClosed: status === "closed" },
    include,
    orderBy: [{ date: "asc" }, { sequence: "asc" }, { id: "asc" }],
  });
  return { garnishments: rows.map(serialize) };
}

export async function getGarnishment(id: number) {
  const row = await prisma.payrollGarnishment.findUnique({ where: { id }, include });
  if (!row) notFound("Dosya bulunamadı.", "PAYROLL_GARNISHMENT_NOT_FOUND");
  return serialize(row);
}

export type GarnishmentInput = {
  type: GarnishmentType;
  isClosed: boolean;
  fileNo: string;
  sequence: number;
  userId: number;
  date: string;
  office: string | null;
  bankName: string | null;
  accountNo: string | null;
  creditor: string | null;
  iban: string | null;
  note: string | null;
  totalAmount: string;
  previouslyPaid: string;
  monthlyAmount: string;
  ratio: string;
};

function toDate(value: string) {
  const [y, mo, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1) badRequest("İşlem tarihi geçersiz.", "PAYROLL_GARNISHMENT_DATE");
  return date;
}

function todayUtc() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

async function dataOf(input: GarnishmentInput, previous?: { isClosed: boolean; endDate: Date | null }) {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  const ratio = input.ratio.trim();
  if (ratio && !parseRatio(ratio)) badRequest("Oran geçersiz (ör. 1/4 ya da %25).", "PAYROLL_GARNISHMENT_RATIO");
  if (input.type === "ICRA" && !ratio) badRequest("İcra dosyasında oran zorunludur (ör. 1/4).", "PAYROLL_GARNISHMENT_RATIO");
  if (input.type === "NAFAKA" && !ratio && Number(input.monthlyAmount) <= 0) {
    badRequest("Nafaka dosyasında aylık kesinti tutarı ya da oran girin.", "PAYROLL_GARNISHMENT_RATIO");
  }
  if (Number(input.previouslyPaid) > Number(input.totalAmount)) {
    badRequest("Önceki kesilen tutar toplam tutarı aşamaz.", "PAYROLL_GARNISHMENT_AMOUNT");
  }
  let iban: string | null = null;
  if (input.iban?.trim()) {
    iban = normalizeIban(input.iban);
    if (!iban) badRequest("IBAN geçersiz (TR ile başlayan 26 karakter).", "PAYROLL_GARNISHMENT_IBAN");
  }
  const date = toDate(input.date);
  const endDate = input.isClosed ? (previous?.isClosed ? previous.endDate : null) ?? todayUtc() : null;
  return {
    type: input.type,
    isClosed: input.isClosed,
    endDate,
    fileNo: input.fileNo.trim(),
    sequence: input.sequence,
    userId: input.userId,
    date,
    office: input.office,
    bankName: input.bankName,
    accountNo: input.accountNo,
    creditor: input.creditor,
    iban,
    note: input.note,
    totalAmount: input.totalAmount,
    previouslyPaid: input.previouslyPaid,
    monthlyAmount: input.monthlyAmount,
    ratio: ratio || "1/4",
  };
}

/** Dosyanın etkilediği bütün yılların bordrolarını yeniden hesaplar */
async function recalculateFrom(userIds: number[], from: Date) {
  const startYear = from.getUTCFullYear();
  const years = await prisma.payrollPeriod.findMany({
    where: { year: { gte: startYear }, timesheets: { some: { userId: { in: userIds } } } },
    select: { year: true },
    distinct: ["year"],
    orderBy: { year: "asc" },
  });
  for (const { year } of years) {
    await recalculateUsers(year, year === startYear ? from.getUTCMonth() + 1 : 1, userIds);
  }
}

export async function createGarnishment(input: GarnishmentInput, actorId: number) {
  const data = await dataOf(input);
  const row = await prisma.payrollGarnishment.create({ data: { ...data, createdById: actorId, updatedById: actorId } });
  await recalculateFrom([row.userId], row.date);
  return getGarnishment(row.id);
}

export async function updateGarnishment(id: number, input: GarnishmentInput, actorId: number) {
  const before = await prisma.payrollGarnishment.findUnique({ where: { id } });
  if (!before) notFound("Dosya bulunamadı.", "PAYROLL_GARNISHMENT_NOT_FOUND");
  const data = await dataOf(input, before);
  await prisma.payrollGarnishment.update({ where: { id }, data: { ...data, updatedById: actorId } });
  const from = before.date < data.date ? before.date : data.date;
  await recalculateFrom([...new Set([before.userId, data.userId])], from);
  return getGarnishment(id);
}

export async function deleteGarnishments(ids: number[]) {
  const rows = await prisma.payrollGarnishment.findMany({
    where: { id: { in: ids } },
    include: { deductions: { include: { period: { select: { status: true } } } } },
  });
  const locked = rows.filter((row) => row.deductions.some((d) => d.period.status === "CLOSED"));
  if (locked.length) {
    badRequest(
      `${locked.map((row) => row.fileNo).join(", ")}: kapalı dönemde kesinti yapılmış dosya silinemez; "Kapatıldı" olarak işaretleyin.`,
      "PAYROLL_GARNISHMENT_LOCKED",
    );
  }
  await prisma.payrollGarnishment.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
  for (const row of rows) await recalculateFrom([row.userId], row.date);
  return { deleted: rows.length };
}
