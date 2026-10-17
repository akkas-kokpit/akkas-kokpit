import { prisma } from "../config/env.js";

/**
 * Modül oluşturur ya da adını günceller.
 * Kullanım: npx tsx src/scripts/create-module.ts <KOD> "<Ad>"
 * Örnek:    npx tsx src/scripts/create-module.ts CHECKUP "Teşvik Check-Up"
 */
async function main() {
  const [rawCode, name] = process.argv.slice(2);

  if (!rawCode || !name?.trim()) {
    throw new Error(
      'Kullanım: npx tsx src/scripts/create-module.ts <KOD> "<Ad>"',
    );
  }

  const code = rawCode.trim().toUpperCase();

  if (!/^[A-Z][A-Z0-9_]{1,49}$/.test(code)) {
    throw new Error(
      "Modül kodu büyük harf, rakam ve _ içermeli (örn. CHECKUP, ARAC_YONETIM).",
    );
  }

  const target = new URL(process.env.DATABASE_URL!);
  console.log(`Hedef: ${target.host}${target.pathname}`);

  const created = await prisma.module.upsert({
    where: { code },
    create: { code, name: name.trim() },
    update: { name: name.trim() },
  });

  console.log(`Modül hazır: #${created.id} ${created.code} (${created.name})`);
}

main()
  .catch((error: unknown) => {
    console.error(
      "Modül oluşturulamadı:",
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
