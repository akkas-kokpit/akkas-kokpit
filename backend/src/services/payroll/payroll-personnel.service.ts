/**
 * Bordro Personel Kartı (DİA PER1001) ve F sekmesi sabit kazanç-kesintiler.
 *
 * Kimlik ve iletişim bilgileri (TC, IBAN, doğum tarihi, adres…) Kişi Kartı'nda
 * (PersonnelProfile) kalır; burada yalnız okunur ve şifreli alanlar
 * gösterilmez. Bordroya / SGK'ya özgü alanlar PayrollPersonnelCard'da tutulur.
 */

import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { money, toFixed2 } from "./money.js";
import { disabilityDegreeOf, recalculateUsers } from "./payroll.service.js";

function notFound(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code });
}

const dateOnly = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);
const toDate = (value: string | null | undefined) => (value ? new Date(`${value}T00:00:00Z`) : null);

export type ListItem = Record<string, string>;

export type PersonnelCardInput = {
  authCode: string | null;
  departmentCode: string | null;
  taxOffice: string | null;
  taxNumber: string | null;
  profession: string | null;
  sgkNumber: string | null;
  insuranceGroup: string;
  entryBarcode: string | null;
  exitBarcode: string | null;
  exitReasonSgk: string | null;
  exitReasonIskur: string | null;
  school: string | null;
  schoolDepartment: string | null;
  graduationDate: string | null;
  groupCode: string | null;
  specialCode: string | null;
  accountCode: string | null;
  agencyAccount: string | null;
  kvkkConsent: boolean;
  militaryStatus: string | null;
  educationLevel: string | null;
  applyDisabilityDeduction: boolean;
  /** Rapordaki çalışma gücü kaybı oranı (%) */
  disabilityRate: number | null;
  disabilityReportDate: string | null;
  disabilityReportUntil: string | null;
  dependentDisabilityDegree: number;
  /** En az %70 engelli ya da süreğen hastalıklı çocuk: yılda 10 gün ücretli izin */
  disabledChildCare: boolean;
  exConvict: boolean;
  terrorVictim: boolean;
  contractType: string;
  contractEndDate: string | null;
  transferredFrom: string | null;
  candidate: string | null;
  seniorityDate: string | null;
  leaveSeniorityDate: string | null;
  roles: string | null;
  position: string | null;
  location: string | null;
  fatherName: string | null;
  motherName: string | null;
  birthPlace: string | null;
  nationality: string | null;
  idSerialNo: string | null;
  spouseWorking: boolean;
  childrenCount: number;
  kbs: ListItem | null;
  education: ListItem[];
  experience: ListItem[];
};

/** Serbest metin alanları (boş = null) */
const TEXT_FIELDS = [
  "authCode",
  "departmentCode",
  "taxOffice",
  "taxNumber",
  "profession",
  "sgkNumber",
  "entryBarcode",
  "exitBarcode",
  "exitReasonSgk",
  "exitReasonIskur",
  "school",
  "schoolDepartment",
  "groupCode",
  "specialCode",
  "accountCode",
  "agencyAccount",
  "militaryStatus",
  "educationLevel",
  "transferredFrom",
  "candidate",
  "roles",
  "position",
  "location",
  "fatherName",
  "motherName",
  "birthPlace",
  "nationality",
  "idSerialNo",
] as const;

function serializeCard(card: NonNullable<Awaited<ReturnType<typeof prisma.payrollPersonnelCard.findUnique>>>) {
  const { userId: _userId, updatedById: _updatedById, createdAt: _createdAt, ...rest } = card;
  return {
    ...rest,
    graduationDate: dateOnly(card.graduationDate),
    contractEndDate: dateOnly(card.contractEndDate),
    disabilityReportDate: dateOnly(card.disabilityReportDate),
    disabilityReportUntil: dateOnly(card.disabilityReportUntil),
    seniorityDate: dateOnly(card.seniorityDate),
    leaveSeniorityDate: dateOnly(card.leaveSeniorityDate),
    kbs: (card.kbs as ListItem | null) ?? null,
    education: (card.education as ListItem[] | null) ?? [],
    experience: (card.experience as ListItem[] | null) ?? [],
  };
}

/** Kartı olmayan kişi için boş kart (kişi kartındaki bilgilerden doldurulur) */
function emptyCard(defaults: { fatherName: string | null; motherName: string | null; childrenCount: number; jobTitle: string | null }) {
  return {
    authCode: null,
    departmentCode: null,
    taxOffice: null,
    taxNumber: null,
    profession: defaults.jobTitle,
    sgkNumber: null,
    insuranceGroup: "SIGORTALI",
    entryBarcode: null,
    exitBarcode: null,
    exitReasonSgk: null,
    exitReasonIskur: null,
    school: null,
    schoolDepartment: null,
    graduationDate: null,
    groupCode: null,
    specialCode: null,
    accountCode: null,
    agencyAccount: null,
    kvkkConsent: false,
    militaryStatus: null,
    educationLevel: null,
    applyDisabilityDeduction: true,
    disabilityRate: null,
    disabilityReportDate: null,
    disabilityReportUntil: null,
    dependentDisabilityDegree: 0,
    disabledChildCare: false,
    exConvict: false,
    terrorVictim: false,
    contractType: "INDEFINITE",
    contractEndDate: null,
    transferredFrom: null,
    candidate: null,
    seniorityDate: null,
    leaveSeniorityDate: null,
    roles: null,
    position: defaults.jobTitle,
    location: null,
    fatherName: defaults.fatherName,
    motherName: defaults.motherName,
    birthPlace: null,
    nationality: "TC",
    idSerialNo: null,
    spouseWorking: false,
    childrenCount: defaults.childrenCount,
    kbs: null,
    education: [] as ListItem[],
    experience: [] as ListItem[],
    updatedAt: null as Date | null,
  };
}

export async function getPersonnelCard(userId: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      isActive: true,
      teamMemberships: { select: { team: { select: { name: true } } } },
      profile: {
        select: {
          birthDate: true,
          gender: true,
          maritalStatus: true,
          bloodType: true,
          employmentStatus: true,
          actualStartDate: true,
          officialStartDate: true,
          leaveDate: true,
          leaveReason: true,
          workType: true,
          workLocation: true,
          personalPhone: true,
          address: true,
          tcNoEnc: true,
          ibanEnc: true,
          company: { select: { name: true } },
          jobTitle: { select: { nameTr: true } },
          dependents: { select: { relation: true, fullName: true, birthDate: true } },
        },
      },
      payrollPersonnelCard: true,
      payrollWageCard: true,
      payrollRecurring: { orderBy: { id: "asc" } },
      payrollSlips: { select: { period: { select: { year: true, month: true } } } },
    },
  });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");

  const p = user.profile;
  const dependents = p?.dependents ?? [];
  const byRelation = (relation: string) => dependents.filter((item) => item.relation === relation);
  const ids = await prisma.user.findMany({
    where: { OR: [{ isActive: true }, { payrollWageCard: { isNot: null } }] },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  const index = ids.findIndex((item) => item.id === userId);

  return {
    person: {
      id: user.id,
      sicilNo: String(user.id).padStart(8, "0"),
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      isActive: user.isActive,
      department: [...new Set(user.teamMemberships.map(({ team }) => team.name))].join(", ") || null,
      company: p?.company?.name ?? null,
      jobTitle: p?.jobTitle?.nameTr ?? null,
    },
    profile: {
      birthDate: dateOnly(p?.birthDate),
      gender: p?.gender ?? null,
      maritalStatus: p?.maritalStatus ?? null,
      bloodType: p?.bloodType ?? null,
      employmentStatus: p?.employmentStatus ?? "WORKING",
      actualStartDate: dateOnly(p?.actualStartDate),
      officialStartDate: dateOnly(p?.officialStartDate),
      leaveDate: dateOnly(p?.leaveDate),
      leaveReason: p?.leaveReason ?? null,
      workType: p?.workType ?? null,
      workLocation: p?.workLocation ?? null,
      personalPhone: p?.personalPhone ?? null,
      address: p?.address ?? null,
      hasTcNo: Boolean(p?.tcNoEnc),
      hasIban: Boolean(p?.ibanEnc),
      spouse: byRelation("SPOUSE")[0]?.fullName ?? null,
      children: byRelation("CHILD").map((item) => ({ name: item.fullName, birthDate: dateOnly(item.birthDate) })),
    },
    card: user.payrollPersonnelCard
      ? serializeCard(user.payrollPersonnelCard)
      : emptyCard({
          fatherName: byRelation("FATHER")[0]?.fullName ?? null,
          motherName: byRelation("MOTHER")[0]?.fullName ?? null,
          childrenCount: byRelation("CHILD").length,
          jobTitle: p?.jobTitle?.nameTr ?? null,
        }),
    hasCard: Boolean(user.payrollPersonnelCard),
    wageCard: user.payrollWageCard
      ? {
          paymentMethod: user.payrollWageCard.paymentMethod,
          monthlyGross: user.payrollWageCard.monthlyGross.toFixed(2),
          monthlyNet: user.payrollWageCard.monthlyNet ? user.payrollWageCard.monthlyNet.toFixed(2) : null,
          besEnrolled: user.payrollWageCard.besEnrolled,
          disabilityDegree: user.payrollWageCard.disabilityDegree,
          treasuryDiscount: user.payrollWageCard.treasuryDiscount,
          openingTaxBase: user.payrollWageCard.openingTaxBase.toFixed(2),
          openingYear: user.payrollWageCard.openingYear,
          openingMonth: user.payrollWageCard.openingMonth,
          note: user.payrollWageCard.note,
          isActive: user.payrollWageCard.isActive,
          updatedAt: user.payrollWageCard.updatedAt,
        }
      : null,
    lastPayroll:
      user.payrollSlips
        .map((slip) => slip.period)
        .sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month))
        .map((item) => `${item.year}-${String(item.month).padStart(2, "0")}`)[0] ?? null,
    recurring: user.payrollRecurring.map((item) => ({
      id: item.id,
      kind: item.kind,
      title: item.title,
      amount: toFixed2(money(item.amount.toFixed(2))),
      fromMonth: item.fromMonth,
      toMonth: item.toMonth,
      note: item.note,
    })),
    previousId: ids[index - 1]?.id ?? null,
    nextId: ids[index + 1]?.id ?? null,
  };
}

export async function savePersonnelCard(userId: number, input: PersonnelCardInput, actorId: number) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  const text = Object.fromEntries(TEXT_FIELDS.map((key) => [key, input[key] ?? null]));
  const data: Omit<Prisma.PayrollPersonnelCardUncheckedCreateInput, "userId"> = {
    ...text,
    insuranceGroup: input.insuranceGroup,
    contractType: input.contractType,
    kvkkConsent: input.kvkkConsent,
    applyDisabilityDeduction: input.applyDisabilityDeduction,
    disabilityRate: input.disabilityRate,
    disabilityReportDate: toDate(input.disabilityReportDate),
    disabilityReportUntil: toDate(input.disabilityReportUntil),
    dependentDisabilityDegree: input.dependentDisabilityDegree,
    disabledChildCare: input.disabledChildCare,
    exConvict: input.exConvict,
    terrorVictim: input.terrorVictim,
    spouseWorking: input.spouseWorking,
    childrenCount: input.childrenCount,
    graduationDate: toDate(input.graduationDate),
    contractEndDate: toDate(input.contractEndDate),
    seniorityDate: toDate(input.seniorityDate),
    leaveSeniorityDate: toDate(input.leaveSeniorityDate),
    kbs: input.kbs ?? undefined,
    education: input.education,
    experience: input.experience,
    updatedById: actorId,
  };
  const previous = await prisma.payrollPersonnelCard.findUnique({
    where: { userId },
    select: {
      insuranceGroup: true,
      applyDisabilityDeduction: true,
      disabilityRate: true,
      disabilityReportUntil: true,
      dependentDisabilityDegree: true,
    },
  });
  await prisma.payrollPersonnelCard.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
  // Rapordaki oran girildiyse Ücret Kartı'ndaki derece de ona göre
  if (input.disabilityRate != null) {
    await prisma.payrollWageCard.updateMany({
      where: { userId },
      data: { disabilityDegree: disabilityDegreeOf(input.disabilityRate) },
    });
  }
  const groupChanged = (previous?.insuranceGroup ?? "SIGORTALI") !== input.insuranceGroup;
  if (groupChanged) await syncPartTimeReason(userId, input.insuranceGroup === "KISMI");
  const disabilityChanged =
    (previous?.applyDisabilityDeduction ?? true) !== input.applyDisabilityDeduction ||
    (previous?.disabilityRate ?? null) !== input.disabilityRate ||
    (dateOnly(previous?.disabilityReportUntil ?? null) ?? null) !== (input.disabilityReportUntil ?? null) ||
    (previous?.dependentDisabilityDegree ?? 0) !== input.dependentDisabilityDegree;
  // Sigorta grubu ya da engellilik değişti: açık aylardaki bordrolar yeniden hesaplanır
  if (groupChanged || disabilityChanged) await recalculateOpenMonths(userId);
  return getPersonnelCard(userId);
}

export const INSURANCE_GROUP_CODES = ["SIGORTALI", "EMEKLI", "CIRAK", "STAJYER", "YABANCI", "KISMI"] as const;
export type InsuranceGroupCode = (typeof INSURANCE_GROUP_CODES)[number];

/**
 * Ücret Kartları'ndan sigorta grubu (Personel Kartı'ndaki "Sigorta Grubu" ile aynı alan).
 * Değiştiyse açık aylardaki bordrolar yeniden hesaplanır.
 */
export async function setInsuranceGroup(userId: number, group: InsuranceGroupCode, actorId: number) {
  const previous = await prisma.payrollPersonnelCard.findUnique({ where: { userId }, select: { insuranceGroup: true } });
  if ((previous?.insuranceGroup ?? "SIGORTALI") === group) return;
  await prisma.payrollPersonnelCard.upsert({
    where: { userId },
    create: { userId, insuranceGroup: group, updatedById: actorId },
    update: { insuranceGroup: group, updatedById: actorId },
  });
  await syncPartTimeReason(userId, group === "KISMI");
  await recalculateOpenMonths(userId);
}

/**
 * Kısmi süreliye geçince (ya da çıkınca) açık aylardaki puantajlarda
 * devamsızlık nedeni 15 ↔ 06 Kısmi istihdam çevrilir. Elle seçilmiş başka
 * nedenlere dokunulmaz.
 */
async function syncPartTimeReason(userId: number, partTime: boolean) {
  await prisma.payrollTimesheet.updateMany({
    where: {
      userId,
      period: { status: { not: "CLOSED" } },
      missingDayReason: partTime ? "15" : "06",
    },
    data: { missingDayReason: partTime ? "06" : "15" },
  });
}

/** Kişinin kapanmamış aylardaki bordrolarını, her yılın ilk açık ayından başlayarak yeniden hesaplar */
async function recalculateOpenMonths(userId: number) {
  const open = await prisma.payrollSlip.findMany({
    where: { userId, period: { status: { not: "CLOSED" } } },
    select: { period: { select: { year: true, month: true } } },
  });
  const firstMonth = new Map<number, number>();
  for (const { period } of open) firstMonth.set(period.year, Math.min(firstMonth.get(period.year) ?? 12, period.month));
  for (const [year, month] of [...firstMonth.entries()].sort(([a], [b]) => a - b)) {
    await recalculateUsers(year, month, [userId]);
  }
}

// ---------------------------------------------------------------------------
// F Sabit kazanç-kesintiler
// ---------------------------------------------------------------------------

export type RecurringInput = {
  kind: "GROSS_EARNING" | "NET_EARNING" | "NET_DEDUCTION";
  title: string;
  amount: string;
  fromMonth: string;
  toMonth: string | null;
  note: string | null;
};

export async function createRecurring(userId: number, input: RecurringInput, actorId: number) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  await prisma.payrollRecurringAdjustment.create({ data: { userId, ...input, createdById: actorId } });
  return getPersonnelCard(userId);
}

export async function deleteRecurring(userId: number, id: number) {
  const row = await prisma.payrollRecurringAdjustment.findFirst({ where: { id, userId } });
  if (!row) notFound("Kayıt bulunamadı.", "PAYROLL_RECURRING_NOT_FOUND");
  // Geçmiş aylara eklenmiş kalemler kalır (bağlantısı kopar); yeni aylara eklenmez
  await prisma.payrollRecurringAdjustment.delete({ where: { id } });
  return getPersonnelCard(userId);
}

/**
 * Bir dönemin fişlerine, o ay geçerli sabit kazanç-kesintileri ekler.
 * Aynı kalem aynı aya iki kez eklenmez.
 */
export async function applyRecurringAdjustments(periodId: number, year: number, month: number, userIds: number[]) {
  if (userIds.length === 0) return 0;
  const key = `${year}-${String(month).padStart(2, "0")}`;
  const [items, existing] = await Promise.all([
    prisma.payrollRecurringAdjustment.findMany({
      where: { userId: { in: userIds }, fromMonth: { lte: key }, OR: [{ toMonth: null }, { toMonth: { gte: key } }] },
    }),
    prisma.payrollAdjustment.findMany({
      where: { periodId, userId: { in: userIds }, recurringId: { not: null } },
      select: { recurringId: true },
    }),
  ]);
  const done = new Set(existing.map((row) => row.recurringId));
  const fresh = items.filter((item) => !done.has(item.id));
  if (fresh.length === 0) return 0;
  await prisma.payrollAdjustment.createMany({
    data: fresh.map((item) => ({
      periodId,
      userId: item.userId,
      kind: item.kind,
      title: item.title,
      amount: item.amount,
      note: item.note,
      recurringId: item.id,
      createdById: item.createdById,
    })),
  });
  return fresh.length;
}
