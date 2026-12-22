/**
 * SGK işyeri tanımları (DİA'da şube kartındaki SGK bilgileri).
 *
 * Aylık prim ve hizmet belgesi işyeri sicil numarasına göre verilir. DİA
 * numarayı üç parça tutar ve dosyayı kaydederken denetler:
 *   işyeri sicil no 21 hane + kontrol no 2 hane + aracı no 3 hane = 26 hane,
 *   işyeri adresi en fazla 50 karakter.
 *
 * Kişinin işyeri: E-Bildirge'deki "Personel SGK Bilgileri"nde seçilen
 * (PayrollSgkPerson); boşsa firmasının (grup şirketi) tek aktif işyeri. Firması boş
 * kişi, firmasız (GENEL) tek aktif işyerine düşer. Birden fazla seçenek varsa seçilmeli.
 *
 * Aynı yerde kişinin belge türü, kanun no ve İŞKUR meslek kodu da tutulur
 * (Personel Kartı'na dokunulmaz).
 */

import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { isBelgeTuru, isKanun, SGK_BELGE_TURLERI, SGK_KANUNLAR } from "../../constants/sgk-codes.js";

// payroll.service.ts'i içe aktarmıyor (döngü olmasın)
function badRequest(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });
}

function notFound(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code });
}

export type SgkWorkplaceInput = {
  companyId: number | null;
  name: string;
  sicilNo: string;
  kontrolNo: string;
  araciNo: string;
  unvan: string;
  adres: string;
  vergiNo: string | null;
  isActive: boolean;
};

const include = {
  company: { select: { id: true, name: true } },
  _count: { select: { people: true, documents: true } },
} as const;

type Row = Awaited<ReturnType<typeof prisma.payrollSgkWorkplace.findFirstOrThrow<{ include: typeof include }>>>;

/** 26 haneli işyeri sicil numarası, okunur biçimde (21-2-3) */
export function fullSicil(w: { sicilNo: string; kontrolNo: string; araciNo: string }) {
  return `${w.sicilNo}-${w.kontrolNo}-${w.araciNo}`;
}

function serialize(row: Row) {
  return {
    id: row.id,
    companyId: row.companyId,
    company: row.company?.name ?? null,
    name: row.name,
    sicilNo: row.sicilNo,
    kontrolNo: row.kontrolNo,
    araciNo: row.araciNo,
    fullSicil: fullSicil(row),
    unvan: row.unvan,
    adres: row.adres,
    vergiNo: row.vergiNo,
    isActive: row.isActive,
    /** Personel SGK Bilgileri'nde bu işyeri seçili kişi sayısı */
    cardCount: row._count.people,
    documentCount: row._count.documents,
  };
}

export type SgkWorkplace = ReturnType<typeof serialize>;

/** Ekranda gösterilen ad: "OSGB · MERKEZ" */
export function workplaceLabel(w: { company: string | null; name: string }) {
  return w.company ? `${w.company} · ${w.name}` : w.name;
}

export async function listSgkWorkplaces() {
  const [rows, companies] = await Promise.all([
    prisma.payrollSgkWorkplace.findMany({ include, orderBy: [{ isActive: "desc" }, { name: "asc" }] }),
    prisma.groupCompany.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const workplaces = rows.map(serialize).sort((a, b) => workplaceLabel(a).localeCompare(workplaceLabel(b), "tr"));
  return { workplaces, companies };
}

async function checkInput(input: SgkWorkplaceInput, id: number | null) {
  if (input.companyId !== null) {
    const company = await prisma.groupCompany.findUnique({ where: { id: input.companyId }, select: { id: true } });
    if (!company) badRequest("Firma bulunamadı.", "PAYROLL_WORKPLACE_COMPANY");
  }
  const same = await prisma.payrollSgkWorkplace.findFirst({
    where: { companyId: input.companyId, name: input.name, ...(id ? { id: { not: id } } : {}) },
    select: { id: true },
  });
  if (same) badRequest("Bu firmada bu adla bir işyeri zaten var.", "PAYROLL_WORKPLACE_DUPLICATE");
  const sicil = await prisma.payrollSgkWorkplace.findFirst({
    where: { sicilNo: input.sicilNo, kontrolNo: input.kontrolNo, araciNo: input.araciNo, ...(id ? { id: { not: id } } : {}) },
    select: { name: true },
  });
  if (sicil) badRequest(`Bu sicil numarası "${sicil.name}" işyerinde kayıtlı.`, "PAYROLL_WORKPLACE_SICIL");
}

async function one(id: number) {
  const row = await prisma.payrollSgkWorkplace.findUnique({ where: { id }, include });
  if (!row) notFound("SGK işyeri bulunamadı.", "PAYROLL_WORKPLACE_NOT_FOUND");
  return row;
}

export async function createSgkWorkplace(input: SgkWorkplaceInput, actorId: number) {
  await checkInput(input, null);
  const row = await prisma.payrollSgkWorkplace.create({ data: { ...input, updatedById: actorId }, include });
  return serialize(row);
}

export async function updateSgkWorkplace(id: number, input: SgkWorkplaceInput, actorId: number) {
  await one(id);
  await checkInput(input, id);
  const row = await prisma.payrollSgkWorkplace.update({ where: { id }, data: { ...input, updatedById: actorId }, include });
  return serialize(row);
}

/** Belge kaydedilmiş işyeri silinmez (geçmiş belgeler hangi sicille verildi bilinsin); pasif yapılır */
export async function deleteSgkWorkplace(id: number) {
  const row = await one(id);
  if (row._count.documents > 0) {
    badRequest("Bu işyeriyle kaydedilmiş e-bildirge belgesi var. Silmek yerine pasif yapın.", "PAYROLL_WORKPLACE_IN_USE");
  }
  await prisma.payrollSgkWorkplace.delete({ where: { id } });
  return { deleted: 1 };
}

/**
 * Kişilerin SGK işyeri: Personel SGK Bilgileri'nde seçilen (aktifse); yoksa firmasının
 * tek aktif işyeri. Bulunamayanlar null.
 */
export async function resolveSgkWorkplaces(userIds: number[]) {
  const result = new Map<number, number | null>();
  if (userIds.length === 0) return result;
  const [users, active] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true,
        profile: { select: { companyId: true } },
        payrollSgkPerson: { select: { workplaceId: true } },
      },
    }),
    prisma.payrollSgkWorkplace.findMany({ where: { isActive: true }, select: { id: true, companyId: true } }),
  ]);
  const activeIds = new Set(active.map((w) => w.id));
  const byCompany = new Map<number | null, number[]>();
  for (const w of active) byCompany.set(w.companyId, [...(byCompany.get(w.companyId) ?? []), w.id]);
  for (const user of users) {
    const chosen = user.payrollSgkPerson?.workplaceId ?? null;
    if (chosen !== null && activeIds.has(chosen)) {
      result.set(user.id, chosen);
      continue;
    }
    // Firması boşsa firmasız (GENEL) işyerleri
    const options = byCompany.get(user.profile?.companyId ?? null) ?? [];
    result.set(user.id, options.length === 1 ? options[0] : null);
  }
  return result;
}

/** E-Bildirge başlığı (DİA XML'indeki ISYERI bilgileri) */
export async function sgkWorkplaceHeader(id: number) {
  const row = await one(id);
  return {
    id: row.id,
    label: workplaceLabel({ company: row.company?.name ?? null, name: row.name }),
    company: row.company?.name ?? null,
    name: row.name,
    sicilNo: row.sicilNo,
    kontrolNo: row.kontrolNo,
    araciNo: row.araciNo,
    fullSicil: fullSicil(row),
    unvan: row.unvan,
    adres: row.adres,
    vergiNo: row.vergiNo,
    isActive: row.isActive,
  };
}

export type SgkWorkplaceHeader = Awaited<ReturnType<typeof sgkWorkplaceHeader>>;

// ---------------------------------------------------------------------------
// Personel SGK Bilgileri (E-Bildirge): işyeri, belge türü, kanun no, meslek kodu
// ---------------------------------------------------------------------------

export type SgkPersonInput = {
  workplaceId: number | null;
  belgeTuru: string | null;
  kanunNo: string | null;
  professionCode: string | null;
};

/** Ücret kartı olan kişiler: kendi SGK bilgileri ve boş alanlarda kullanılacak varsayılanlar */
export async function listSgkPeople() {
  const users = await prisma.user.findMany({
    where: { payrollWageCard: { isNot: null } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      isActive: true,
      profile: { select: { maidenName: true, company: { select: { name: true } } } },
      payrollPersonnelCard: { select: { insuranceGroup: true } },
      payrollWageCard: { select: { treasuryDiscount: true, isActive: true } },
      payrollSgkPerson: { select: { workplaceId: true, belgeTuru: true, kanunNo: true, professionCode: true } },
    },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  const resolved = await resolveSgkWorkplaces(users.map((user) => user.id));
  const group = (value: string | undefined) => (value === "EMEKLI" ? "02" : value === "CIRAK" || value === "STAJYER" ? "07" : "01");
  return {
    people: users.map((user) => ({
      userId: user.id,
      sicilNo: String(user.id).padStart(8, "0"),
      firstName: user.firstName,
      lastName: user.lastName,
      isActive: user.isActive && (user.payrollWageCard?.isActive ?? false),
      company: user.profile?.company?.name ?? null,
      /** Kişi Kartı'ndaki kızlık soyadı: belgede "İlk Soyadı" */
      maidenName: user.profile?.maidenName ?? null,
      workplaceId: user.payrollSgkPerson?.workplaceId ?? null,
      belgeTuru: user.payrollSgkPerson?.belgeTuru ?? null,
      kanunNo: user.payrollSgkPerson?.kanunNo ?? null,
      professionCode: user.payrollSgkPerson?.professionCode ?? null,
      /** Boş alanlarda kullanılan */
      defaults: {
        workplaceId: user.payrollSgkPerson?.workplaceId ? null : (resolved.get(user.id) ?? null),
        belgeTuru: group(user.payrollPersonnelCard?.insuranceGroup),
        kanunNo: user.payrollWageCard && user.payrollWageCard.treasuryDiscount !== "NONE" ? "05510" : "00000",
      },
    })),
    belgeTurleri: SGK_BELGE_TURLERI,
    kanunlar: SGK_KANUNLAR,
  };
}

export async function saveSgkPerson(userId: number, input: SgkPersonInput, actorId: number) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  if (input.workplaceId !== null) {
    const workplace = await prisma.payrollSgkWorkplace.findUnique({ where: { id: input.workplaceId }, select: { id: true } });
    if (!workplace) notFound("SGK işyeri bulunamadı.", "PAYROLL_WORKPLACE_NOT_FOUND");
  }
  if (input.belgeTuru !== null && !isBelgeTuru(input.belgeTuru)) badRequest("Belge türü geçersiz.", "PAYROLL_SGK_BELGE");
  if (input.kanunNo !== null && !isKanun(input.kanunNo)) badRequest("Kanun no geçersiz.", "PAYROLL_SGK_KANUN");
  const empty = Object.values(input).every((value) => value === null);
  if (empty) {
    await prisma.payrollSgkPerson.deleteMany({ where: { userId } });
  } else {
    await prisma.payrollSgkPerson.upsert({
      where: { userId },
      create: { userId, ...input, updatedById: actorId },
      update: { ...input, updatedById: actorId },
    });
  }
  return { saved: 1 };
}
