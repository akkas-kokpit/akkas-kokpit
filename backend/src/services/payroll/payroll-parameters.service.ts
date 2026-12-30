/**
 * Personel Parametreleri (DİA PER3000 Personel Parametre Listesi / PER3001 Personel Parametresi).
 *
 * - Bordro hesabının bütün yasal rakamları burada tutulur; kodda rakam yoktur.
 * - Tanım firma (GENEL = tüm firmalar), şube (SGK işyeri) ve departmana göre yıl yıl yapılır.
 *   Hesap kişiye uyan en özel aktif tanımla yapılır (constants/payroll-params.ts → findParameterSet).
 * - Tanımlar sunucu açılırken belleğe yüklenir; her kayıt ve silmede yeniden yüklenir.
 * - Her ekleme, değişiklik ve silme işlem kaydına (AuditLog, modül PAYROLL) yazılır.
 */

import { prisma } from "../../config/env.js";
import {
  INSURANCE_GROUPS,
  setParameterSets,
  toYearParams,
  type AllowanceValues,
  type IncomeTaxRow,
  type InsuranceRow,
  type NoticePeriod,
  type ParameterScope,
  type ParameterSet,
  type ParameterValues,
  type SocialValues, DISABLED_QUOTA_DEFAULTS, SOCIAL_DEFAULTS } from "../../constants/payroll-params.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { auditJoin, writeAudit } from "../../utils/audit.js";
import { AppError } from "../../errors/app-error.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { listSgkWorkplaces, resolveSgkWorkplaces, workplaceLabel } from "./payroll-sgk-workplace.service.js";

// payroll.service.ts'i içe aktarmaz (o bu dosyayı kullanıyor; döngü olmasın)
function badRequest(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });
}
function notFound(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code });
}

const name = { select: { firstName: true, lastName: true } } as const;
const include = {
  company: { select: { id: true, name: true } },
  workplace: { select: { id: true, name: true, company: { select: { name: true } } } },
  createdBy: name,
  updatedBy: name,
} as const;
type Row = Prisma.PayrollParameterSetGetPayload<{ include: typeof include }>;

function toSet(row: Pick<Row, "id" | "year" | "companyId" | "workplaceId" | "department" | "isActive" | "values" | "incomeTax" | "insurance" | "notice" | "allowances" | "social" | "updatedAt">): ParameterSet {
  return {
    id: row.id,
    year: row.year,
    companyId: row.companyId,
    workplaceId: row.workplaceId,
    department: row.department,
    isActive: row.isActive,
    values: row.values as unknown as ParameterValues,
    incomeTax: row.incomeTax as unknown as IncomeTaxRow[],
    insurance: row.insurance as unknown as InsuranceRow[],
    notice: row.notice as unknown as NoticePeriod[],
    allowances: { ...DISABLED_QUOTA_DEFAULTS, ...(row.allowances as object) } as AllowanceValues,
    social: { ...SOCIAL_DEFAULTS, ...(row.social as object) } as SocialValues,
    updatedAt: row.updatedAt,
  };
}

/** Tanımları belleğe yükler (sunucu açılışında ve her değişiklikte) */
export async function loadPayrollParameters() {
  const rows = await prisma.payrollParameterSet.findMany();
  setParameterSets(rows.map(toSet));
  return rows.length;
}

/** Kişilerin parametre kapsamı: firma, SGK işyeri (şube), Personel Kartı departmanı */
export async function parameterScopes(userIds: number[]): Promise<Map<number, ParameterScope>> {
  const result = new Map<number, ParameterScope>();
  if (userIds.length === 0) return result;
  const [users, workplaces] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, profile: { select: { companyId: true } }, payrollPersonnelCard: { select: { departmentCode: true } } },
    }),
    resolveSgkWorkplaces(userIds),
  ]);
  for (const user of users) {
    result.set(user.id, {
      companyId: user.profile?.companyId ?? null,
      workplaceId: workplaces.get(user.id) ?? null,
      department: user.payrollPersonnelCard?.departmentCode?.trim() || null,
    });
  }
  return result;
}

function scopeLabel(row: Pick<Row, "company" | "workplace" | "department">) {
  return [
    row.company?.name ?? "GENEL",
    row.workplace ? workplaceLabel({ company: row.workplace.company?.name ?? null, name: row.workplace.name }) : "Tüm şubeler",
    row.department ?? "Tüm departmanlar",
  ].join(" · ");
}

const full = (u: { firstName: string; lastName: string } | null) => (u ? `${u.firstName} ${u.lastName}` : null);

function serialize(row: Row) {
  const set = toSet(row);
  return {
    id: row.id,
    year: row.year,
    companyId: row.companyId,
    company: row.company?.name ?? null,
    workplaceId: row.workplaceId,
    workplace: row.workplace ? workplaceLabel({ company: row.workplace.company?.name ?? null, name: row.workplace.name }) : null,
    department: row.department,
    description: row.description,
    isActive: row.isActive,
    values: set.values,
    incomeTax: set.incomeTax,
    insurance: set.insurance,
    notice: set.notice,
    allowances: set.allowances,
    social: set.social,
    createdBy: full(row.createdBy),
    updatedBy: full(row.updatedBy),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Liste (PER3000): firma (yoksa tümü; 0 = GENEL), aktif/pasif, yıl */
export async function listParameterSets(query: { companyId?: number; status: "active" | "passive" | "all"; year?: number }) {
  const rows = await prisma.payrollParameterSet.findMany({
    where: {
      ...(query.companyId === undefined ? {} : { companyId: query.companyId === 0 ? null : query.companyId }),
      ...(query.status === "all" ? {} : { isActive: query.status === "active" }),
      ...(query.year ? { year: query.year } : {}),
    },
    include,
    orderBy: [{ year: "desc" }, { companyId: "asc" }, { workplaceId: "asc" }, { id: "asc" }],
  });
  const { workplaces, companies } = await listSgkWorkplaces();
  const departments = await prisma.payrollPersonnelCard.findMany({
    where: { departmentCode: { not: null } },
    select: { departmentCode: true },
    distinct: ["departmentCode"],
  });
  return {
    rows: rows.map(serialize),
    companies,
    workplaces: workplaces.filter((w) => w.isActive).map((w) => ({ id: w.id, companyId: w.companyId, label: workplaceLabel(w) })),
    departments: departments.map((d) => d.departmentCode!.trim()).filter(Boolean).sort((a, b) => a.localeCompare(b, "tr")),
    insuranceGroups: INSURANCE_GROUPS,
  };
}

async function find(id: number) {
  const row = await prisma.payrollParameterSet.findUnique({ where: { id }, include });
  if (!row) notFound("Parametre tanımı bulunamadı.", "PAYROLL_PARAMS_NOT_FOUND");
  return row;
}

export async function getParameterSet(id: number) {
  return serialize(await find(id));
}

export type ParameterSetInput = {
  year: number;
  companyId: number | null;
  workplaceId: number | null;
  department: string | null;
  description: string;
  isActive: boolean;
  values: ParameterValues;
  incomeTax: IncomeTaxRow[];
  insurance: InsuranceRow[];
  notice: NoticePeriod[];
  allowances: AllowanceValues;
  social: SocialValues;
};

/** Kayıttan önce: kapsam doğru mu, aynı kapsamda ikinci aktif tanım var mı, motor bu tanımla hesap yapabiliyor mu */
async function check(input: ParameterSetInput, id: number | null) {
  if (input.companyId !== null) {
    const company = await prisma.groupCompany.findUnique({ where: { id: input.companyId }, select: { id: true } });
    if (!company) badRequest("Firma bulunamadı.", "PAYROLL_PARAMS_COMPANY");
  }
  if (input.workplaceId !== null) {
    const workplace = await prisma.payrollSgkWorkplace.findUnique({ where: { id: input.workplaceId }, select: { companyId: true } });
    if (!workplace) badRequest("Şube (SGK işyeri) bulunamadı.", "PAYROLL_PARAMS_WORKPLACE");
    if (input.companyId !== null && workplace!.companyId !== input.companyId) badRequest("Seçilen şube bu firmanın değil.", "PAYROLL_PARAMS_WORKPLACE");
  }
  if (input.isActive) {
    const same = await prisma.payrollParameterSet.findFirst({
      where: { year: input.year, companyId: input.companyId, workplaceId: input.workplaceId, department: input.department, isActive: true, ...(id ? { id: { not: id } } : {}) },
      select: { description: true },
    });
    if (same) {
      badRequest(`Bu yıl ve kapsam için aktif bir tanım zaten var ("${same.description}"). Önce onu pasif yapın ya da değiştirin.`, "PAYROLL_PARAMS_DUPLICATE");
    }
  }
  const groups = new Set(input.insurance.map((r) => r.group));
  if (!groups.has("SIGORTALI")) badRequest("Sigorta Matrah ve Oranları'nda \"Sigortalı\" satırı olmalı.", "PAYROLL_PARAMS_INSURANCE");
  if (input.incomeTax.length === 0) badRequest("Gelir vergisi dilimlerini girin.", "PAYROLL_PARAMS_TAX");
  if (input.notice.length === 0) badRequest("İhbar tazminat sürelerini girin.", "PAYROLL_PARAMS_NOTICE");
  // Motorun biçimine çevrilebiliyor mu (sayılar geçerli mi)
  try {
    const set = { ...input, id: id ?? 0, updatedAt: new Date() };
    toYearParams(set, 1);
    toYearParams(set, 7);
  } catch (error) {
    badRequest(error instanceof Error ? error.message : "Parametreler geçersiz.", "PAYROLL_PARAMS_INVALID");
  }
}

function dataOf(input: ParameterSetInput) {
  return {
    year: input.year,
    companyId: input.companyId,
    workplaceId: input.workplaceId,
    department: input.department,
    description: input.description,
    isActive: input.isActive,
    values: input.values as unknown as Prisma.InputJsonValue,
    incomeTax: input.incomeTax as unknown as Prisma.InputJsonValue,
    insurance: input.insurance as unknown as Prisma.InputJsonValue,
    notice: input.notice as unknown as Prisma.InputJsonValue,
    allowances: input.allowances as unknown as Prisma.InputJsonValue,
    social: input.social as unknown as Prisma.InputJsonValue,
  };
}

/** İşlem kaydı için değişen alanlar ("Kıdem Tazminatı Tavanı (Temmuz-Aralık): 64948.77 → 73729.87") */
function changes(before: ParameterSetInput, after: ParameterSetInput) {
  const list: string[] = [];
  const flat = (prefix: string, a: Record<string, unknown>, b: Record<string, unknown>) => {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const x = JSON.stringify(a[key] ?? null);
      const y = JSON.stringify(b[key] ?? null);
      if (x !== y) list.push(`${prefix}${key}: ${x} → ${y}`);
    }
  };
  flat("", { year: before.year, companyId: before.companyId, workplaceId: before.workplaceId, department: before.department, description: before.description, isActive: before.isActive }, { year: after.year, companyId: after.companyId, workplaceId: after.workplaceId, department: after.department, description: after.description, isActive: after.isActive });
  flat("", before.values as unknown as Record<string, unknown>, after.values as unknown as Record<string, unknown>);
  flat("", before.allowances as unknown as Record<string, unknown>, after.allowances as unknown as Record<string, unknown>);
  flat("", before.social as unknown as Record<string, unknown>, after.social as unknown as Record<string, unknown>);
  for (const key of ["incomeTax", "insurance", "notice"] as const) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) list.push(`${key} tablosu değişti`);
  }
  return list;
}

export async function createParameterSet(input: ParameterSetInput, actorId: number) {
  await check(input, null);
  const row = await prisma.payrollParameterSet.create({ data: { ...dataOf(input), createdById: actorId, updatedById: actorId }, include });
  await loadPayrollParameters();
  await writeAudit({ userId: actorId, action: "CREATE", module: "PAYROLL", entityId: row.id, details: `Personel parametresi eklendi: ${row.year} · ${scopeLabel(row)} · ${row.description}` });
  return serialize(row);
}

export async function updateParameterSet(id: number, input: ParameterSetInput, actorId: number) {
  const before = await find(id);
  await check(input, id);
  const row = await prisma.payrollParameterSet.update({ where: { id }, data: { ...dataOf(input), updatedById: actorId }, include });
  await loadPayrollParameters();
  const diff = changes(serialize(before), input);
  await writeAudit({
    userId: actorId,
    action: "UPDATE",
    module: "PAYROLL",
    entityId: id,
    details: `Personel parametresi değişti: ${row.year} · ${scopeLabel(row)}${diff.length ? ` — ${auditJoin(diff)}` : ""}`,
  });
  return serialize(row);
}

export async function deleteParameterSets(ids: number[], actorId: number) {
  const rows = await prisma.payrollParameterSet.findMany({ where: { id: { in: ids } }, include });
  await prisma.payrollParameterSet.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  await loadPayrollParameters();
  for (const row of rows) {
    await writeAudit({ userId: actorId, action: "DELETE", module: "PAYROLL", entityId: row.id, details: `Personel parametresi silindi: ${row.year} · ${scopeLabel(row)} · ${row.description}` });
  }
  return { deleted: rows.length };
}
