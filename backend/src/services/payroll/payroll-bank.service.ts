/**
 * Banka Maaş Ödeme Listesi (DİA): seçilen ayın bordrolarından bankaya
 * yüklenecek maaş ödeme dosyası.
 *
 * - Ödenecek tutar: bordrodaki "payable" (net + vergisiz ek ödemeler − kesintiler)
 * - IBAN ve TC, Kişi Kartı'ndaki şifreli alanlardan çözülür; her kişi için
 *   SensitiveAccessLog'a EXPORT kaydı düşülür
 * - IBAN'ı olmayan, geçersiz olan ya da ödenecek tutarı 0 olan kişi dosyaya
 *   girmez, uyarı olarak döner
 * - Dosyaya giren bordrolar işaretlenir (Personel Puantaj Listesi "B")
 */

import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { decryptOptional } from "../../utils/crypto.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { money, toFixed2, ZERO, type Money } from "./money.js";

const MONTHS = ["OCAK", "ŞUBAT", "MART", "NİSAN", "MAYIS", "HAZİRAN", "TEMMUZ", "AĞUSTOS", "EYLÜL", "EKİM", "KASIM", "ARALIK"];

/** Dosya biçimleri. Bankaya özel TXT biçimleri bankanın şablonu gelince eklenir. */
export const BANK_FORMATS = {
  EXCEL: "Excel listesi (IBAN, ad soyad, tutar)",
  TXT: "IBAN'lı TXT dosyası (noktalı virgüllü)",
} as const;

export type BankFormat = keyof typeof BANK_FORMATS;

function badRequest(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });
}

/** "TR12 0001 …" → "TR120001…"; geçersizse null */
export function normalizeIban(raw: string | null): string | null {
  if (!raw) return null;
  const iban = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^TR\d{24}$/.test(iban)) return null;
  // ISO 13616 mod-97 kontrolü
  const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let remainder = 0;
  for (const digit of rearranged) remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder === 1 ? iban : null;
}

/** Bankalar Türkçe karakteri çoğu zaman kabul etmez */
function asciiUpper(text: string) {
  return text
    .toLocaleUpperCase("tr-TR")
    .replace(/Ç/g, "C")
    .replace(/Ğ/g, "G")
    .replace(/İ/g, "I")
    .replace(/Ö/g, "O")
    .replace(/Ş/g, "S")
    .replace(/Ü/g, "U")
    .replace(/[^A-Z0-9 .\-]/g, "");
}

function branchOf(teams: { team: { name: string } }[]) {
  return [...new Set(teams.map(({ team }) => team.name))].sort((a, b) => a.localeCompare(b, "tr"))[0] ?? "MERKEZ";
}

/** Ekran: dönemin bordro özeti, şubeler, önceki dosyalar */
export async function getBankScreen(year: number, month: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year, month } } });
  const slips = period
    ? await prisma.payrollSlip.findMany({
        where: { periodId: period.id },
        select: {
          payable: true,
          bankExportId: true,
          user: { select: { teamMemberships: { select: { team: { select: { name: true } } } } } },
        },
      })
    : [];
  const exports = period
    ? await prisma.payrollBankExport.findMany({
        where: { periodId: period.id },
        include: { createdBy: { select: { firstName: true, lastName: true } } },
        orderBy: { createdAt: "desc" },
      })
    : [];
  const branches = [...new Set(slips.map((slip) => branchOf(slip.user.teamMemberships)))].sort((a, b) => a.localeCompare(b, "tr"));
  const total = slips.reduce((sum, slip) => sum + money(slip.payable.toFixed(2)), ZERO);

  return {
    period: period ? { year, month, status: period.status } : { year, month, status: "OPEN" as const },
    formats: Object.entries(BANK_FORMATS).map(([key, label]) => ({ key, label })),
    branches,
    slipCount: slips.length,
    exportedCount: slips.filter((slip) => slip.bankExportId).length,
    total: toFixed2(total),
    exports: exports.map((item) => ({
      id: item.id,
      createdAt: item.createdAt,
      createdBy: item.createdBy ? `${item.createdBy.firstName} ${item.createdBy.lastName}` : null,
      paymentDate: item.paymentDate.toISOString().slice(0, 10),
      branch: item.branch,
      format: item.format,
      recordCount: item.recordCount,
      totalAmount: item.totalAmount.toFixed(2),
    })),
  };
}

export type BankExportInput = {
  year: number;
  month: number;
  branch: string | null;
  paymentDate: string;
  bankCode: string | null;
  branchCode: string | null;
  accountNumber: string | null;
  accountSuffix: string | null;
  format: BankFormat;
};

/** Oluştur: dosyayı üretir, bordroları işaretler, erişimi kaydeder */
export async function createBankExport(input: BankExportInput, actorId: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year: input.year, month: input.month } } });
  if (!period) badRequest("Bu ay için bordro yok. Önce puantaj fişlerini oluşturup hesaplayın.", "PAYROLL_NO_SLIPS");

  const slips = await prisma.payrollSlip.findMany({
    where: { periodId: period.id },
    select: {
      id: true,
      userId: true,
      payable: true,
      user: {
        select: {
          firstName: true,
          lastName: true,
          teamMemberships: { select: { team: { select: { name: true } } } },
          profile: { select: { ibanEnc: true, tcNoEnc: true } },
        },
      },
    },
    orderBy: { userId: "asc" },
  });
  const inBranch = slips.filter((slip) => !input.branch || branchOf(slip.user.teamMemberships) === input.branch);
  if (inBranch.length === 0) badRequest("Seçilen ay ve şubede bordro yok.", "PAYROLL_NO_SLIPS");

  const description = `${MONTHS[input.month - 1]} ${input.year} MAAS`;
  const rows: { slipId: number; userId: number; sicilNo: string; name: string; tcNo: string | null; iban: string; amount: Money }[] = [];
  const excluded: { name: string; reason: string }[] = [];

  for (const slip of inBranch) {
    const name = `${slip.user.firstName} ${slip.user.lastName}`;
    const amount = money(slip.payable.toFixed(2));
    if (amount <= ZERO) {
      excluded.push({ name, reason: "Ödenecek tutar yok" });
      continue;
    }
    const rawIban = decryptOptional(slip.user.profile?.ibanEnc ?? null);
    const iban = normalizeIban(rawIban);
    if (!iban) {
      excluded.push({ name, reason: rawIban ? "IBAN geçersiz" : "IBAN girilmemiş" });
      continue;
    }
    rows.push({
      slipId: slip.id,
      userId: slip.userId,
      sicilNo: String(slip.userId).padStart(8, "0"),
      name,
      tcNo: decryptOptional(slip.user.profile?.tcNoEnc ?? null),
      iban,
      amount,
    });
  }
  if (rows.length === 0) badRequest("Dosyaya girecek kimse yok: IBAN'lar eksik ya da ödenecek tutar yok.", "PAYROLL_BANK_EMPTY");

  const total = rows.reduce((sum, row) => sum + row.amount, ZERO);
  const record = await prisma.$transaction(async (tx) => {
    const created = await tx.payrollBankExport.create({
      data: {
        periodId: period.id,
        paymentDate: new Date(`${input.paymentDate}T00:00:00Z`),
        branch: input.branch,
        bankCode: input.bankCode,
        branchCode: input.branchCode,
        accountNumber: input.accountNumber,
        accountSuffix: input.accountSuffix,
        format: input.format,
        recordCount: rows.length,
        totalAmount: toFixed2(total),
        createdById: actorId,
      },
    });
    await tx.payrollSlip.updateMany({ where: { id: { in: rows.map((row) => row.slipId) } }, data: { bankExportId: created.id } });
    await tx.sensitiveAccessLog.createMany({
      data: rows.flatMap((row) => [
        { viewerId: actorId, targetUserId: row.userId, field: "IBAN" as const, action: "EXPORT" as const },
        ...(row.tcNo ? [{ viewerId: actorId, targetUserId: row.userId, field: "TC_NO" as const, action: "EXPORT" as const }] : []),
      ]),
    });
    return created;
  });

  const paymentDate = input.paymentDate.split("-").reverse().join(".");
  const fileBase = `maas-odeme-${input.year}-${String(input.month).padStart(2, "0")}${input.branch ? `-${asciiUpper(input.branch).replace(/\s+/g, "-").toLowerCase()}` : ""}`;
  const lines = rows.map((row) =>
    [row.iban, asciiUpper(row.name), row.tcNo ?? "", toFixed2(row.amount), paymentDate, description].join(";"),
  );

  return {
    exportId: record.id,
    format: input.format,
    fileName: `${fileBase}.${input.format === "TXT" ? "txt" : "xlsx"}`,
    // TXT: bankaya yüklenecek metin (Windows satır sonu)
    content: input.format === "TXT" ? ["IBAN;ADI SOYADI;TCKN;TUTAR;ODEME TARIHI;ACIKLAMA", ...lines].join("\r\n") + "\r\n" : null,
    description,
    paymentDate: input.paymentDate,
    company: {
      bankCode: input.bankCode,
      branchCode: input.branchCode,
      accountNumber: input.accountNumber,
      accountSuffix: input.accountSuffix,
    },
    rows: rows.map((row) => ({ sicilNo: row.sicilNo, name: row.name, tcNo: row.tcNo, iban: row.iban, amount: toFixed2(row.amount) })),
    excluded,
    count: rows.length,
    total: toFixed2(total),
  };
}
