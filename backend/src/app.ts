import cors from "cors";
import express from "express";

import { env } from "./config/env.js";
import { errorHandler } from "./middlewares/error-handler.js";
import { authRouter } from "./routes/auth.routes.js";
import { dailyEntryRouter } from "./routes/daily-entry.routes.js";
import { vehicleRouter } from "./routes/vehicle.routes.js";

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
app.use("/api/vehicles", vehicleRouter);
app.use("/api/daily-entries", dailyEntryRouter);

app.use(errorHandler);
