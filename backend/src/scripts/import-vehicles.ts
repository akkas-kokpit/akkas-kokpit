import { prisma } from "../config/env.js";

const vehicles = [
  ["34 FR 0794", "Fiat Fiorino"],
  ["34 HT 7794", "Skoda Rapid"],
  ["34 RM 0189", "Seat Ibiza"],
  ["34 FR 9026", "Seat Ibiza"],
  ["34 PL 6791", "Citroen C-Elysee"],
  ["34 PL 6792", "Citroen C-Elysee"],
  ["34 RM 3011", "Citroen C-Elysee"],
  ["34 RM 3012", "Citroen C-Elysee"],
  ["34 RM 3014", "Citroen C-Elysee"],
  ["34 PL 6906", "Toyota Corolla"],
  ["34 CMD 280", "Hyundai Elantra"],
  ["34 CMD 295", "Hyundai Elantra"],
  ["34 CMH 578", "Renault Clio"],
  ["34 CMH 569", "Renault Clio"],
  ["34 CMT 772", "Fiat Egea"],
  ["34 CMT 776", "Fiat Egea"],
  ["34 CMR 756", "Fiat Egea"],
  ["34 CMR 773", "Fiat Egea"],
  ["34 BCR 349", "Fiat Egea"],
  ["34 BCR 339", "Fiat Egea"],
  ["34 EKE 455", "Hyundai i20"],
  ["34 EKE 489", "Hyundai i20"],
  ["34 EKE 519", "Hyundai i20"],
  ["34 EKE 552", "Hyundai i20"],
  ["34 EVD 851", "Fiat Fiorino"],
  ["34 GCV 210", "Renault Taliant"],
] as const;

function normalizePlate(plate: string): string {
  return plate.replace(/\s+/g, "").toUpperCase();
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL tanımlı değil.");
  }

  const target = new URL(databaseUrl);
  console.log(`Hedef: ${target.host}${target.pathname}`);

  const existing = await prisma.vehicle.findMany({
    select: { plate: true },
  });

  const existingPlates = new Set(
    existing.map((vehicle) => normalizePlate(vehicle.plate)),
  );

  const data = vehicles
    .filter(([plate]) => !existingPlates.has(normalizePlate(plate)))
    .map(([plate, brandModel]) => ({
      plate,
      brandModel,
      usageType: null,
      isActive: true,
    }));

  console.log(`Listedeki araç: ${vehicles.length}`);
  console.log(`Mevcut olduğu için atlanan: ${vehicles.length - data.length}`);

  if (data.length === 0) {
    console.log("Tüm araçlar zaten kayıtlı. Yeni kayıt eklenmedi.");
    return;
  }

  const result = await prisma.vehicle.createMany({
    data,
    skipDuplicates: true,
  });

  console.log(`Tamamlandı: ${result.count} araç eklendi.`);
  console.log("Kullanım türleri boş bırakıldı: Sonra belirlenecek.");
}

main()
  .catch((error: unknown) => {
    console.error(
      "Araçlar eklenemedi:",
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
