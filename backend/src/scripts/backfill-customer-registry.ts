/**
 * Firma kaydı: yeni yapıya geçişte eski kayıtları bağlar (bir kere çalıştırılır).
 *
 * Kullanım (backend klasöründe):
 *   npm run backfill:customers -- --dry   (sadece sayar, hiçbir şey yazmaz)
 *   npm run backfill:customers            (yazar)
 *
 * Yeni yapıdan ÖNCE girilmiş ziyaret, Check-Up ve tekliflerde firma listeden seçilmedi,
 * bu yüzden hangi firmaya ait oldukları bilinmiyor. Betik bunları bir kereliğine bağlar.
 * Sadece firma önerisi yetkisi olan (companies:suggest / offers:create, Admin) kişilerin
 * kayıtları:
 *   ünvan (şirket ekleri hariç) TEK bir firmayla aynıysa ona bağlanır,
 *   hiç yoksa kullanıcı firması oluşturulur,
 *   aynı adlı birden fazla firma varsa bağlanmaz.
 * Yetkisi olmayanların kayıtlarına dokunulmaz. Bağlanan ziyaret ve Check-Up'lardaki
 * görüşülen kişiler firmanın kişi listesine yazılır.
 *
 * Bu isim karşılaştırması sadece bu betikte, hafızada yapılır; veritabanına anahtar
 * yazılmaz. Günlük kullanımda kayıt, listeden seçimle bağlanır.
 *
 * Tekrar çalıştırılabilir: zaten bağlı kayıtları atlar. Birine sonradan yetki verilirse
 * o kişinin eski kayıtlarını katmak için tekrar çalıştırmak yeterli.
 */
import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../generated/prisma/client.js";
import {
  companyKey,
  recordContacts,
  resolveCustomer,
  SUGGEST_PERMISSIONS,
  type ContactInput,
  type CustomerLink,
} from "../services/customer-registry.js";

type Counter = { linked: number; created: number; ambiguous: number; skipped: number };
const newCounter = (): Counter => ({ linked: 0, created: 0, ambiguous: 0, skipped: 0 });

const textOrNull = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

function checkupPersons(value: unknown): ContactInput[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const person = item as Record<string, unknown>;
    const fullName = textOrNull(person.fullName);
    return fullName
      ? [{ fullName, role: textOrNull(person.role), phone: textOrNull(person.phone), email: textOrNull(person.email) }]
      : [];
  });
}

async function main() {
  const dryRun = process.argv.includes("--dry");

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL tanımlı değil (.env dosyasını kontrol edin).");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

  try {
    // Ünvan (şirket ekleri hariç) -> firma numaraları: sadece bu çalıştırmada, hafızada
    const customers = await prisma.customer.findMany({
      where: { mergedIntoId: null },
      select: { id: true, name: true },
    });
    const byName = new Map<string, number[]>();
    for (const customer of customers) {
      const key = companyKey(customer.name);
      if (key) byName.set(key, [...(byName.get(key) ?? []), customer.id]);
    }
    console.log(`Firma sayısı: ${customers.length}`);

    /**
     * Eski kaydı bağlar: tek eşleşme varsa ona, hiç yoksa yeni kullanıcı firması,
     * birden fazlaysa bağlamaz. Deneme modunda hiçbir şey yazmadan sayar.
     */
    let fakeId = -1;
    const linkLegacy = async (
      name: string,
      counter: Counter,
      create: () => Promise<CustomerLink>,
    ): Promise<CustomerLink | null> => {
      const key = companyKey(name);
      if (!key) {
        counter.skipped++;
        return null;
      }
      const ids = byName.get(key) ?? [];
      if (ids.length > 1) {
        counter.ambiguous++;
        return null;
      }
      if (ids.length === 1) {
        counter.linked++;
        return { customerId: ids[0], customerLink: "AUTO" };
      }
      counter.created++;
      const link: CustomerLink = dryRun
        ? { customerId: fakeId--, customerLink: "CREATED" }
        : await create();
      if (link.customerId) byName.set(key, [link.customerId]);
      return link;
    };

    // Firma önerisi yetkisi olanlar
    const permittedUsers = await prisma.user.findMany({
      where: {
        OR: [
          { role: "ADMIN" },
          { extraPermissions: { some: { permission: { in: [...SUGGEST_PERMISSIONS] } } } },
          {
            roleAssignments: {
              some: { role: { permissions: { some: { permission: { in: [...SUGGEST_PERMISSIONS] } } } } },
            },
          },
        ],
      },
      select: { id: true, firstName: true, lastName: true },
    });
    const permitted = new Set(permittedUsers.map((user) => user.id));
    console.log(
      `Firma önerisi yetkisi olan kişi: ${permittedUsers.length} (${permittedUsers
        .map((user) => `${user.firstName} ${user.lastName}`)
        .join(", ")})`,
    );
    const permissions = [...SUGGEST_PERMISSIONS];

    // Ziyaretler (eskiden yeniye: kişilerin son bilgisi en yeni ziyaretten kalır)
    const visits = await prisma.salesVisit.findMany({
      where: { customerId: null },
      orderBy: { visitedAt: "asc" },
      select: {
        id: true, repId: true, firmName: true, address: true, visitedAt: true,
        contactName: true, contactTitle: true, phone: true, email: true,
      },
    });
    const visitCounter = newCounter();
    for (const visit of visits) {
      if (!permitted.has(visit.repId)) {
        visitCounter.skipped++;
        continue;
      }
      const link = await linkLegacy(visit.firmName, visitCounter, () =>
        resolveCustomer(prisma, {
          firm: { name: visit.firmName, address: visit.address },
          userId: visit.repId,
          permissions,
        }),
      );
      if (dryRun || !link?.customerId) continue;
      await prisma.salesVisit.update({ where: { id: visit.id }, data: link });
      await recordContacts(prisma, {
        customerId: link.customerId,
        persons: [{ fullName: visit.contactName, role: visit.contactTitle, phone: visit.phone, email: visit.email }],
        sourceType: "VISIT",
        sourceId: visit.id,
        userId: visit.repId,
        seenAt: visit.visitedAt,
      });
    }

    // Check-Up'lar
    const checkups = await prisma.checkup.findMany({
      where: { customerId: null },
      orderBy: { updatedAt: "asc" },
      select: {
        id: true, createdById: true, companyName: true, address: true, city: true,
        district: true, contactPersons: true, updatedAt: true,
      },
    });
    const checkupCounter = newCounter();
    for (const checkup of checkups) {
      if (!permitted.has(checkup.createdById)) {
        checkupCounter.skipped++;
        continue;
      }
      const link = await linkLegacy(checkup.companyName, checkupCounter, () =>
        resolveCustomer(prisma, {
          firm: {
            name: checkup.companyName,
            address: checkup.address,
            city: checkup.city,
            district: checkup.district,
          },
          userId: checkup.createdById,
          permissions,
        }),
      );
      if (dryRun || !link?.customerId) continue;
      // updatedAt değişmesin: rapor durumu ve liste sırası etkilenmesin
      await prisma.checkup.update({
        where: { id: checkup.id },
        data: { ...link, updatedAt: checkup.updatedAt },
      });
      await recordContacts(prisma, {
        customerId: link.customerId,
        persons: checkupPersons(checkup.contactPersons),
        sourceType: "CHECKUP",
        sourceId: checkup.id,
        userId: checkup.createdById,
        seenAt: checkup.updatedAt,
      });
    }

    // Teklifler (firma listesinden seçilmeden yazılmış olanlar)
    const offers = await prisma.offer.findMany({
      where: { customerId: null },
      orderBy: { createdAt: "asc" },
      select: { id: true, createdById: true, customerName: true, customerAddress: true },
    });
    const offerCounter = newCounter();
    for (const offer of offers) {
      if (!permitted.has(offer.createdById)) {
        offerCounter.skipped++;
        continue;
      }
      const link = await linkLegacy(offer.customerName, offerCounter, () =>
        resolveCustomer(prisma, {
          firm: { name: offer.customerName, address: offer.customerAddress },
          userId: offer.createdById,
          permissions,
        }),
      );
      if (dryRun || !link?.customerId) continue;
      await prisma.offer.update({ where: { id: offer.id }, data: { customerId: link.customerId } });
    }

    const line = (label: string, total: number, c: Counter) =>
      console.log(
        `${label.padEnd(10)} toplam ${String(total).padStart(5)} | mevcut firmaya bağlanan ${c.linked}, ` +
          `yeni firma oluşturulan ${c.created}, aynı adlı birden fazla firma (bağlanmadı) ${c.ambiguous}, ` +
          `yetkisiz / adsız (dokunulmadı) ${c.skipped}`,
      );
    console.log(dryRun ? "\n--dry: veritabanına bir şey yazılmadı. Olacaklar:" : "\nBitti:");
    line("Ziyaret", visits.length, visitCounter);
    line("Check-Up", checkups.length, checkupCounter);
    line("Teklif", offers.length, offerCounter);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("\nEşleştirme başarısız:", error instanceof Error ? error.message : error);
  process.exit(1);
});
