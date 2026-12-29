import { Router } from "express";

import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import { authenticate, requirePasswordChanged } from "../middlewares/auth.js";
import { canSuggestCompanies, companyKey } from "../services/customer-registry.js";
import { normalizeSearch } from "../utils/customer-search.js";

/**
 * Firma adı yazılan formlar (müşteri ziyareti, Check-Up, teklif) için öneriler.
 *
 * Yetkisi olan (companies:suggest; kişiye ya da kişinin kendi rolüne verilir, ekipten gelmez):
 *   firma kaydının tamamı: cari firmalar ve yetkililerin eklediği firmalar;
 *   seçilen firmanın adresi, çalışan sayısı ve herkesin girdiği görüşülen kişiler.
 * Yetkisi olmayan:
 *   sadece kendi girdiği ziyaret ve Check-Up'lardaki firmalar ve kişiler,
 *   kendi yazdığı hâliyle. Firma kaydından hiçbir bilgi görmez.
 *
 * Ziyaret notları, Check-Up cevapları ve TC kimlik no hiçbir zaman dönmez.
 */
export const customerRouter = Router();

customerRouter.use(authenticate, requirePasswordChanged);

const isTcLike = (value: string | null) => /^\d{11}$/.test(value ?? "");

const textOrNull = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

const joinAddress = (
  street: string | null,
  district: string | null,
  city: string | null,
) => [street, [district, city].filter(Boolean).join(" / ")].filter(Boolean).join(" ") || null;

const fullName = (person: { firstName: string; lastName: string } | null) =>
  person ? `${person.firstName} ${person.lastName}`.trim() : null;

function readQuery(raw: unknown, maxLimit: number, defaultLimit: number, limitRaw: unknown) {
  const q = normalizeSearch(String(raw ?? "")).slice(0, 100);
  const limit = Math.min(Math.max(Number(limitRaw) || defaultLimit, 1), maxLimit);
  return { q, limit, words: q.split(" ").filter(Boolean).slice(0, 6) };
}

type FirmPerson = {
  fullName: string;
  role: string | null;
  phone: string | null;
  email: string | null;
  /** DİA cari kartından aktarılan kişi (birden çok numara / e-posta olabilir) */
  fromCari?: boolean;
};

/* =================================================================
 * Öneri listesi
 * ================================================================= */

/**
 * GET /api/customers/search?q=akk&limit=10
 * Yetkisi olan: firma kaydında arar (ad, vergi no, ilçe, şehir).
 * Yetkisi olmayan: sadece kendi girdiği firmalarda arar.
 */
customerRouter.get("/search", async (req, res, next) => {
  try {
    const { q, limit, words } = readQuery(req.query.q, 25, 10, req.query.limit);
    if (q.length < 2) {
      res.status(200).json({ customers: [] });
      return;
    }

    const user = req.user!;
    const customers = canSuggestCompanies(user.permissions)
      ? await searchRegistry(q, words, limit)
      : await searchOwnFirms(user.id, q, words, limit);

    res.status(200).json({ customers });
  } catch (error) {
    next(error);
  }
});

/** Öneri listesinde gösterilen firma bilgileri */
const REGISTRY_SELECT = {
  id: true,
  source: true,
  name: true,
  units: true,
  address1: true,
  address2: true,
  district: true,
  city: true,
  taxOffice: true,
  taxNumber: true,
  createdAt: true,
  createdBy: { select: { firstName: true, lastName: true } },
  contacts: {
    select: { lastSeenAt: true },
    orderBy: { lastSeenAt: "desc" },
    take: 1,
  },
} satisfies Prisma.CustomerSelect;

type RegistryRow = Prisma.CustomerGetPayload<{ select: typeof REGISTRY_SELECT }>;

/** Firma kaydı satırını öneri biçimine çevirir (TC sayılan vergi no gizlenir) */
function toOption(row: RegistryRow) {
  return {
    id: row.id,
    source: row.source,
    name: row.name,
    title: null,
    units: row.units,
    address1: row.address1,
    address2: row.address2,
    district: row.district,
    city: row.city,
    taxOffice: row.taxOffice,
    // 11 haneli "vergi no" şahıs firmasında TC'dir: gösterme
    taxNumber: isTcLike(row.taxNumber) ? null : row.taxNumber,
    fullAddress:
      joinAddress(
        [row.address1, row.address2].filter(Boolean).join(" ") || null,
        row.district,
        row.city,
      ) ?? "",
    createdByName: row.source === "USER" ? fullName(row.createdBy) : null,
    createdAt: row.createdAt,
    lastSeenAt: row.contacts[0]?.lastSeenAt ?? null,
  };
}

async function searchRegistry(q: string, words: string[], limit: number) {
  const rows = await prisma.customer.findMany({
    where: {
      isActive: true,
      mergedIntoId: null,
      AND: words.map((word) => ({ searchText: { contains: word } })),
    },
    select: REGISTRY_SELECT,
    orderBy: { name: "asc" },
    take: 100,
  });

  // Adı aranan metinle başlayanlar, sonra daha önce görüşülenler öne
  const startsWith = (value: string) => normalizeSearch(value).startsWith(q);
  return rows
    .map((row) => ({
      rank: (startsWith(row.name) ? 0 : 2) + (row.contacts.length > 0 ? 0 : 1),
      row,
    }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ row }) => toOption(row));
}

/* =================================================================
 * Benzer firmalar (kaydetmeden önce uyarı)
 * ================================================================= */

/** İki kelime arasındaki harf farkı (ekleme, silme, değiştirme sayısı) */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      rowMin = Math.min(rowMin, current[j]);
    }
    if (rowMin > max) return max + 1;
    previous = current;
  }
  return previous[b.length];
}

/** "yildz" ile "yildiz" aynı kelime sayılır: kısa kelimede 1, uzunda 2 harf farkına kadar */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  if (shorter < 4) return false;
  const allowed = Math.max(a.length, b.length) >= 7 ? 2 : 1;
  return editDistance(a, b, allowed) <= allowed;
}

/**
 * Benzerlik (0–1): yazılan adın kelimelerinin firmada geçme oranı ağırlıklı.
 * "yildiz ambalaj" ile "yildiz plastik ambalaj" 0,9; "yildiz insaat" 0,5.
 */
function similarity(query: string[], candidate: string[]): number {
  if (query.length === 0 || candidate.length === 0) return 0;
  const matched = query.filter((word) => candidate.some((other) => sameWord(word, other))).length;
  return (matched / query.length) * 0.7 + (matched / candidate.length) * 0.3;
}

const SIMILAR_THRESHOLD = 0.6;
const SIMILAR_LIMIT = 5;

/**
 * GET /api/customers/similar?name=Yıldız Ambalaj
 * Listeden seçilmeden yazılan firma kaydedilmeden önce: benzer adlı kayıtlı firmalar.
 * Kullanıcı birini seçer ya da yeni firma olarak ekler; sunucu kendi başına bağlamaz.
 * Sadece firma önerisi yetkisi olanlar (diğerleri firma eklemediği için boş liste).
 */
customerRouter.get("/similar", async (req, res, next) => {
  try {
    const words = companyKey(String(req.query.name ?? "").slice(0, 300))
      .split(" ")
      .filter((word) => word.length >= 2)
      .slice(0, 6);

    if (!canSuggestCompanies(req.user!.permissions) || words.length === 0) {
      res.status(200).json({ customers: [] });
      return;
    }

    // Aday firmalar: en uzun iki kelimenin ilk harfleri geçen firmalar
    // (harf hatası çoğunlukla kelimenin başında değil)
    const prefixes = [...words]
      .filter((word) => word.length >= 3)
      .sort((a, b) => b.length - a.length)
      .slice(0, 2)
      .map((word) => word.slice(0, word.length >= 5 ? 4 : 3));
    if (prefixes.length === 0) prefixes.push(words[0]);

    const candidates = await prisma.customer.findMany({
      where: {
        isActive: true,
        mergedIntoId: null,
        OR: prefixes.map((prefix) => ({ searchText: { contains: prefix } })),
      },
      select: { id: true, name: true },
      take: 2000,
    });

    const best = candidates
      .map((candidate) => ({
        id: candidate.id,
        score: similarity(words, companyKey(candidate.name).split(" ").filter(Boolean)),
      }))
      .filter((item) => item.score >= SIMILAR_THRESHOLD)
      .sort((a, b) => b.score - a.score)
      .slice(0, SIMILAR_LIMIT);

    if (best.length === 0) {
      res.status(200).json({ customers: [] });
      return;
    }

    const rows = await prisma.customer.findMany({
      where: { id: { in: best.map((item) => item.id) } },
      select: REGISTRY_SELECT,
    });
    const order = new Map(best.map((item, index) => [item.id, index]));
    const customers = rows
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
      .map(toOption);

    res.status(200).json({ customers });
  } catch (error) {
    next(error);
  }
});

/** Kişinin kendi girdiği ziyaret ve Check-Up'lardaki firma adları */
async function ownFirmNames(userId: number) {
  const [visits, checkups] = await Promise.all([
    prisma.salesVisit.findMany({
      where: { repId: userId },
      orderBy: { visitedAt: "desc" },
      select: { firmName: true, address: true, visitedAt: true },
    }),
    prisma.checkup.findMany({
      where: { createdById: userId },
      orderBy: { updatedAt: "desc" },
      select: { companyName: true, address: true, district: true, city: true, updatedAt: true },
    }),
  ]);

  // Aynı firma (şirket ekleri ve yazım farkı hariç) tek satır; en yeni kayıt kullanılır
  const firms = new Map<string, { name: string; address: string | null; lastSeenAt: Date }>();
  const add = (name: string, address: string | null, date: Date) => {
    const key = companyKey(name);
    if (!key) return;
    const current = firms.get(key);
    if (!current || date > current.lastSeenAt) {
      firms.set(key, { name, address: address ?? current?.address ?? null, lastSeenAt: date });
    }
  };
  visits.forEach((visit) => add(visit.firmName, textOrNull(visit.address), visit.visitedAt));
  checkups.forEach((checkup) =>
    add(
      checkup.companyName,
      joinAddress(textOrNull(checkup.address), textOrNull(checkup.district), textOrNull(checkup.city)),
      checkup.updatedAt,
    ),
  );
  return firms;
}

async function searchOwnFirms(userId: number, q: string, words: string[], limit: number) {
  const firms = [...(await ownFirmNames(userId)).values()]
    .filter((firm) => {
      const text = normalizeSearch(firm.name);
      return words.every((word) => text.includes(word));
    })
    .sort(
      (a, b) =>
        Number(!normalizeSearch(a.name).startsWith(q)) -
          Number(!normalizeSearch(b.name).startsWith(q)) ||
        b.lastSeenAt.getTime() - a.lastSeenAt.getTime(),
    )
    .slice(0, limit);

  return firms.map((firm, index) => ({
    // Firma kaydında değil: numara yok (ekranda ayırt etmek için eksi sayı)
    id: -(index + 1),
    source: "OWN" as const,
    name: firm.name,
    title: null,
    units: [],
    address1: null,
    address2: null,
    district: null,
    city: null,
    taxOffice: null,
    taxNumber: null,
    fullAddress: firm.address ?? "",
    createdByName: null,
    createdAt: null,
    lastSeenAt: firm.lastSeenAt,
  }));
}

/* =================================================================
 * Seçilen firmanın bilgileri
 * ================================================================= */

/**
 * GET /api/customers/firm-contact?customerId=12  (yetkisi olan, firma kaydından)
 * GET /api/customers/firm-contact?name=Yıldız Ambalaj  (yetkisi olmayan, kendi kayıtlarından)
 * Adres, çalışan sayısı ve görüşülen kişiler. Bilgi yoksa contact: null.
 */
customerRouter.get("/firm-contact", async (req, res, next) => {
  try {
    const user = req.user!;
    const customerId = Number(req.query.customerId);
    const name = String(req.query.name ?? "").slice(0, 300);

    const contact =
      canSuggestCompanies(user.permissions) && Number.isInteger(customerId) && customerId > 0
        ? await registryContact(customerId)
        : await ownContact(user.id, name);

    res.status(200).json({ contact });
  } catch (error) {
    next(error);
  }
});

async function registryContact(customerId: number) {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: {
      address1: true,
      address2: true,
      district: true,
      city: true,
      contacts: {
        orderBy: { lastSeenAt: "desc" },
        // DİA cari kartından gelen kişiler de var (yetkili, muhtelif cep/telefon/e-posta)
        take: 20,
        select: {
          fullName: true,
          role: true,
          phone: true,
          email: true,
          sourceType: true,
          lastSeenAt: true,
        },
      },
    },
  });
  if (!customer) return null;

  const [visit, checkup] = await Promise.all([
    prisma.salesVisit.findFirst({
      where: { customerId },
      orderBy: { visitedAt: "desc" },
      select: { address: true, employeeCount: true, visitedAt: true },
    }),
    prisma.checkup.findFirst({
      where: { customerId },
      orderBy: { updatedAt: "desc" },
      select: { address: true, district: true, city: true, employeeCount: true, updatedAt: true },
    }),
  ]);

  const street =
    [customer.address1, customer.address2].filter(Boolean).join(" ") ||
    textOrNull(checkup?.address);
  const city = customer.city ?? textOrNull(checkup?.city);
  const district = customer.district ?? textOrNull(checkup?.district);

  // Çalışan sayısı: bağlı en yeni ziyaret ya da Check-Up'tan
  const counts = [
    visit?.employeeCount != null ? { value: visit.employeeCount, date: visit.visitedAt } : null,
    checkup?.employeeCount != null
      ? { value: checkup.employeeCount, date: checkup.updatedAt }
      : null,
  ]
    .filter((item) => item !== null)
    .sort((a, b) => b.date.getTime() - a.date.getTime());

  const newest = customer.contacts[0];
  const dates = [newest?.lastSeenAt, visit?.visitedAt, checkup?.updatedAt].filter(
    (date): date is Date => !!date,
  );

  return {
    date: dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null,
    fullAddress: joinAddress(street || null, district, city) ?? textOrNull(visit?.address),
    street: street || null,
    city,
    district,
    employeeCount: counts[0]?.value ?? null,
    persons: customer.contacts.map(
      (person): FirmPerson => ({
        fullName: person.fullName,
        role: person.role,
        phone: person.phone,
        email: person.email,
        fromCari: person.sourceType === "CARI",
      }),
    ),
    personsFrom: newest
      ? {
          source:
            newest.sourceType === "CHECKUP"
              ? ("checkup" as const)
              : newest.sourceType === "CARI"
                ? ("cari" as const)
                : ("visit" as const),
          date: newest.lastSeenAt,
        }
      : null,
  };
}

/** Yetkisi olmayan: aynı firmaya kendi girdiği en yeni kayıtlar */
async function ownContact(userId: number, name: string) {
  const key = companyKey(name);
  if (!key) return null;

  const [visits, checkups] = await Promise.all([
    prisma.salesVisit.findMany({
      where: { repId: userId },
      orderBy: { visitedAt: "desc" },
      select: {
        firmName: true,
        address: true,
        employeeCount: true,
        contactName: true,
        contactTitle: true,
        phone: true,
        email: true,
        visitedAt: true,
      },
    }),
    prisma.checkup.findMany({
      where: { createdById: userId },
      orderBy: { updatedAt: "desc" },
      select: {
        companyName: true,
        address: true,
        district: true,
        city: true,
        employeeCount: true,
        contactPersons: true,
        updatedAt: true,
      },
    }),
  ]);

  const visit = visits.find((row) => companyKey(row.firmName) === key);
  const checkup = checkups.find((row) => companyKey(row.companyName) === key);
  if (!visit && !checkup) return null;

  const checkupPersons: FirmPerson[] = (
    Array.isArray(checkup?.contactPersons) ? checkup.contactPersons : []
  ).flatMap((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const person = item as Record<string, unknown>;
    const personName = textOrNull(person.fullName);
    return personName
      ? [
          {
            fullName: personName,
            role: textOrNull(person.role),
            phone: textOrNull(person.phone),
            email: textOrNull(person.email),
          },
        ]
      : [];
  });
  const visitPersons: FirmPerson[] = visit
    ? [
        {
          fullName: visit.contactName,
          role: visit.contactTitle,
          phone: visit.phone,
          email: visit.email,
        },
      ]
    : [];

  const visitIsNewer = !!visit && (!checkup || visit.visitedAt >= checkup.updatedAt);
  const persons = visitIsNewer && visitPersons.length ? visitPersons : checkupPersons.length ? checkupPersons : visitPersons;
  const personsFromVisit = persons === visitPersons;

  const street = textOrNull(checkup?.address);
  const city = textOrNull(checkup?.city);
  const district = textOrNull(checkup?.district);
  const counts = [
    visit?.employeeCount != null ? { value: visit.employeeCount, date: visit.visitedAt } : null,
    checkup?.employeeCount != null
      ? { value: checkup.employeeCount, date: checkup.updatedAt }
      : null,
  ]
    .filter((item) => item !== null)
    .sort((a, b) => b.date.getTime() - a.date.getTime());

  return {
    date: visitIsNewer ? visit!.visitedAt : checkup!.updatedAt,
    fullAddress:
      (visitIsNewer ? textOrNull(visit?.address) : null) ??
      joinAddress(street, district, city) ??
      textOrNull(visit?.address),
    street,
    city,
    district,
    employeeCount: counts[0]?.value ?? null,
    persons,
    personsFrom: persons.length
      ? personsFromVisit
        ? { source: "visit" as const, date: visit!.visitedAt }
        : { source: "checkup" as const, date: checkup!.updatedAt }
      : null,
  };
}
