import cors from "cors";
import express from "express";

import { env } from "./config/env.js";
import { errorHandler } from "./middlewares/error-handler.js";
import { assignmentRouter } from "./routes/assignment.routes.js";
import { authRouter } from "./routes/auth.routes.js";
import { checkupRouter } from "./routes/checkup.routes.js";
import { dailyEntryRouter } from "./routes/daily-entry.routes.js";
import { dailyOverviewRouter } from "./routes/daily-overview.routes.js"; // yeni
import { reportRouter } from "./routes/report.routes.js";
import { roleRouter } from "./routes/role.routes.js";
import { teamRouter } from "./routes/team.routes.js";
import { userRouter } from "./routes/user.routes.js";
import { vehicleRouter } from "./routes/vehicle.routes.js";
import { dailyReportRouter } from "./routes/daily-report.routes.js";
import { salesVisitRouter } from "./routes/sales-visit.routes.js";
import { personnelRouter } from "./routes/personnel.routes.js"; // personel kartı
import { vehicleRecordRouter } from "./routes/vehicle-record.routes.js";
import { cityRouter } from "./routes/city.routes.js";
import { customerRouter } from "./routes/customer.routes.js";
export const app = express();

app.use(cors({ origin: env.corsOrigin }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Akkaş Kokpit backend çalışıyor.",
  });
});

app.use("/api/auth", authRouter);
app.use("/api/users", userRouter);
app.use("/api/personnel", personnelRouter); // personel kartı
app.use("/api/vehicles", vehicleRouter);
app.use("/api/assignments", assignmentRouter);
app.use("/api/daily-entries", dailyEntryRouter);
app.use("/api/daily-reports", dailyReportRouter); // yeni
app.use("/api/daily-overview", dailyOverviewRouter); // yeni
app.use("/api/reports", reportRouter);
app.use("/api/checkups", checkupRouter);
app.use("/api/sales-visits", salesVisitRouter);
app.use("/api/roles", roleRouter);
app.use("/api/teams", teamRouter);
app.use("/api/vehicle-records", vehicleRecordRouter);
app.use("/api/customers", customerRouter);   // app.use(errorHandler) satırının üstüne
app.use(errorHandler);
app.use("/api/cities", cityRouter);
