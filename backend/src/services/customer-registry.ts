/**
 * Firma kaydı: cari (muhasebe) firmaları + yetkili kullanıcıların eklediği firmalar
 * ve bu firmaların görüşülen kişileri.
 *
 * Kurallar
 * - Firma önerisi yetkisi olan (companies:suggest) kişinin
 *   ziyareti / Check-Up'ı / teklifi kaydedilirken firma kaydına bağlanır:
 *     listeden seçtiyse o firmaya (SELECTED),
 *     seçmeden yazdıysa firma listede yok demektir: yeni kullanıcı firması (USER)
 *     oluşturulur (CREATED). Arka planda isim karşılaştırması yapılmaz.
 * - Yetkisi olmayanın kayıtları hiçbir firmaya bağlanmaz, firma oluşturmaz.
 * - Görüşülen kişiler bağlı firmanın kişi listesine yazılır (aynı ad tek satır).
 * - Cari aktarımı yalnızca CARI firmalara dokunur; aynı firma sonradan cariye
 *   girerse kullanıcı firması cari kaydına birleştirilir (silinmez).
 *
 * Yeni bir modül firma kaydına katılmak isterse: kaydederken resolveCustomer,
 * ardından recordContacts çağırması yeterli.
 */
import type {
  ContactSourceType,
  CustomerLinkType,
  Prisma,
  PrismaClient,
} from "../generated/prisma/client.js";
import {
  buildCustomerSearchText,
  normalizeSearch,
} from "../utils/customer-search.js";

/** Normal Prisma bağlantısı ya da işlem (transaction) içindeki bağlantı */
export type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Firma listesini görme yetkisi: yalnız "Firma adı önerilerini görüntüle".
 * Teklif hazırlama (offers:create) artık kendiliğinden firma listesini açmaz.
 * Bu izin ekip rolünden gelmez; kişiye özel ya da kişinin kendi rolüyle verilir
 * (bkz. utils/effective-permissions.ts PERSONAL_ONLY_PERMISSIONS).
 */
export const SUGGEST_PERMISSIONS = ["companies:suggest"] as const;

export function canSuggestCompanies(permissions: readonly string[]): boolean {
  return SUGGEST_PERMISSIONS.some((permission) => permissions.includes(permission));
}

/** Eşleştirmede anlam taşımayan şirket türü kelimeleri */
const COMPANY_SUFFIXES = new Set([
  "ltd", "sti", "ltdsti", "limited", "sirketi", "sirket", "srk", "as", "a", "s",
  "anonim", "tic", "ticaret", "san", "sanayi", "sanayii", "ve", "inc", "co", "gmbh",
]);

/**
 * Firma eşleştirme anahtarı: "YILDIZ AMBALAJ SAN. VE TİC. LTD. ŞTİ." ve
 * "Yıldız Ambalaj" ikisi de "yildiz ambalaj" olur.
 */
export function companyKey(name: string): string {
  return normalizeSearch(name)
    .split(" ")
    .filter((word) => word && !COMPANY_SUFFIXES.has(word))
    .join(" ");
}

/** Kişi eşleştirme anahtarı: "Murat KAYA" ve "murat kaya" aynı kişi */
export function personKey(fullName: string): string {
  return normalizeSearch(fullName);
}

export type FirmInput = {
  /** Kullanıcı listeden seçtiyse firma numarası */
  customerId?: number | null;
  /** Formda yazan firma adı */
  name: string;
  /** Yeni kullanıcı firması oluşturulursa kaydedilecek adres bilgileri */
  address?: string | null;
  city?: string | null;
  district?: string | null;
};

export type CustomerLink = {
  customerId: number | null;
  customerLink: CustomerLinkType | null;
};

const NO_LINK: CustomerLink = { customerId: null, customerLink: null };

/** Birleştirilmiş firmanın asıl kaydı (birleştirme zinciri en fazla birkaç adım) */
async function followMerge(db: Db, id: number) {
  let current = await db.customer.findUnique({
    where: { id },
    select: { id: true, mergedIntoId: true },
  });
  for (let step = 0; current?.mergedIntoId && step < 5; step++) {
    current = await db.customer.findUnique({
      where: { id: current.mergedIntoId },
      select: { id: true, mergedIntoId: true },
    });
  }
  return current;
}

/**
 * Kaydedilen formun bağlanacağı firmayı bulur ya da oluşturur.
 * existing: düzenlenen kaydın mevcut bağlantısı. Firma adı değişmediyse korunur.
 */
export async function resolveCustomer(
  db: Db,
  options: {
    firm: FirmInput;
    userId: number;
    permissions: readonly string[];
    existing?: (CustomerLink & { name: string }) | null;
  },
): Promise<CustomerLink> {
  const { firm, userId, permissions, existing } = options;
  const key = companyKey(firm.name);

  // Düzenlemede firma adı aynı kaldıysa ve yeni seçim yoksa bağlantı korunur
  if (
    !firm.customerId &&
    existing?.customerId &&
    key !== "" &&
    companyKey(existing.name) === key
  ) {
    return { customerId: existing.customerId, customerLink: existing.customerLink };
  }

  // Yetkisi olmayanın kaydı firma kaydına katılmaz
  if (!canSuggestCompanies(permissions)) return NO_LINK;

  if (firm.customerId) {
    const target = await followMerge(db, firm.customerId);
    if (target) {
      return {
        customerId: target.id,
        customerLink:
          existing?.customerId === target.id && existing.customerLink
            ? existing.customerLink
            : "SELECTED",
      };
    }
  }

  if (key === "") return NO_LINK;

  const name = firm.name.trim();
  const created = await db.customer.create({
    data: {
      source: "USER",
      name,
      address1: firm.address?.trim() || null,
      city: firm.city?.trim() || null,
      district: firm.district?.trim() || null,
      searchText: buildCustomerSearchText([name, firm.district, firm.city]),
      createdById: userId,
    },
    select: { id: true },
  });
  return { customerId: created.id, customerLink: "CREATED" };
}

export type ContactInput = {
  fullName: string;
  role?: string | null;
  phone?: string | null;
  email?: string | null;
};

const textOrNull = (value: string | null | undefined) =>
  value && value.trim() !== "" ? value.trim() : null;

/**
 * Görüşülen kişileri firmanın kişi listesine yazar. Aynı adlı kişi varsa:
 * bu kayıt daha yeniyse bilgileri güncellenir, eskiyse sadece boş alanları doldurulur.
 */
export async function recordContacts(
  db: Db,
  options: {
    customerId: number;
    persons: ContactInput[];
    sourceType: ContactSourceType;
    sourceId: number | null;
    userId: number | null;
    seenAt: Date;
  },
): Promise<void> {
  const { customerId, persons, sourceType, sourceId, userId, seenAt } = options;

  for (const person of persons) {
    const fullName = textOrNull(person.fullName);
    const matchKey = fullName ? personKey(fullName) : "";
    if (!fullName || !matchKey) continue;

    const incoming = {
      role: textOrNull(person.role),
      phone: textOrNull(person.phone),
      email: textOrNull(person.email),
    };

    const current = await db.customerContact.findUnique({
      where: { customerId_matchKey: { customerId, matchKey } },
    });

    if (!current) {
      await db.customerContact.create({
        data: {
          customerId,
          fullName,
          matchKey,
          ...incoming,
          sourceType,
          sourceId,
          createdById: userId,
          lastSeenAt: seenAt,
        },
      });
      continue;
    }

    const isNewer = seenAt >= current.lastSeenAt;
    await db.customerContact.update({
      where: { id: current.id },
      data: isNewer
        ? {
            fullName,
            role: incoming.role ?? current.role,
            phone: incoming.phone ?? current.phone,
            email: incoming.email ?? current.email,
            sourceType,
            sourceId,
            lastSeenAt: seenAt,
          }
        : {
            role: current.role ?? incoming.role,
            phone: current.phone ?? incoming.phone,
            email: current.email ?? incoming.email,
          },
    });
  }
}

/**
 * Bir firmayı başka bir firmaya birleştirir: ziyaretler, Check-Up'lar, teklifler
 * ve kişiler asıl firmaya taşınır, kopya firma pasif olur ve silinmez.
 */
export async function mergeCustomer(db: Db, fromId: number, intoId: number): Promise<void> {
  if (fromId === intoId) return;

  await db.salesVisit.updateMany({ where: { customerId: fromId }, data: { customerId: intoId } });
  await db.checkup.updateMany({ where: { customerId: fromId }, data: { customerId: intoId } });
  await db.offer.updateMany({ where: { customerId: fromId }, data: { customerId: intoId } });
  // Cari kodları asıl firmaya geçer (kod tekil: bir kod tek firmada)
  await db.customerCode.updateMany({ where: { customerId: fromId }, data: { customerId: intoId } });

  const contacts = await db.customerContact.findMany({ where: { customerId: fromId } });
  for (const contact of contacts) {
    await recordContacts(db, {
      customerId: intoId,
      persons: [contact],
      sourceType: contact.sourceType,
      sourceId: contact.sourceId,
      userId: contact.createdById,
      seenAt: contact.lastSeenAt,
    });
  }
  await db.customerContact.deleteMany({ where: { customerId: fromId } });

  await db.customer.update({
    where: { id: fromId },
    data: { mergedIntoId: intoId, isActive: false },
  });
}

const digitsOf = (value: string | null) => (value ?? "").replace(/\D/g, "");

/**
 * Cari aktarımından sonra: cariye girmiş kullanıcı firmalarını cari kaydına birleştirir,
 * böylece aynı firma listede iki kez görünmez. Vergi no aynıysa ya da ünvan (şirket
 * ekleri hariç) TEK bir cari firmayla aynıysa birleştirilir. Hiçbir şey silinmez.
 */
export async function mergeUserFirmsIntoCari(db: Db): Promise<number> {
  const userFirms = await db.customer.findMany({
    where: { source: "USER", mergedIntoId: null },
    select: { id: true, name: true, taxNumber: true },
  });
  if (userFirms.length === 0) return 0;

  const cariFirms = await db.customer.findMany({
    where: { source: "CARI", mergedIntoId: null },
    select: { id: true, name: true, taxNumber: true },
  });
  const byName = new Map<string, number[]>();
  const byTax = new Map<string, number[]>();
  const add = (map: Map<string, number[]>, key: string, id: number) =>
    map.set(key, [...(map.get(key) ?? []), id]);
  for (const firm of cariFirms) {
    const key = companyKey(firm.name);
    if (key) add(byName, key, firm.id);
    const tax = digitsOf(firm.taxNumber);
    if (tax.length >= 10) add(byTax, tax, firm.id);
  }

  let merged = 0;
  for (const firm of userFirms) {
    const tax = digitsOf(firm.taxNumber);
    const candidates =
      (tax.length >= 10 ? byTax.get(tax) : undefined) ?? byName.get(companyKey(firm.name)) ?? [];
    if (candidates.length === 1) {
      await mergeCustomer(db, firm.id, candidates[0]);
      merged++;
    }
  }
  return merged;
}
