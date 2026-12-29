
import cors from "cors";
import express from "express";

import { env } from "./config/env.js";
import { errorHandler } from "./middlewares/error-handler.js";

import { announcementRouter } from "./routes/announcement.routes.js";
import { birthdayRouter } from "./routes/birthday.routes.js";
import { chatRouter } from "./routes/chat.routes.js";
import { assignmentRouter } from "./routes/assignment.routes.js";
import { authRouter } from "./routes/auth.routes.js";
import { checkupRouter } from "./routes/checkup.routes.js";
import {
  checkupLinkRouter,
  publicCheckupFormRouter,
} from "./routes/checkup-link.routes.js";
import { cityRouter } from "./routes/city.routes.js";
import { customerImportRouter } from "./routes/customer-import.routes.js";
import { customerRouter } from "./routes/customer.routes.js";
import { receivableRouter } from "./routes/receivable.routes.js";
import { kapsoWebhookRouter } from "./routes/kapso-webhook.routes.js";
import { dailyEntryRouter } from "./routes/daily-entry.routes.js";
import { dailyOverviewRouter } from "./routes/daily-overview.routes.js";
import { dailyReportRouter } from "./routes/daily-report.routes.js";
import { disclosureRouter } from "./routes/disclosure.routes.js";
import { offerRouter } from "./routes/offer.routes.js";
import { pdksRouter } from "./routes/pdks.routes.js";
import { performanceRouter } from "./routes/performance.routes.js";
import { personnelRouter } from "./routes/personnel.routes.js";
import { reportRouter } from "./routes/report.routes.js";
import { projectRouter } from "./routes/project.routes.js";
import { workTaskRouter } from "./routes/work-task.routes.js";
import { requestRouter } from "./routes/request.routes.js";
import { roleRouter } from "./routes/role.routes.js";
import { salesVisitRouter } from "./routes/sales-visit.routes.js";
import { teamRouter } from "./routes/team.routes.js";
import { myTeamRouter } from "./routes/my-team.routes.js";
import { trainingRouter } from "./routes/training.routes.js";
import { userRouter } from "./routes/user.routes.js";
import { vehicleRecordRouter } from "./routes/vehicle-record.routes.js";
import { vehicleRouter } from "./routes/vehicle.routes.js";
import { vehicleRequestRouter } from "./routes/vehicle-request.routes.js";
import { externalReportActivityRouter } from "./routes/external-report-activity.routes.js";
import { shipmentRouter } from "./routes/shipment.routes.js";
import { switchboardCallRouter } from "./routes/switchboard-call.routes.js";
import { visitorRouter } from "./routes/visitor.routes.js";
import { pushRouter } from "./routes/push.routes.js";
import { payrollRouter } from "./routes/payroll.routes.js";
import { isgRouter } from "./routes/isg.routes.js";
import { kvkRouter } from "./routes/kvk.routes.js";
import { isgTrackingRouter } from "./routes/isg-tracking.routes.js";
import { legalRouter } from "./routes/legal.routes.js";

export const app = express();

// Middleware
app.use(cors({ origin: env.corsOrigin }));
// Kapso webhook'u imza için ham gövdeyi ister: express.json'dan önce
app.use("/api/kapso/webhook", kapsoWebhookRouter);
app.use(express.json({ limit: "1mb" }));

// Sağlık kontrolü
app.get("/api/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Akkaş Kokpit backend çalışıyor.",
  });
});

// Kullanıcı ve personel
app.use("/api/auth", authRouter);
app.use("/api/users", userRouter);
app.use("/api/personnel", personnelRouter);
app.use("/api/disclosure", disclosureRouter);

// Araç yönetimi
app.use("/api/vehicles", vehicleRouter);
app.use("/api/assignments", assignmentRouter);
app.use("/api/vehicle-requests", vehicleRequestRouter);
app.use("/api/vehicle-records", vehicleRecordRouter);

// Günlük işlemler ve raporlar
app.use("/api/daily-entries", dailyEntryRouter);
app.use("/api/daily-reports", dailyReportRouter);
app.use("/api/internal/report-activities", externalReportActivityRouter);
app.use("/api/daily-overview", dailyOverviewRouter);
app.use("/api/reports", reportRouter);

// PDKS - Personel Devam Kontrol Sistemi
app.use("/api/pdks", pdksRouter);

// Teşvik Check-Up
app.use("/api/checkups", checkupRouter);
app.use("/api/checkup-links", checkupLinkRouter);
// Girişsiz: müşterinin linkle açtığı form
app.use("/api/public/checkup-form", publicCheckupFormRouter);

// Satış ziyaretleri
app.use("/api/sales-visits", salesVisitRouter);

// İSG: uzman firmaları ve ziyaret takvimi
app.use("/api/isg", isgRouter);
app.use("/api/kvk", kvkRouter);

// İSG Takip (personel eğitimleri, makineler, bakım ve kalibrasyon)
app.use("/api/isg-tracking", isgTrackingRouter);

// Hukuk Takip (dava, icra, arabuluculuk ve ihtarnameler)
app.use("/api/legal", legalRouter);

// Teklifler
app.use("/api/offers", offerRouter);

// Talepler
app.use("/api/requests", requestRouter);

// Proje yönetimi
app.use("/api/projects", projectRouter);
app.use("/api/work-tasks", workTaskRouter);

// Yetkilendirme ve ekipler
app.use("/api/roles", roleRouter);
app.use("/api/teams", teamRouter);
// Ekibim: yöneticinin ekibi, çalışma modeli ve bugünkü mesai durumu
app.use("/api/my-team", myTeamRouter);

// Müşteriler ve şehirler
app.use("/api/customers/import", customerImportRouter);
app.use("/api/customers", customerRouter);
app.use("/api/receivables", receivableRouter);
app.use("/api/cities", cityRouter);

// Ziyaretçi takibi
app.use("/api/visitors", visitorRouter);

// Telefon bildirimi (Web Push) abonelikleri
app.use("/api/push", pushRouter);

// Kargo takibi
app.use("/api/shipments", shipmentRouter);

// KPI ve performans değerlendirmesi
app.use("/api/performance", performanceRouter);
// Santral aramaları
app.use("/api/calls", switchboardCallRouter);


// Eğitim Araçları
app.use("/api/trainings", trainingRouter);

// Duyurular
app.use("/api/announcements", announcementRouter);
app.use("/api/chat", chatRouter);
app.use("/api/birthdays", birthdayRouter);

// Bordro
app.use("/api/payroll", payrollRouter);

// Hata yönetimi her zaman en sonda
app.use(errorHandler);
