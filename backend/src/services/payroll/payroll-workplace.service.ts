/**
 * Bordroda yazan işveren / işyeri bilgileri (ticari unvan, SGK işyeri sicil
 * no, vergi dairesi ve no, adres) ve dönemin maaş ödeme tarihi.
 *
 * - Bilgiler grup şirketi başına tutulur; personelin Kişi Kartı'ndaki firması
 *   hangisiyse bordrosunda o yazar.
 * - Firması girilmemiş personel için "varsayılan" kayıt (companyId boş) kullanılır.
 */
import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { ensurePeriod, getPeriodSummary } from "./payroll.service.js";
import { normalizeIban } from "./payroll-bank.service.js";

export type WorkplaceInput = {
  companyId: number | null;
  tradeName: string | null;
  sgkWorkplaceNo: string | null;
  taxOffice: string | null;
  taxNumber: string | null;
  address: string | null;
  bankName: string | null;
  bankIban: string | null;
};

export type WorkplaceInfo = Omit<WorkplaceInput, "companyId">;

const EMPTY: WorkplaceInfo = {
  tradeName: null,
  sgkWorkplaceNo: null,
  taxOffice: null,
  taxNumber: null,
  address: null,
  bankName: null,
  bankIban: null,
};

function pick(row: WorkplaceInfo | null | undefined): WorkplaceInfo {
  if (!row) return { ...EMPTY };
  return {
    tradeName: row.tradeName,
    sgkWorkplaceNo: row.sgkWorkplaceNo,
    taxOffice: row.taxOffice,
    taxNumber: row.taxNumber,
    address: row.address,
    bankName: row.bankName,
    bankIban: row.bankIban,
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

/** Dönemin maaş ödeme tarihi (boş: silinir) */
export async function setPaymentDate(year: number, month: number, paymentDate: string | null) {
  const period = await ensurePeriod(year, month);
  await prisma.payrollPeriod.update({
    where: { id: period.id },
    data: { paymentDate: paymentDate ? new Date(`${paymentDate}T00:00:00.000Z`) : null },
  });
  return getPeriodSummary(year, month);
}
