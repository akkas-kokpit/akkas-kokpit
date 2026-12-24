/**
 * YALNIZ YEREL DENEME: Günlük görünüm ve araç raporları için uydurma ulaşım kayıtları.
 *   npx tsx fake-ulasim.ts        → ekler
 *   npx tsx fake-ulasim.ts sil    → eklediklerini siler
 * Commit edilmez.
 */
import { env, prisma } from "./src/config/env.js";

const TAG = "[TEST]";
const DAY_MS = 24 * 60 * 60 * 1000;

async function main() {
  const url = new URL(env.databaseUrl);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error(`Yerel veritabanı değil (${url.hostname}), durduruldu.`);
  }
  console.log(`Veritabanı: ${url.hostname}:${url.port}${url.pathname}`);

  const removed = await prisma.dailyEntry.deleteMany({
    where: { description: { startsWith: TAG } },
  });
  if (removed.count > 0) console.log(`Eski test kayıtları silindi: ${removed.count}`);
  if (process.argv[2] === "sil") return;

  const todayText = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
  }).format(new Date());
  const today = new Date(`${todayText}T00:00:00Z`);
  const tomorrow = new Date(today.getTime() + DAY_MS);
  const now = new Date();

  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      dailyEntries: { none: { entryDate: { in: [today, tomorrow] } } },
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      assignments: {
        where: {
          cancelledAt: null,
          startedAt: { lte: now },
          OR: [{ endedAt: null }, { endedAt: { gt: now } }],
        },
        select: { vehicleId: true, vehicle: { select: { plate: true } } },
        take: 1,
      },
    },
    orderBy: { id: "asc" },
  });

  const free = users.filter((u) => u.assignments.length === 0);
  const driving = users.filter((u) => u.assignments.length > 0);
  if (free.length < 3) throw new Error("Aracı olmayan en az 3 kişi gerekiyor.");

  type Row = {
    user: (typeof users)[number];
    date: Date;
    transportMode: "COMPANY_VEHICLE" | "PERSONAL_VEHICLE" | "PUBLIC_TRANSPORT";
    text: string;
    personalPlate?: string;
    vehicleId?: number;
  };

  const rows: Row[] = [
    { user: free[0], date: today, transportMode: "PERSONAL_VEHICLE", personalPlate: "34 TST 001", text: "Çağlayan, Kağıthane firma ziyaretleri" },
    { user: free[0], date: tomorrow, transportMode: "PERSONAL_VEHICLE", personalPlate: "34 TST 001", text: "YARIN: Şişli, Beşiktaş" },
    { user: free[1], date: today, transportMode: "PUBLIC_TRANSPORT", text: "KVK eğitimi verilecek.\nSonra Beylikdüzü firmalarına geçilecek." },
    { user: free[1], date: tomorrow, transportMode: "PUBLIC_TRANSPORT", text: "YARIN: Selimpaşa" },
    { user: free[2], date: today, transportMode: "PERSONAL_VEHICLE", personalPlate: "34 TST 002", text: "Sabah Ataşehir" },
    { user: free[2], date: today, transportMode: "PUBLIC_TRANSPORT", text: "Öğleden sonra Kadıköy" },
  ];

  // Şirket aracı atanmış ama şahsi araçla giden
  if (driving[0]) {
    rows.push({ user: driving[0], date: today, transportMode: "PERSONAL_VEHICLE", personalPlate: "34 TST 003", text: "Şirket aracı serviste, Tuzla" });
  }
  // Aynı gün hem şirket aracı hem toplu taşıma
  if (driving[1]) {
    rows.push(
      { user: driving[1], date: today, transportMode: "COMPANY_VEHICLE", vehicleId: driving[1].assignments[0].vehicleId, text: "Sabah Gebze" },
      { user: driving[1], date: today, transportMode: "PUBLIC_TRANSPORT", text: "Öğleden sonra Üsküdar" },
    );
  }

  for (const row of rows) {
    await prisma.dailyEntry.create({
      data: {
        userId: row.user.id,
        entryDate: row.date,
        type: "PLANNED",
        transportMode: row.transportMode,
        personalPlate: row.personalPlate ?? null,
        vehicleId: row.vehicleId ?? null,
        description: `${TAG} ${row.text}`,
      },
    });
    console.log(
      row.date.toISOString().slice(0, 10),
      `${row.user.firstName} ${row.user.lastName}`,
      row.transportMode,
      row.personalPlate ?? "",
    );
  }
  console.log(`Eklendi: ${rows.length} kayıt`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
