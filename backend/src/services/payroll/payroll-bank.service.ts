/**
 * Banka Maaş Ödeme Listesi: seçilen ayın bordrolarından bankaya gönderilecek
 * tek bir ödeme listesi (Excel). Tek bankayla çalışılıyor gibi düşünülür;
 * bankaya özel şablon yoktur.
 *
 * - Listede yalnız ödeme için gerekenler: sıra, sicil, ad soyad, IBAN, tutar,
 *   açıklama. TC ve bordro ayrıntısı bankaya gitmez (onlar çarşaf bordroda).
 * - Ödenecek tutar: bordrodaki "payable" (net + vergisiz ek ödemeler − kesintiler)
 * - Firma seçilebilir: her firma maaşı kendi hesabından öder; başlıkta firmanın
 *   unvanı, bankası ve hesap IBAN'ı (Bordrolama › İşyeri bilgileri) yazar
 * - Açıklama zorunludur (Yönetmelik md. 12: ödemenin niteliği açıklamada yazar)
 * - Ödeme tarihi dönemin "Maaş ödeme tarihi" ile aynıdır; burada değişirse o da değişir
 * - IBAN'ı olmayan, geçersiz olan ya da ödenecek tutarı 0 olan kişi listeye
 *   girmez, uyarı olarak döner
 * - IBAN'lar Kişi Kartı'ndaki şifreli alandan çözülür; her kişi için
 *   SensitiveAccessLog'a EXPORT yazılır
 * - Listeye giren bordrolar işaretlenir (Personel Puantaj Listesi "B")
 */

import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { decryptOrNull } from "../../utils/crypto.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { money, toFixed2, ZERO, type Money } from "./money.js";
import { sicilNo } from "./payroll.service.js";
import { workplaceResolver } from "./payroll-workplace.service.js";

const MONTHS = ["OCAK", "ŞUBAT", "MART", "NİSAN", "MAYIS", "HAZİRAN", "TEMMUZ", "AĞUSTOS", "EYLÜL", "EKİM", "KASIM", "ARALIK"];

/** "all" tüm personel, "none" firması girilmemiş personel, sayı: grup şirketi */
export type BankCompanyKey = "all" | "none" | number;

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

const defaultDescription = (year: number, month: number) => asciiUpper(`${MONTHS[month - 1]} ${year} MAAS`);

const day = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);

async function periodSlips(periodId: number) {
  return prisma.payrollSlip.findMany({
    where: { periodId },
    select: {
      id: true,
      userId: true,
      payable: true,
      bankExportId: true,
      paymentStatus: true,
      paymentNote: true,
      paymentStatusAt: true,
      paymentStatusBy: { select: { firstName: true, lastName: true } },
      bankExport: { select: { createdAt: true, paymentDate: true } },
      user: {
        select: {
          firstName: true,
          lastName: true,
          profile: { select: { ibanEnc: true, company: { select: { id: true, name: true } } } },
        },
      },
    },
    orderBy: { userId: "asc" },
  });
}

type PeriodSlip = Awaited<ReturnType<typeof periodSlips>>[number];

const companyOf = (slip: PeriodSlip) => slip.user.profile?.company ?? null;
const inScope = (slip: PeriodSlip, key: BankCompanyKey) =>
  key === "all" || (key === "none" ? companyOf(slip) === null : companyOf(slip)?.id === key);

/**
 * Liste başlığındaki ödeyen hesap: seçilen firmanın. "Tüm personel"de tek
 * bankayla çalışılır: varsayılan kayıtta hesap varsa o, yoksa listedeki
 * firmalardan hesabı girilmiş ilki, o da yoksa hesabı girilmiş herhangi bir
 * firma (personelin Kişi Kartı'nda firma boş olabilir).
 */
async function payerFor(key: BankCompanyKey, slips: PeriodSlip[]) {
  const resolve = await workplaceResolver();
  const view = (company: { id: number; name: string } | null) => {
    const info = resolve(company);
    return {
      companyName: info.tradeName ?? info.companyName,
      bankName: info.bankName,
      bankIban: info.bankIban,
      bankCorporateCode: info.bankCorporateCode ?? null,
      bankBranchCode: info.bankBranchCode ?? null,
      bankAccountNo: info.bankAccountNo ?? null,
    };
  };
  if (typeof key === "number") return view(slips.map(companyOf).find((item) => item?.id === key) ?? null);
  if (key === "none") {
    const own = view(null);
    if (own.bankIban) return own;
    return payerFor("all", slips);
  }
  const companies = [...new Map(slips.map(companyOf).filter((item) => item !== null).map((item) => [item.id, item])).values()];
  const fallback = view(null);
  if (companies.length === 1 && !slips.some((slip) => companyOf(slip) === null)) return view(companies[0]);
  if (fallback.bankIban) return fallback;
  const fromList = companies.map(view).find((item) => item.bankIban);
  if (fromList) return fromList;
  // Tek bankayla çalışılıyor: personelin firması boş olsa da hesabı girilmiş
  // herhangi bir firmanın hesabı kullanılır (firması olan kayıt önce)
  const anyRow = await prisma.payrollWorkplace.findFirst({
    where: { bankIban: { not: null } },
    include: { company: { select: { name: true } } },
    orderBy: [{ companyId: { sort: "asc", nulls: "last" } }],
  });
  if (anyRow) {
    return {
      companyName: anyRow.tradeName ?? anyRow.company?.name ?? null,
      bankName: anyRow.bankName,
      bankIban: anyRow.bankIban,
      bankCorporateCode: anyRow.bankCorporateCode,
      bankBranchCode: anyRow.bankBranchCode,
      bankAccountNo: anyRow.bankAccountNo,
    };
  }
  return fallback;
}

function scopeLabel(key: BankCompanyKey, slips: PeriodSlip[]) {
  if (key === "all") return "Tüm personel";
  if (key === "none") return "Firması girilmemiş personel";
  return slips.map(companyOf).find((item) => item?.id === key)?.name ?? "Firma";
}

/** Dönemin "tüm personel" ödeyen hesabı (icra/nafaka listesi başlığı için) */
export async function payerForPeriod(periodId: number) {
  return payerFor("all", await periodSlips(periodId));
}

/** Banka açıklaması için: Türkçe karakter yok, büyük harf */
export function bankText(text: string) {
  return asciiUpper(text);
}

/** Ekran: dönemin bordro özeti, firmalar, ödeme tarihi, önceki listeler */
export async function getBankScreen(year: number, month: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year, month } } });
  const slips = period ? await periodSlips(period.id) : [];
  const exports = period
    ? await prisma.payrollBankExport.findMany({
        where: { periodId: period.id },
        include: { createdBy: { select: { firstName: true, lastName: true } } },
        orderBy: { createdAt: "desc" },
      })
    : [];

  const keys: BankCompanyKey[] = ["all"];
  for (const slip of slips) {
    const company = companyOf(slip);
    const key: BankCompanyKey = company ? company.id : "none";
    if (!keys.includes(key)) keys.push(key);
  }
  const companies = await Promise.all(
    keys.map(async (key) => {
      const scoped = slips.filter((slip) => inScope(slip, key));
      return {
        key: String(key),
        label: scopeLabel(key, slips),
        slipCount: scoped.length,
        exportedCount: scoped.filter((slip) => slip.bankExportId).length,
        /** Bankadan dönen, yeniden ödenmeyi bekleyen */
        returnedCount: scoped.filter((slip) => slip.paymentStatus === "RETURNED").length,
        returnedTotal: toFixed2(
          scoped.filter((slip) => slip.paymentStatus === "RETURNED").reduce((sum, slip) => sum + money(slip.payable.toFixed(2)), ZERO),
        ),
        total: toFixed2(scoped.reduce((sum, slip) => sum + money(slip.payable.toFixed(2)), ZERO)),
        payer: await payerFor(key, scoped.length ? scoped : slips),
      };
    }),
  );
  // Tek firma varsa "tümü" ile aynı; listede yalnız "tümü" kalsın
  const visible = companies.length === 2 ? companies.slice(0, 1) : companies;

  return {
    period: { year, month, status: period?.status ?? ("OPEN" as const) },
    paymentDate: day(period?.paymentDate) ?? day(exports[0]?.paymentDate),
    defaultDescription: defaultDescription(year, month),
    companies: visible,
    exports: exports.map((item) => ({
      id: item.id,
      createdAt: item.createdAt,
      createdBy: item.createdBy ? `${item.createdBy.firstName} ${item.createdBy.lastName}` : null,
      paymentDate: item.paymentDate.toISOString().slice(0, 10),
      scope: item.branch ?? "Tüm personel",
      description: item.description,
      recordCount: item.recordCount,
      totalAmount: item.totalAmount.toFixed(2),
    })),
  };
}

export type BankExportInput = {
  year: number;
  month: number;
  company: BankCompanyKey;
  paymentDate: string;
  description: string;
  /** Yalnız bankadan dönen ödemeler (IBAN düzeltildikten sonra yeniden ödeme) */
  onlyReturned?: boolean;
};

/** Oluştur: listeyi üretir, ödeme tarihini döneme yazar, bordroları işaretler, erişimi kaydeder */
export async function createBankExport(input: BankExportInput, actorId: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year: input.year, month: input.month } } });
  if (!period) badRequest("Bu ay için bordro yok. Önce puantaj fişlerini oluşturup hesaplayın.", "PAYROLL_NO_SLIPS");

  const slips = await periodSlips(period.id);
  const scoped = slips.filter(
    (slip) => inScope(slip, input.company) && (!input.onlyReturned || slip.paymentStatus === "RETURNED"),
  );
  if (scoped.length === 0) {
    badRequest(input.onlyReturned ? "Bankadan dönen ödeme yok." : "Seçilen ay ve firmada bordro yok.", "PAYROLL_NO_SLIPS");
  }

  const description = asciiUpper(input.description).trim() || defaultDescription(input.year, input.month);
  const rows: { slipId: number; userId: number; sicilNo: string; name: string; iban: string; amount: Money }[] = [];
  const excluded: { name: string; reason: string }[] = [];

  for (const slip of scoped) {
    const name = `${slip.user.firstName} ${slip.user.lastName}`;
    const amount = money(slip.payable.toFixed(2));
    if (amount <= ZERO) {
      excluded.push({ name, reason: "Ödenecek tutar yok" });
      continue;
    }
    const enc = slip.user.profile?.ibanEnc ?? null;
    const rawIban = decryptOrNull(enc);
    const iban = normalizeIban(rawIban);
    if (!iban) {
      excluded.push({
        name,
        reason: enc && rawIban === null ? "IBAN okunamadı (Kişi Kartı'ndan yeniden girin)" : rawIban ? "IBAN geçersiz" : "IBAN girilmemiş",
      });
      continue;
    }
    rows.push({ slipId: slip.id, userId: slip.userId, sicilNo: sicilNo(slip.userId), name, iban, amount });
  }
  if (rows.length === 0) badRequest("Listeye girecek kimse yok: IBAN'lar eksik ya da ödenecek tutar yok.", "PAYROLL_BANK_EMPTY");
  rows.sort((a, b) => a.name.localeCompare(b.name, "tr"));

  const total = rows.reduce((sum, row) => sum + row.amount, ZERO);
  const label = scopeLabel(input.company, slips);
  const payer = await payerFor(input.company, scoped);
  const paymentDate = new Date(`${input.paymentDate}T00:00:00Z`);
  const record = await prisma.$transaction(async (tx) => {
    const created = await tx.payrollBankExport.create({
      data: {
        periodId: period.id,
        paymentDate,
        branch: input.onlyReturned ? `${label} (dönenler)` : label,
        companyId: typeof input.company === "number" ? input.company : null,
        allCompanies: input.company === "all",
        description,
        format: "EXCEL",
        recordCount: rows.length,
        totalAmount: toFixed2(total),
        createdById: actorId,
      },
    });
    // Ödeme tarihi tek yerde: bordro ve ücret pusulasında da bu tarih yazar
    await tx.payrollPeriod.update({ where: { id: period.id }, data: { paymentDate } });
    // Yeni listeye giren ödeme yeniden "gönderildi" sayılır (dönüş bilgisi silinir)
    await tx.payrollSlip.updateMany({
      where: { id: { in: rows.map((row) => row.slipId) } },
      data: { bankExportId: created.id, paymentStatus: null, paymentNote: null, paymentStatusAt: null, paymentStatusById: null },
    });
    await tx.sensitiveAccessLog.createMany({
      data: rows.map((row) => ({ viewerId: actorId, targetUserId: row.userId, field: "IBAN" as const, action: "EXPORT" as const })),
    });
    return created;
  });

  const scopeSlug = input.company === "all" ? "" : `-${asciiUpper(label).replace(/[^A-Z0-9]+/g, "-").toLowerCase().replace(/^-|-$/g, "")}`;
  return {
    exportId: record.id,
    fileName: `banka-odeme-listesi-${input.year}-${String(input.month).padStart(2, "0")}${scopeSlug}${input.onlyReturned ? "-donenler" : ""}.xlsx`,
    scope: label,
    payer,
    description,
    paymentDate: input.paymentDate,
    rows: rows.map((row) => ({ sicilNo: row.sicilNo, name: row.name, iban: row.iban, amount: toFixed2(row.amount) })),
    excluded,
    count: rows.length,
    total: toFixed2(total),
  };
}

// ---------------------------------------------------------------------------
// Bankadan gelen sonuç: ödendi / döndü
// ---------------------------------------------------------------------------

export type BankPaymentStatus = "SENT" | "PAID" | "RETURNED";

/** Ayın bordroları ve bankaya gönderilen ödemelerin durumu */
export async function getBankPayments(year: number, month: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year, month } } });
  const slips = period ? await periodSlips(period.id) : [];
  return {
    rows: slips
      .map((slip) => ({
        slipId: slip.id,
        sicilNo: sicilNo(slip.userId),
        name: `${slip.user.firstName} ${slip.user.lastName}`,
        company: companyOf(slip)?.name ?? null,
        amount: slip.payable.toFixed(2),
        listedAt: slip.bankExport?.createdAt ?? null,
        paymentDate: day(slip.bankExport?.paymentDate),
        status: (slip.bankExportId === null
          ? "NOT_LISTED"
          : slip.paymentStatus === "PAID"
            ? "PAID"
            : slip.paymentStatus === "RETURNED"
              ? "RETURNED"
              : "SENT") as "NOT_LISTED" | BankPaymentStatus,
        note: slip.paymentNote,
        statusAt: slip.paymentStatusAt,
        statusBy: slip.paymentStatusBy ? `${slip.paymentStatusBy.firstName} ${slip.paymentStatusBy.lastName}` : null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr")),
  };
}

/** Bankanın sonucuna göre işaretle: ödendi, döndü (nedeniyle) ya da gönderildi'ye geri al */
export async function setBankPaymentStatus(
  input: { year: number; month: number; slipIds: number[]; status: BankPaymentStatus; note: string | null },
  actorId: number,
) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year: input.year, month: input.month } } });
  if (!period) badRequest("Bu ay için bordro yok.", "PAYROLL_NO_SLIPS");
  if (input.status === "RETURNED" && !input.note?.trim()) badRequest("Dönüş nedenini yazın (ör. IBAN hatalı, hesap kapalı).", "PAYROLL_RETURN_REASON");
  const result = await prisma.payrollSlip.updateMany({
    where: { id: { in: input.slipIds }, periodId: period.id, bankExportId: { not: null } },
    data:
      input.status === "SENT"
        ? { paymentStatus: null, paymentNote: null, paymentStatusAt: null, paymentStatusById: null }
        : {
            paymentStatus: input.status,
            paymentNote: input.status === "RETURNED" ? input.note!.trim() : null,
            paymentStatusAt: new Date(),
            paymentStatusById: actorId,
          },
  });
  if (result.count === 0) badRequest("Seçilenler bankaya gönderilmemiş. Önce ödeme listesine alın.", "PAYROLL_NOT_LISTED");
  return getBankPayments(input.year, input.month);
}
