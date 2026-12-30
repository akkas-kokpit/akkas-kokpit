/**
 * Bordroda yazan işveren bilgileri ve dönemin maaş ödeme tarihi.
 *
 * İki kaynak birleşir:
 * - Firma (grup şirketi) başına: ticari unvan, vergi dairesi / no, adres,
 *   maaş ödeme hesabı (PayrollWorkplace). Firması girilmemiş personel için
 *   "varsayılan" kayıt (companyId boş).
 * - Şube başına SGK işyeri (Tuba, E-Bildirge › İşyerleri, PayrollSgkWorkplace):
 *   SGK işyeri sicil no, şube adı, işyeri adresi. SGK sicili şubeye göre
 *   verildiği için bordroda kişinin SGK işyerininki yazar ve bordro şube
 *   (SGK işyeri) bazında ayrılır. Kişinin işyeri E-Bildirge'deki seçimle aynı
 *   kuralla bulunur (resolveSgkWorkplaces).
 */
import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { ensurePeriod, getPeriodSummary } from "./payroll.service.js";
import { normalizeIban } from "./payroll-bank.service.js";
import { resolveSgkWorkplaces, workplaceLabel } from "./payroll-sgk-workplace.service.js";

export type WorkplaceInput = {
  companyId: number | null;
  tradeName: string | null;
  taxOffice: string | null;
  taxNumber: string | null;
  address: string | null;
  bankName: string | null;
  bankIban: string | null;
  bankCorporateCode: string | null;
  bankBranchCode: string | null;
  bankAccountNo: string | null;
};

export type WorkplaceInfo = Omit<WorkplaceInput, "companyId">;

const EMPTY: WorkplaceInfo = {
  tradeName: null,
  taxOffice: null,
  taxNumber: null,
  address: null,
  bankName: null,
  bankIban: null,
  bankCorporateCode: null,
  bankBranchCode: null,
  bankAccountNo: null,
};

function pick(row: WorkplaceInfo | null | undefined): WorkplaceInfo {
  if (!row) return { ...EMPTY };
  return {
    tradeName: row.tradeName,
    taxOffice: row.taxOffice,
    taxNumber: row.taxNumber,
    address: row.address,
    bankName: row.bankName,
    bankIban: row.bankIban,
    bankCorporateCode: row.bankCorporateCode,
    bankBranchCode: row.bankBranchCode,
    bankAccountNo: row.bankAccountNo,
  };
}

/** Grup şirketleri ve varsayılan kayıt, bordro işyeri bilgileriyle */
export async function listWorkplaces() {
  const [companies, rows, counts, unassigned] = await Promise.all([
    prisma.groupCompany.findMany({ orderBy: { name: "asc" } }),
    prisma.payrollWorkplace.findMany(),
    prisma.personnelProfile.groupBy({
      by: ["companyId"],
      where: { companyId: { not: null }, user: { isActive: true, payrollWageCard: { isNot: null } } },
      _count: true,
    }),
    prisma.payrollWageCard.count({ where: { user: { isActive: true, OR: [{ profile: null }, { profile: { companyId: null } }] } } }),
  ]);
  const byCompany = new Map(rows.map((row) => [row.companyId, row]));
  const people = new Map(counts.map((row) => [row.companyId, row._count]));
  return {
    workplaces: [
      { companyId: null, companyName: null, personCount: unassigned, ...pick(byCompany.get(null)) },
      ...companies
        .filter((company) => company.isActive || byCompany.has(company.id) || people.has(company.id))
        .map((company) => ({
          companyId: company.id,
          companyName: company.name,
          personCount: people.get(company.id) ?? 0,
          ...pick(byCompany.get(company.id)),
        })),
    ],
  };
}

export async function saveWorkplace(input: WorkplaceInput, actorId: number) {
  const { companyId, ...data } = input;
  if (data.bankIban && !normalizeIban(data.bankIban)) {
    throw new AppError("Firma hesabı IBAN'ı geçersiz (kontrol basamağı tutmuyor).", { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code: "PAYROLL_IBAN_INVALID" });
  }
  if (companyId === null) {
    // companyId boş kayıt tek olmalı (benzersiz indeks boş değerleri ayırmaz)
    const existing = await prisma.payrollWorkplace.findFirst({ where: { companyId: null } });
    if (existing) await prisma.payrollWorkplace.update({ where: { id: existing.id }, data: { ...data, updatedById: actorId } });
    else await prisma.payrollWorkplace.create({ data: { ...data, companyId: null, updatedById: actorId } });
  } else {
    await prisma.groupCompany.findUniqueOrThrow({ where: { id: companyId } });
    await prisma.payrollWorkplace.upsert({
      where: { companyId },
      create: { ...data, companyId, updatedById: actorId },
      update: { ...data, updatedById: actorId },
    });
  }
  return listWorkplaces();
}

/**
 * Personelin firmasına göre işyeri bilgisi. Firmalı personelde yalnız o
 * firmanın kaydı kullanılır (başka işverenin SGK/vergi numarası yazılmasın);
 * unvan girilmemişse firma adı yazar. Firmasız personelde varsayılan kayıt.
 */
export async function workplaceResolver() {
  const rows = await prisma.payrollWorkplace.findMany();
  const fallback = pick(rows.find((row) => row.companyId === null));
  const byCompany = new Map(rows.filter((row) => row.companyId !== null).map((row) => [row.companyId!, pick(row)]));
  return (company: { id: number; name: string } | null): WorkplaceInfo & { companyName: string | null } => {
    if (!company) return { ...fallback, companyName: null };
    const own = byCompany.get(company.id) ?? { ...EMPTY };
    return { ...own, tradeName: own.tradeName ?? company.name, companyName: company.name };
  };
}

export type Employer = WorkplaceInfo & {
  companyName: string | null;
  /** SGK işyeri sicil no (26 hane), kişinin SGK işyerinden */
  sgkWorkplaceNo: string | null;
  /** Şube (SGK işyeri) adı, ör. "OSGB · MERKEZ" */
  branchName: string | null;
  /** Bordroyu bölmek için: aynı işyerindekiler aynı anahtarı alır */
  workplaceKey: string;
};

/**
 * Kişi başına işveren bilgisi: firma bilgileri + kişinin SGK işyeri (şube).
 * Unvan: firmanın ticari unvanı, yoksa SGK işyerindeki unvan, yoksa firma adı.
 * Adres: SGK işyerinin (şubenin) adresi, yoksa firmanınki.
 * Vergi no: SGK işyerinde girilmişse o, yoksa firmanınki.
 */
export async function employerResolver(userIds: number[]) {
  const [resolveFirm, sgkOf] = await Promise.all([workplaceResolver(), resolveSgkWorkplaces(userIds)]);
  const ids = [...new Set([...sgkOf.values()].filter((id): id is number => id !== null))];
  const rows = ids.length
    ? await prisma.payrollSgkWorkplace.findMany({ where: { id: { in: ids } }, include: { company: { select: { name: true } } } })
    : [];
  const byId = new Map(rows.map((row) => [row.id, row]));
  return (userId: number, company: { id: number; name: string } | null): Employer => {
    const firm = resolveFirm(company);
    const sgkId = sgkOf.get(userId) ?? null;
    const sgk = sgkId !== null ? byId.get(sgkId) : undefined;
    // Firmalı personelde firma kaydı yoksa resolveFirm firma adını unvan yapar; SGK unvanı daha doğru
    const firmHasOwnName = Boolean(firm.tradeName && firm.tradeName !== company?.name);
    return {
      ...firm,
      tradeName: (firmHasOwnName ? firm.tradeName : null) ?? sgk?.unvan ?? firm.tradeName,
      address: sgk?.adres ?? firm.address,
      taxNumber: sgk?.vergiNo ?? firm.taxNumber,
      sgkWorkplaceNo: sgk ? `${sgk.sicilNo}${sgk.kontrolNo}${sgk.araciNo}` : null,
      branchName: sgk ? workplaceLabel({ company: sgk.company?.name ?? null, name: sgk.name }) : null,
      workplaceKey: sgk ? `sgk:${sgk.id}` : `firma:${company?.id ?? "-"}`,
    };
  };
}

/** Dönemin maaş ödeme tarihi (boş: silinir) */
export async function setPaymentDate(year: number, month: number, paymentDate: string | null) {
  const period = await ensurePeriod(year, month);
  await prisma.payrollPeriod.update({
    where: { id: period.id },
    data: { paymentDate: paymentDate ? new Date(`${paymentDate}T00:00:00.000Z`) : null },
  });
  return getPeriodSummary(year, month);
}
