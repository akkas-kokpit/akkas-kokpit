import { prisma } from "../config/env.js";
import { normalizeSearch } from "../utils/customer-search.js";
import { toDateOnly } from "../utils/istanbul-date.js";
import { KvkExcelError, readKvkExcel, type KvkExcelResult } from "../utils/kvk-excel.js";
import { KVK_CUSTOMER_UNIT, kvkInvalid } from "./kvk.service.js";

/**
 * KVK YÖNETİM Excel'ini listeye ekler. Önce önizleme (dryRun), sonra aktarma.
 * - Listede aynı adla bulunan firmaya DOKUNULMAZ: Kokpit'te yapılan düzenleme ezilmez.
 *   Tek istisna: hiç fatura işareti olmayan firmanın işaretleri (sarı hücreler) tamamlanır.
 * - Firma, unvanı tutan TEK cari kayda bağlanır. Birden çok aday varsa boş
 *   bırakılır, firma sayfasından elle seçilir.
 */

type CustomerRow = { id: number; name: string; units: string[] };

/** Unvandaki anlam taşımayan ekler */
const NOISE = new Set([
  "san", "sanayi", "sanayii", "tic", "ticaret", "ltd", "limited", "sti", "sirketi", "sirket", "as", "a", "s", "anonim", "ve",
  "ith", "ihr", "ithalat", "ihracat", "paz", "pazarlama", "dis", "ic",
]);

const keyWords = (name: string) => normalizeSearch(name).split(" ").filter((word) => word && !NOISE.has(word));

class CustomerMatcher {
  private readonly byKey = new Map<string, CustomerRow[]>();
  private readonly byFirstWord = new Map<string, { row: CustomerRow; words: Set<string> }[]>();

  constructor(rows: CustomerRow[]) {
    for (const row of rows) {
      const words = keyWords(row.name);
      if (!words.length) continue;
      const key = words.join(" ");
      this.byKey.set(key, [...(this.byKey.get(key) ?? []), row]);
      this.byFirstWord.set(words[0], [...(this.byFirstWord.get(words[0]) ?? []), { row, words: new Set(words) }]);
    }
  }

  /** null = bulunamadı ya da birden çok aday var */
  find(name: string, shortName: string | null): CustomerRow | null {
    const one = (rows: CustomerRow[]) => {
      if (rows.length <= 1) return rows[0] ?? null;
      const preferred = rows.filter((row) => row.units.includes(KVK_CUSTOMER_UNIT));
      return preferred.length === 1 ? preferred[0] : null;
    };
    const exact = this.byKey.get(keyWords(name).join(" "));
    if (exact) return one(exact);
    // Unvan farklı kısaltılmış olabilir: kısa addaki kelimelerin hepsi geçmeli (en az iki kelime ya da uzun tek kelime)
    const words = keyWords(shortName ?? name);
    if (!words.length || (words.length === 1 && words[0].length < 5)) return null;
    return one(
      (this.byFirstWord.get(words[0]) ?? [])
        .filter((item) => words.every((word) => item.words.has(word)))
        .map((item) => item.row),
    );
  }
}

export class KvkImportService {
  async run(userId: number, buffer: Buffer, dryRun: boolean) {
    let excel: KvkExcelResult;
    try {
      excel = await readKvkExcel(buffer);
    } catch (error) {
      if (error instanceof KvkExcelError) throw kvkInvalid(error.message, "file", "KVK_EXCEL_INVALID");
      throw error;
    }

    const [customers, existing, experts] = await Promise.all([
      prisma.customer.findMany({ where: { isActive: true, mergedIntoId: null }, select: { id: true, name: true, units: true } }),
      prisma.kvkFirm.findMany({
        select: { id: true, matchKey: true, customerId: true, currentFeeInvoiced: true, years: { select: { year: true, feeInvoiced: true } } },
      }),
      prisma.kvkExpert.findMany({ select: { id: true, matchKey: true, sortOrder: true } }),
    ]);
    const matcher = new CustomerMatcher(customers);
    const keys = new Set(existing.map((firm) => firm.matchKey));
    const taken = new Set(existing.map((firm) => firm.customerId).filter((id) => id !== null));

    const warnings = [...excel.warnings];
    let skipped = 0;
    const byKey = new Map(existing.map((firm) => [firm.matchKey, firm]));
    const marks: { id: number; currentFeeInvoiced: boolean | null; years: { year: number; feeInvoiced: boolean }[] }[] = [];
    const fresh = excel.firms.flatMap((firm) => {
      const matchKey = normalizeSearch(firm.name);
      if (keys.has(matchKey)) {
        skipped += 1;
        const old = byKey.get(matchKey);
        if (old && old.currentFeeInvoiced === null && old.years.every((item) => item.feeInvoiced === null)) {
          const known = new Set(old.years.map((item) => item.year));
          const years = firm.years.flatMap(({ year, feeInvoiced }) => (feeInvoiced !== null && known.has(year) ? [{ year, feeInvoiced }] : []));
          if (firm.currentFeeInvoiced !== null || years.length) marks.push({ id: old.id, currentFeeInvoiced: firm.currentFeeInvoiced, years });
        }
        return [];
      }
      keys.add(matchKey);
      const customer = matcher.find(firm.name, firm.shortName);
      const linked = customer && !taken.has(customer.id) ? customer : null;
      if (linked) taken.add(linked.id);
      return [{ firm, matchKey, customer: linked }];
    });

    const expertIds = new Map(experts.map((expert) => [expert.matchKey, expert.id]));
    const newExperts = excel.experts.filter((name) => !expertIds.has(normalizeSearch(name)));
    const summary = {
      total: excel.firms.length,
      created: fresh.length,
      skipped,
      invoiceMarks: marks.length,
      linked: fresh.filter((item) => item.customer).length,
      newExperts,
      warnings,
      firms: fresh.map(({ firm, customer }) => ({ name: firm.shortName ?? firm.name, expert: firm.expert, customer: customer?.name ?? null })),
    };
    if (dryRun) return summary;

    await prisma.$transaction(
      async (tx) => {
        let sortOrder = Math.max(0, ...experts.map((expert) => expert.sortOrder));
        for (const name of newExperts) {
          const matchKey = normalizeSearch(name);
          sortOrder += 1;
          const expert = await tx.kvkExpert.create({ data: { name, matchKey, sortOrder }, select: { id: true } });
          expertIds.set(matchKey, expert.id);
        }
        for (const { id, currentFeeInvoiced, years } of marks) {
          await tx.kvkFirm.update({ where: { id }, data: { currentFeeInvoiced } });
          for (const { year, feeInvoiced } of years) {
            await tx.kvkFirmYear.update({ where: { firmId_year: { firmId: id, year } }, data: { feeInvoiced } });
          }
        }
        for (const { firm, matchKey, customer } of fresh) {
          const { row, expert, years, notes, contractDate, endDate, prokvkOpenedAt, ...fields } = firm;
          await tx.kvkFirm.create({
            data: {
              ...fields,
              matchKey,
              customerId: customer?.id ?? null,
              expertId: expert ? (expertIds.get(normalizeSearch(expert)) ?? null) : null,
              contractDate: contractDate ? toDateOnly(contractDate) : null,
              endDate: endDate ? toDateOnly(endDate) : null,
              prokvkOpenedAt: prokvkOpenedAt ? toDateOnly(prokvkOpenedAt) : null,
              years: { create: years },
              notes: { create: notes.map((note) => ({ text: note.text, ...(note.date ? { createdAt: toDateOnly(note.date) } : {}) })) },
              logs: { create: { text: `Excel'den aktarıldı (${row})`, userId } },
            },
          });
        }
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
    return summary;
  }
}
