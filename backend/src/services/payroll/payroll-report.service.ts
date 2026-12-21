/**
 * Personel Rapor Sorgulama (DİA PER6000): SGK istirahat raporları.
 *
 * Kokpit SGK Vizite web servisine bağlanmaz (işyeri şifresi tutulmaz).
 * Raporlar elle girilir; "Onayla" Kokpit'te işverenin çalışmadı/çalıştı
 * bildirimini kaydeder, aynı onay SGK Vizite'de de verilmelidir.
 * "İzin Oluştur" raporu onaylı İstirahat izni olarak açar; puantaj
 * yeniden hazırlanınca rapor günleri prim gününden düşer.
 */

import { prisma } from "../../config/env.js";
import { badRequest, notFound, person, personSelect } from "./payroll.service.js";

export const CASE_TYPES = {
  HASTALIK: "Hastalık",
  IS_KAZASI: "İş Kazası",
  MESLEK_HASTALIGI: "Meslek Hastalığı",
  ANALIK: "Analık",
} as const;
export type CaseType = keyof typeof CASE_TYPES;
export type ReportStatus = "PENDING" | "APPROVED" | "CLOSED";

const name = { select: { firstName: true, lastName: true } } as const;
const include = { user: { select: personSelect }, approvedBy: name, closedBy: name, createdBy: name } as const;
type Row = Awaited<ReturnType<typeof prisma.payrollSickReport.findFirstOrThrow<{ include: typeof include }>>>;

const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
const full = (user: { firstName: string; lastName: string } | null) => (user ? `${user.firstName} ${user.lastName}` : null);

function toDate(value: string, label: string) {
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) badRequest(`${label} geçersiz.`, "PAYROLL_REPORT_DATE");
  return date;
}

function serialize(row: Row) {
  return {
    id: row.id,
    person: person(row.user),
    caseType: row.caseType as CaseType,
    trackingNo: row.trackingNo,
    reportNo: row.reportNo,
    facility: row.facility,
    treatment: row.treatment as "AYAKTA" | "YATARAK",
    startDate: day(row.startDate)!,
    endDate: day(row.endDate)!,
    returnDate: day(row.returnDate),
    days: Math.round((row.endDate.getTime() - row.startDate.getTime()) / 86_400_000) + 1,
    note: row.note,
    status: row.status as ReportStatus,
    didNotWork: row.didNotWork,
    approvedBy: full(row.approvedBy),
    approvedAt: row.approvedAt,
    closedBy: full(row.closedBy),
    closedAt: row.closedAt,
    leaveId: row.leaveId,
    createdBy: full(row.createdBy),
    createdAt: row.createdAt,
  };
}

export type ReportQuery = {
  status: ReportStatus | "ALL";
  mode: "DATE" | "TRACKING" | "ALL";
  date?: string;
  trackingNo?: string;
  caseType: CaseType | "ALL";
  branch?: string;
};

export async function listReports(query: ReportQuery) {
  const date = query.mode === "DATE" && query.date ? toDate(query.date, "Tarih") : null;
  const rows = await prisma.payrollSickReport.findMany({
    where: {
      ...(query.status === "ALL" ? {} : { status: query.status }),
      ...(query.caseType === "ALL" ? {} : { caseType: query.caseType }),
      // Tarihe göre: o gün istirahatli olanlar ya da o gün girilen raporlar
      ...(date
        ? {
            OR: [
              { startDate: { lte: date }, endDate: { gte: date } },
              { createdAt: { gte: date, lt: new Date(date.getTime() + 86_400_000) } },
            ],
          }
        : {}),
      ...(query.mode === "TRACKING" && query.trackingNo
        ? { trackingNo: { contains: query.trackingNo.trim(), mode: "insensitive" as const } }
        : {}),
    },
    include,
    orderBy: [{ startDate: "desc" }, { id: "desc" }],
  });
  const reports = rows.map(serialize).filter((row) => !query.branch || (row.person.branch ?? "MERKEZ") === query.branch);
  return { reports };
}

export type ReportInput = {
  userId: number;
  caseType: CaseType;
  trackingNo: string | null;
  reportNo: string | null;
  facility: string | null;
  treatment: "AYAKTA" | "YATARAK";
  startDate: string;
  endDate: string;
  returnDate: string | null;
  note: string | null;
};

async function dataOf(input: ReportInput) {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  const startDate = toDate(input.startDate, "Başlangıç tarihi");
  const endDate = toDate(input.endDate, "Bitiş tarihi");
  if (endDate < startDate) badRequest("Bitiş tarihi başlangıçtan önce olamaz.", "PAYROLL_REPORT_DATE");
  const returnDate = input.returnDate ? toDate(input.returnDate, "İşbaşı tarihi") : null;
  if (returnDate && returnDate <= endDate) badRequest("İşbaşı tarihi rapor bitişinden sonra olmalı.", "PAYROLL_REPORT_DATE");
  const same = input.trackingNo
    ? await prisma.payrollSickReport.findFirst({ where: { trackingNo: input.trackingNo }, select: { id: true } })
    : null;
  return { same: same?.id ?? null, data: { ...input, startDate, endDate, returnDate } };
}

export async function createReport(input: ReportInput, actorId: number) {
  const { same, data } = await dataOf(input);
  if (same) badRequest("Bu rapor takip numarasıyla kayıt var.", "PAYROLL_REPORT_DUPLICATE");
  const row = await prisma.payrollSickReport.create({ data: { ...data, createdById: actorId }, include });
  return serialize(row);
}

async function find(id: number) {
  const row = await prisma.payrollSickReport.findUnique({ where: { id } });
  if (!row) notFound("Rapor bulunamadı.", "PAYROLL_REPORT_NOT_FOUND");
  return row;
}

export async function updateReport(id: number, input: ReportInput) {
  const row = await find(id);
  if (row.status !== "PENDING") badRequest("Onaylanmış ya da kapatılmış rapor değiştirilemez.", "PAYROLL_REPORT_LOCKED");
  const { same, data } = await dataOf(input);
  if (same && same !== id) badRequest("Bu rapor takip numarasıyla kayıt var.", "PAYROLL_REPORT_DUPLICATE");
  const updated = await prisma.payrollSickReport.update({ where: { id }, data, include });
  return serialize(updated);
}

export async function deleteReports(ids: number[]) {
  const rows = await prisma.payrollSickReport.findMany({ where: { id: { in: ids } } });
  const locked = rows.filter((row) => row.status !== "PENDING");
  if (locked.length) badRequest("Onaylanmış ya da kapatılmış rapor silinemez.", "PAYROLL_REPORT_LOCKED");
  await prisma.payrollSickReport.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
  return { deleted: rows.length };
}

/** Onayla: işverenin "çalışmadı / çalıştı" bildirimi */
export async function approveReports(ids: number[], didNotWork: boolean, actorId: number) {
  const rows = await prisma.payrollSickReport.findMany({ where: { id: { in: ids } } });
  const notPending = rows.filter((row) => row.status !== "PENDING");
  if (notPending.length) badRequest("Yalnız onaylanmayan raporlar onaylanabilir.", "PAYROLL_REPORT_STATUS");
  const result = await prisma.payrollSickReport.updateMany({
    where: { id: { in: rows.map((row) => row.id) } },
    data: { status: "APPROVED", didNotWork, approvedById: actorId, approvedAt: new Date() },
  });
  return { updated: result.count };
}

/** Rapor Okundu/Kapat */
export async function closeReports(ids: number[], actorId: number) {
  const result = await prisma.payrollSickReport.updateMany({
    where: { id: { in: ids }, status: { not: "CLOSED" } },
    data: { status: "CLOSED", closedById: actorId, closedAt: new Date() },
  });
  return { updated: result.count };
}

/** İzin Oluştur: raporu onaylı İstirahat izni olarak açar */
export async function createLeaveFromReport(id: number, actorId: number) {
  const row = await find(id);
  if (row.leaveId) badRequest("Bu rapor için izin zaten oluşturuldu.", "PAYROLL_REPORT_LEAVE_EXISTS");
  const overlap = await prisma.userLeave.findFirst({
    where: {
      userId: row.userId,
      status: { in: ["APPROVED", "MANAGER_APPROVED", "PENDING"] },
      startDate: { lte: row.endDate },
      endDate: { gte: row.startDate },
    },
    select: { startDate: true, endDate: true },
  });
  if (overlap) {
    badRequest(
      `Bu tarihlerde kişinin başka izni var (${day(overlap.startDate)!.split("-").reverse().join(".")} – ${day(overlap.endDate)!.split("-").reverse().join(".")}). Önce o izni düzeltin.`,
      "PAYROLL_REPORT_LEAVE_OVERLAP",
    );
  }
  const days = Math.round((row.endDate.getTime() - row.startDate.getTime()) / 86_400_000) + 1;
  const leave = await prisma.$transaction(async (tx) => {
    const created = await tx.userLeave.create({
      data: {
        userId: row.userId,
        type: "SICK",
        status: "APPROVED",
        startDate: row.startDate,
        endDate: row.endDate,
        workDays: days,
        note: `SGK raporu · ${CASE_TYPES[row.caseType as CaseType] ?? row.caseType}${row.trackingNo ? ` · takip no ${row.trackingNo}` : ""}`,
        createdById: actorId,
        decidedById: actorId,
        decidedAt: new Date(),
      },
    });
    await tx.payrollSickReport.update({ where: { id }, data: { leaveId: created.id } });
    return created;
  });
  return { leaveId: leave.id };
}

// İşveren iletişim bilgileri
export type EmployerContactInput = {
  contactName: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
};

export async function getEmployerContact() {
  const row = await prisma.payrollEmployerContact.findUnique({ where: { id: 1 } });
  return {
    contactName: row?.contactName ?? null,
    phone: row?.phone ?? null,
    mobile: row?.mobile ?? null,
    email: row?.email ?? null,
    address: row?.address ?? null,
    updatedAt: row?.updatedAt ?? null,
  };
}

export async function saveEmployerContact(input: EmployerContactInput, actorId: number) {
  await prisma.payrollEmployerContact.upsert({
    where: { id: 1 },
    create: { id: 1, ...input, updatedById: actorId },
    update: { ...input, updatedById: actorId },
  });
  return getEmployerContact();
}
