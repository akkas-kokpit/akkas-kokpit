import { prisma } from "../config/env.js";
import { kpiRepository } from "../repositories/kpi.repository.js";

async function main() {
  const databaseUrl = new URL(process.env.DATABASE_URL ?? "");

  if (
    databaseUrl.hostname !== "localhost" ||
    databaseUrl.port !== "5435" ||
    databaseUrl.pathname !== "/akkas_kokpit_kpi"
  ) {
    throw new Error("KPI local database connection required.");
  }

  const definitions = await kpiRepository.syncDefinitions();

  console.log(`${definitions.length} KPI definitions synchronized.`);

  console.table(
    definitions.map((definition) => ({
      id: definition.id,
      code: definition.code,
      name: definition.name,
      category: definition.category,
      isActive: definition.isActive,
    })),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });