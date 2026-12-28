import "dotenv/config";
import { app } from "./app.js";
import { prisma } from "./config/env.js";
import { loadPayrollParameters } from "./services/payroll/payroll-parameters.service.js";
import { startRequestJobs } from "./modules/request/request.module.js";
import { startProjectJobs } from "./modules/project/project.module.js";
import { startDailyReportJobs } from "./modules/daily-report/daily-report.module.js";
import { startViziteAutoFetch } from "./services/payroll/payroll-vizite.service.js";
import { startDailyEntryJobs } from "./modules/daily-entry/daily-entry.module.js";

import { startPdksJobs } from "./modules/pdks/pdks.module.js";
import { startSwitchboardDailyReport } from "./services/switchboard-daily-report.js";
import { resumeSendJobs } from "./services/receivable-send-job.service.js";

const port = Number(process.env.PORT ?? 4001);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT geçerli bir port numarası olmalıdır.");
}

async function startServer() {
  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;

  console.log("Veritabanı bağlantısı başarılı.");

  // Bordro: Personel Parametreleri belleğe (hesap motoru buradan okur)
  console.log(`Bordro parametre tanımı: ${await loadPayrollParameters()}`);

  const server = app.listen(port, () => {
    console.log(`Akkaş Kokpit backend: http://localhost:${port}`);
  });

  // Talepler: hedef süre hatırlatmaları
  startRequestJobs();

  // Proje yönetimi: görev son tarih hatırlatmaları
  startProjectJobs();

  // İzinler: gün sonu PDKS kontrolü ve "yıllık izninizden düşüldü" bildirimi
  startDailyReportJobs();
  startViziteAutoFetch();

  // Araçlar: sabah "bugünkü planınızı girin" bildirimi
  startDailyEntryJobs();

  // Gelen aramalar: akşam Excel raporu (e-posta + Koqpit)
  startSwitchboardDailyReport();
  const stopPdksJobs = startPdksJobs();

  // Cari Borçlar: yarıda kalan toplu WhatsApp gönderimi kaldığı yerden devam eder
  void resumeSendJobs(prisma).catch((error) => console.error("Toplu gönderim devam ettirilemedi:", error));
  server.once("close", stopPdksJobs);

  server.on("error", (error) => {
    console.error("Sunucu başlatılamadı:", error.message);
    process.exit(1);
  });

  let isShuttingDown = false;

  async function shutdown(signal: string) {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.log(`\n${signal} alındı, sunucu kapatılıyor.`);

    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  }

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

startServer().catch(async (error: unknown) => {
  console.error("Başlatma hatası:", error);
  await prisma.$disconnect();
  process.exit(1);
});