/**
 * Personel Rapor Sorgulama (DİA PER6000): SGK istirahat raporları.
 *
 * Raporlar elle girilir ya da SGK Vizite'ye bağlanınca SGK'dan alınır
 * (payroll-vizite.service.ts; şifre tutulmaz). "Onayla" işverenin çalışmadı/çalıştı
 * bildirimini kaydeder: SGK'dan gelen raporda bildirim SGK'ya da gönderilir,
 * elle girilen raporda aynı onay SGK Vizite'de ayrıca verilmelidir.
 * "İzin Oluştur" raporu onaylı İstirahat izni olarak açar. Puantaja dokunmaz
 * (puantaj başka ekranın işi): o aylarda fiş varsa yeniden hazırlanması gerektiğini
 * bildirir; fiş yoksa puantaj hazırlanınca rapor günleri zaten düşer.
 *
 * Kurallar (sick-report-rules.ts): aynı kişiye tarihleri çakışan rapor girilmez;
 * onay rapor bittikten sonra verilir; son gün bitiş ayını izleyen ayın 26'sı;
 * hastalıkta 2 gün ve daha kısa raporda bildirim aranmaz.
 */

import { access } from "node:fs/promises";

import { prisma } from "../../config/env.js";
import { todayInIstanbul } from "../../utils/istanbul-date.js";
import { documentFilePath, documentMimeFor, removeDocumentFile } from "../../utils/personnel-document-storage.js";
import { cleanFileName, isInlineViewable } from "../../utils/report-storage.js";
import { listSgkWorkplaces, resolveSgkWorkplaces, workplaceLabel } from "./payroll-sgk-workplace.service.js";
import { badRequest, notFound, person, personSelect } from "./payroll.service.js";
import {
  approvalDeadline,
  approvalRequired,
  canApproveOn,
  daysUntil,
  deadlineState,
  reportDays,
  type DeadlineState,
} from "./sick-report-rules.js";

export const CASE_TYPES = {
  HASTALIK: "Hastalık",
  IS_KAZASI: "İş Kazası",
  MESLEK_HASTALIGI: "Meslek Hastalığı",
  ANALIK: "Analık",
} as const;
export type CaseType = keyof typeof CASE_TYPES;
export type ReportStatus = "PENDING" | "APPROVED" | "CLOSED";

const name = { select: { firstName: true, lastName: true } } as const;
const include = {
  user: { select: personSelect },
  approvedBy: name,
  closedBy: name,
  createdBy: name,
  files: { select: { id: true, fileName: true, mimeType: true, size: true, createdAt: true }, orderBy: { id: "asc" as const } },
} as const;
type Row = Awaited<ReturnType<typeof prisma.payrollSickReport.findFirstOrThrow<{ include: typeof include }>>>;

const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
/** "2026-12-22" → "22.12.2026" */
const tr = (value: string) => value.split("-").reverse().join(".");
const full = (user: { firstName: string; lastName: string } | null) => (user ? `${user.firstName} ${user.lastName}` : null);

function toDate(value: string, label: string) {
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) badRequest(`${label} geçersiz.`, "PAYROLL_REPORT_DATE");
  return date;
}

function serialize(row: Row, today: string) {
  const startDate = day(row.startDate)!;
  const endDate = day(row.endDate)!;
  const days = reportDays(startDate, endDate);
  const required = approvalRequired(row.caseType, days);
  const deadline = required ? approvalDeadline(endDate) : null;
  return {
    id: row.id,
    person: person(row.user),
    caseType: row.caseType as CaseType,
    trackingNo: row.trackingNo,
    reportNo: row.reportNo,
    /** SGK Vizite'den geldiyse rapor kimliği: Onayla ve Okundu/Kapat SGK'ya da gider */
    medulaRaporId: row.medulaRaporId,
    sgkResult: row.sgkResult,
    sgkResultAt: row.sgkResultAt,
    facility: row.facility,
    treatment: row.treatment as "AYAKTA" | "YATARAK",
    startDate,
    endDate,
    returnDate: day(row.returnDate),
    days,
    /** İşverenin SGK'ya çalışmazlık bildirimi vermesi gerekir mi (hastalıkta ≤ 2 gün: hayır) */
    approvalRequired: required,
    /** Bildirim için son gün */
    deadline,
    /** Son güne kalan gün (onaylanmamış raporda) */
    daysLeft: deadline && row.status === "PENDING" ? daysUntil(today, deadline) : null,
    /** Rapor bitti mi: onay ancak bitişten sonra verilir */
    canApprove: canApproveOn(endDate, today),
    deadlineState: (row.status === "PENDING" ? deadlineState({ caseType: row.caseType, startDate, endDate, today }) : null) as DeadlineState | null,
    note: row.note,
    status: row.status as ReportStatus,
    didNotWork: row.didNotWork,
    approvedBy: full(row.approvedBy),
    approvedAt: row.approvedAt,
    closedBy: full(row.closedBy),
    closedAt: row.closedAt,
    leaveId: row.leaveId,
    /** Rapor belgeleri (PDF / fotoğraf) */
    files: row.files,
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
  /** Grup şirketi; 0 = firmasız işyerleri */
  companyId?: number;
  /** SGK işyeri (şube); 0 = işyeri bulunamayanlar */
  workplaceId?: number;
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
  const today = todayInIstanbul();
  // Şube = kişinin SGK işyeri (E-Bildirge ile aynı kural), ekip değil
  const [resolved, { workplaces }] = await Promise.all([
    resolveSgkWorkplaces([...new Set(rows.map((row) => row.userId))]),
    listSgkWorkplaces(),
  ]);
  const byId = new Map(workplaces.map((w) => [w.id, w]));
  const reports = rows
    .map((row) => {
      const w = byId.get(resolved.get(row.userId) ?? -1);
      return { ...serialize(row, today), workplace: w ? { id: w.id, companyId: w.companyId, label: workplaceLabel(w) } : null };
    })
    .filter((row) => query.companyId === undefined || (row.workplace?.companyId ?? 0) === query.companyId)
    .filter((row) => query.workplaceId === undefined || (row.workplace?.id ?? 0) === query.workplaceId);
  return {
    reports,
    reminders: await reminders(today),
    /** Firma ve Şube seçimi için SGK işyerleri */
    workplaces: workplaces
      .filter((w) => w.isActive)
      .map((w) => ({ id: w.id, companyId: w.companyId, company: w.company, name: w.name, label: workplaceLabel(w) })),
  };
}

/** Ekrandaki süzgeçten bağımsız: son günü yaklaşan ve geçen onaylanmamış raporlar */
export async function reminders(today: string) {
  const pending = await prisma.payrollSickReport.findMany({
    where: { status: "PENDING" },
    select: { caseType: true, startDate: true, endDate: true, user: { select: { firstName: true, lastName: true } } },
  });
  const soon: string[] = [];
  const overdue: string[] = [];
  for (const row of pending) {
    const state = deadlineState({ caseType: row.caseType, startDate: day(row.startDate)!, endDate: day(row.endDate)!, today });
    const label = `${row.user.firstName} ${row.user.lastName} (son gün ${tr(approvalDeadline(day(row.endDate)!))})`;
    if (state === "OVERDUE") overdue.push(label);
    if (state === "SOON") soon.push(label);
  }
  return { soon, overdue };
}

/** Aynı kişinin tarihleri çakışan başka raporu */
async function overlapping(userId: number, startDate: Date, endDate: Date, exceptId: number | null) {
  return prisma.payrollSickReport.findFirst({
    where: {
      userId,
      startDate: { lte: endDate },
      endDate: { gte: startDate },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { startDate: true, endDate: true, trackingNo: true },
  });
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

async function dataOf(input: ReportInput, id: number | null) {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  const startDate = toDate(input.startDate, "Başlangıç tarihi");
  const endDate = toDate(input.endDate, "Bitiş tarihi");
  if (endDate < startDate) badRequest("Bitiş tarihi başlangıçtan önce olamaz.", "PAYROLL_REPORT_DATE");
  const returnDate = input.returnDate ? toDate(input.returnDate, "İşbaşı tarihi") : null;
  if (returnDate && returnDate <= endDate) badRequest("İşbaşı tarihi rapor bitişinden sonra olmalı.", "PAYROLL_REPORT_DATE");
  const clash = await overlapping(input.userId, startDate, endDate, id);
  if (clash) {
    badRequest(
      `Kişinin bu tarihlerle çakışan raporu var (${tr(day(clash.startDate)!)} – ${tr(day(clash.endDate)!)}${clash.trackingNo ? `, takip no ${clash.trackingNo}` : ""}). Aynı günler iki raporda olamaz.`,
      "PAYROLL_REPORT_OVERLAP",
    );
  }
  const same = input.trackingNo
    ? await prisma.payrollSickReport.findFirst({ where: { trackingNo: input.trackingNo }, select: { id: true } })
    : null;
  return { same: same?.id ?? null, data: { ...input, startDate, endDate, returnDate } };
}

export async function createReport(input: ReportInput, actorId: number) {
  const { same, data } = await dataOf(input, null);
  if (same) badRequest("Bu rapor takip numarasıyla kayıt var.", "PAYROLL_REPORT_DUPLICATE");
  const row = await prisma.payrollSickReport.create({ data: { ...data, createdById: actorId }, include });
  return serialize(row, todayInIstanbul());
}

async function find(id: number) {
  const row = await prisma.payrollSickReport.findUnique({ where: { id } });
  if (!row) notFound("Rapor bulunamadı.", "PAYROLL_REPORT_NOT_FOUND");
  return row;
}

export async function updateReport(id: number, input: ReportInput) {
  const row = await find(id);
  if (row.status !== "PENDING") badRequest("Onaylanmış ya da kapatılmış rapor değiştirilemez.", "PAYROLL_REPORT_LOCKED");
  const { same, data } = await dataOf(input, id);
  if (same && same !== id) badRequest("Bu rapor takip numarasıyla kayıt var.", "PAYROLL_REPORT_DUPLICATE");
  const updated = await prisma.payrollSickReport.update({ where: { id }, data, include });
  return serialize(updated, todayInIstanbul());
}

export async function deleteReports(ids: number[]) {
  const rows = await prisma.payrollSickReport.findMany({ where: { id: { in: ids } } });
  const locked = rows.filter((row) => row.status !== "PENDING");
  if (locked.length) badRequest("Onaylanmış ya da kapatılmış rapor silinemez.", "PAYROLL_REPORT_LOCKED");
  const files = await prisma.payrollSickReportFile.findMany({ where: { reportId: { in: rows.map((row) => row.id) } }, select: { storedName: true } });
  await prisma.payrollSickReport.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
  await Promise.all(files.map((file) => removeDocumentFile(file.storedName)));
  return { deleted: rows.length };
}

/** Onayla: işverenin "çalışmadı / çalıştı" bildirimi */
export async function approveReports(ids: number[], didNotWork: boolean, actorId: number) {
  const rows = await prisma.payrollSickReport.findMany({ where: { id: { in: ids } } });
  const notPending = rows.filter((row) => row.status !== "PENDING");
  if (notPending.length) badRequest("Yalnız onaylanmayan raporlar onaylanabilir.", "PAYROLL_REPORT_STATUS");
  // Bildirim rapor bittikten sonra verilir
  const today = todayInIstanbul();
  const running = rows.filter((row) => !canApproveOn(day(row.endDate)!, today));
  if (running.length) {
    const users = await prisma.user.findMany({
      where: { id: { in: running.map((row) => row.userId) } },
      select: { id: true, firstName: true, lastName: true },
    });
    const nameOf = new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`]));
    const list = running.map((row) => `${nameOf.get(row.userId) ?? row.userId} (bitiş ${tr(day(row.endDate)!)})`).join(", ");
    badRequest(`Rapor bitmeden çalışmazlık bildirimi verilemez: ${list}. Bitişten sonraki gün onaylayın.`, "PAYROLL_REPORT_NOT_ENDED");
  }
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
  return { leaveId: leave.id, timesheets: await timesheetsToRefresh(row.userId, row.startDate, row.endDate) };
}

export type TimesheetNotice = {
  year: number;
  month: number;
  /** stale: fiş var, yeniden hazırlanmalı; manual: elle değiştirilmiş; approved: onaylı; closed: dönem kapalı; none: fiş yok */
  result: "stale" | "manual" | "approved" | "closed" | "none";
};

/** Rapor günlerinin düşmesi için hangi ayın puantajına bakılmalı (yalnız okur) */
async function timesheetsToRefresh(userId: number, start: Date, end: Date) {
  const notices: TimesheetNotice[] = [];
  let y = start.getUTCFullYear();
  let mo = start.getUTCMonth() + 1;
  while (y * 12 + mo <= end.getUTCFullYear() * 12 + end.getUTCMonth() + 1) {
    const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year: y, month: mo } } });
    const sheet = period
      ? await prisma.payrollTimesheet.findUnique({ where: { periodId_userId: { periodId: period.id, userId } }, select: { isManual: true, status: true } })
      : null;
    const result: TimesheetNotice["result"] = !period || !sheet
      ? "none"
      : period.status === "CLOSED"
        ? "closed"
        : sheet.status === "APPROVED"
          ? "approved"
          : sheet.isManual
            ? "manual"
            : "stale";
    notices.push({ year: y, month: mo, result });
    mo += 1;
    if (mo > 12) {
      mo = 1;
      y += 1;
    }
  }
  return notices;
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

// ---------------------------------------------------------------------------
// Rapor belgesi (PDF / fotoğraf). Sağlık bilgisi: yükleme, açılış ve silme
// PayrollSickReportFileLog'a yazılır (personel modülünün kayıtlarına dokunulmaz).
// ---------------------------------------------------------------------------

type UploadedFile = { originalname: string; filename: string; size: number };

export async function addReportFile(reportId: number, file: UploadedFile, actorId: number) {
  const report = await prisma.payrollSickReport.findUnique({ where: { id: reportId }, select: { id: true, userId: true } });
  if (!report) {
    await removeDocumentFile(file.filename);
    notFound("Rapor bulunamadı.", "PAYROLL_REPORT_NOT_FOUND");
  }
  const count = await prisma.payrollSickReportFile.count({ where: { reportId } });
  if (count >= 10) {
    await removeDocumentFile(file.filename);
    badRequest("Bir rapora en fazla 10 belge eklenebilir.", "PAYROLL_REPORT_FILE_LIMIT");
  }
  const fileName = cleanFileName(file.originalname);
  // Tür, tarayıcının söylediğinden değil uzantıdan (yüklemede izin verilen türler)
  const mimeType = documentMimeFor(file.filename) ?? "application/octet-stream";
  const row = await prisma.payrollSickReportFile.create({
    data: { reportId, fileName, storedName: file.filename, mimeType, size: file.size, uploadedById: actorId },
    select: { id: true, fileName: true, mimeType: true, size: true, createdAt: true },
  });
  await prisma.payrollSickReportFileLog.create({
    data: { fileId: row.id, reportId, targetUserId: report.userId, viewerId: actorId, action: "UPLOAD", fileName },
  });
  return row;
}

async function findFile(reportId: number, fileId: number) {
  const row = await prisma.payrollSickReportFile.findFirst({
    where: { id: fileId, reportId },
    include: { report: { select: { userId: true } } },
  });
  if (!row) notFound("Rapor belgesi bulunamadı.", "PAYROLL_REPORT_FILE_NOT_FOUND");
  return row;
}

export async function getReportFile(reportId: number, fileId: number, actorId: number) {
  const row = await findFile(reportId, fileId);
  const path = documentFilePath(row.storedName);
  try {
    await access(path);
  } catch {
    notFound("Belge dosyası bulunamadı.", "PAYROLL_REPORT_FILE_MISSING");
  }
  await prisma.payrollSickReportFileLog.create({
    data: { fileId: row.id, reportId, targetUserId: row.report.userId, viewerId: actorId, action: "VIEW", fileName: row.fileName },
  });
  return { path, fileName: row.fileName, mimeType: row.mimeType, inline: isInlineViewable(row.mimeType) };
}

export async function deleteReportFile(reportId: number, fileId: number, actorId: number) {
  const row = await findFile(reportId, fileId);
  await prisma.$transaction([
    prisma.payrollSickReportFile.delete({ where: { id: row.id } }),
    prisma.payrollSickReportFileLog.create({
      data: { fileId: row.id, reportId, targetUserId: row.report.userId, viewerId: actorId, action: "DELETE", fileName: row.fileName },
    }),
  ]);
  await removeDocumentFile(row.storedName);
  return { deleted: 1 };
}
