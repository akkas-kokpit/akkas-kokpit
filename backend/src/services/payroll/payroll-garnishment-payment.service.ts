/**
 * İcra / nafaka ödeme listesi: bir ayın bordrosunda maaştan kesilen icra ve
 * nafaka tutarlarının, dosyanın hesabına (icra müdürlüğü / nafaka alacaklısı)
 * gönderilmesi için bankaya verilecek liste.
 *
 * - Kaynak: o ayın kesinti kayıtları (PayrollGarnishmentDeduction); tutar
 *   bordroda kesilenle aynıdır
 * - Alıcı IBAN'ı dosya kartından (İcra/Nafaka Takibi); IBAN'ı olmayan ya da
 *   geçersiz olan dosya listeye girmez, banka/hesap no ile ayrıca ödenmek üzere uyarıda döner
 * - Açıklamada dosya no ve dönem yazar (ödemenin hangi dosyaya ait olduğu dekontta görünsün)
 * - Listeye alınan kesintiler işaretlenir; aynı kesinti ikinci kez seçilirse
 *   ekranda uyarılır (bankaya iki kez gönderilmesin)
 * - Başlıktaki ödeyen hesap, maaş listesindekiyle aynı kuralla bulunur
 */

import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { money, toFixed2, ZERO } from "./money.js";
import { bankText, normalizeIban, payerForPeriod } from "./payroll-bank.service.js";
import { sicilNo } from "./payroll.service.js";

const MONTHS = ["OCAK", "ŞUBAT", "MART", "NİSAN", "MAYIS", "HAZİRAN", "TEMMUZ", "AĞUSTOS", "EYLÜL", "EKİM", "KASIM", "ARALIK"];

function badRequest(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });
}

/** Ör. "2024/1234 ARALIK 2026 MAAS HACZI" (en fazla 50 karakter) */
function descriptionFor(type: "ICRA" | "NAFAKA", fileNo: string, year: number, month: number) {
  const tail = `${MONTHS[month - 1]} ${year} ${type === "NAFAKA" ? "NAFAKA" : "MAAS HACZI"}`;
  return bankText(`${fileNo} ${tail}`).slice(0, 50).trim();
}

const day = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);

async function deductionsOf(periodId: number) {
  return prisma.payrollGarnishmentDeduction.findMany({
    where: { periodId, amount: { gt: 0 } },
    include: {
      garnishment: {
        select: { id: true, type: true, fileNo: true, office: true, creditor: true, iban: true, bankName: true, accountNo: true },
      },
      listedBy: { select: { firstName: true, lastName: true } },
    },
    orderBy: [{ userId: "asc" }, { garnishmentId: "asc" }],
  });
}

type Deduction = Awaited<ReturnType<typeof deductionsOf>>[number];

async function namesOf(userIds: number[]) {
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } });
  return new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`]));
}

function serialize(row: Deduction, names: Map<number, string>, year: number, month: number) {
  const g = row.garnishment;
  const iban = normalizeIban(g.iban);
  return {
    id: row.id,
    garnishmentId: g.id,
    type: g.type,
    fileNo: g.fileNo,
    /** Alıcı: icra müdürlüğü ya da nafaka alacaklısı */
    receiver: (g.type === "NAFAKA" ? (g.creditor ?? g.office) : (g.office ?? g.creditor)) ?? "",
    office: g.office,
    creditor: g.creditor,
    debtor: names.get(row.userId) ?? "",
    sicilNo: sicilNo(row.userId),
    iban,
    /** IBAN yoksa elle ödeme için */
    bankName: g.bankName,
    accountNo: g.accountNo,
    ibanProblem: iban ? null : g.iban ? "IBAN geçersiz" : "IBAN girilmemiş",
    amount: row.amount.toFixed(2),
    description: descriptionFor(g.type, g.fileNo, year, month),
    listedAt: row.listedAt,
    listedBy: row.listedBy ? `${row.listedBy.firstName} ${row.listedBy.lastName}` : null,
  };
}

/** Ekran: ayın icra/nafaka kesintileri, ödeyen hesap, ödeme tarihi */
export async function getGarnishmentPayments(year: number, month: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year, month } } });
  if (!period) {
    return { period: { year, month, status: "OPEN" as const }, paymentDate: null, payer: null, rows: [] };
  }
  const rows = await deductionsOf(period.id);
  const names = await namesOf([...new Set(rows.map((row) => row.userId))]);
  return {
    period: { year, month, status: period.status },
    paymentDate: day(period.paymentDate),
    payer: await payerForPeriod(period.id),
    rows: rows.map((row) => serialize(row, names, year, month)),
  };
}

export type GarnishmentPaymentInput = { year: number; month: number; ids: number[]; paymentDate: string };

/** Listeyi oluştur: seçilen kesintiler işaretlenir, Excel için satırlar döner */
export async function createGarnishmentPaymentList(input: GarnishmentPaymentInput, actorId: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year: input.year, month: input.month } } });
  if (!period) badRequest("Bu ay için bordro yok.", "PAYROLL_NO_SLIPS");

  const all = await deductionsOf(period.id);
  const chosen = all.filter((row) => input.ids.includes(row.id));
  if (chosen.length === 0) badRequest("Listeye alınacak kesinti seçin.", "PAYROLL_GARNISHMENT_EMPTY");

  const names = await namesOf([...new Set(chosen.map((row) => row.userId))]);
  const rows = chosen.map((row) => serialize(row, names, input.year, input.month));
  const payable = rows.filter((row) => row.iban);
  const excluded = rows.filter((row) => !row.iban);
  if (payable.length === 0) badRequest("Seçilen dosyaların hiçbirinde geçerli IBAN yok. Dosya kartından IBAN girin.", "PAYROLL_GARNISHMENT_NO_IBAN");

  await prisma.payrollGarnishmentDeduction.updateMany({
    where: { id: { in: payable.map((row) => row.id) } },
    data: { listedAt: new Date(), listedById: actorId },
  });

  const total = payable.reduce((sum, row) => sum + money(row.amount), ZERO);
  return {
    fileName: `icra-nafaka-odeme-listesi-${input.year}-${String(input.month).padStart(2, "0")}.xlsx`,
    paymentDate: input.paymentDate,
    payer: await payerForPeriod(period.id),
    rows: payable,
    excluded,
    count: payable.length,
    total: toFixed2(total),
  };
}
