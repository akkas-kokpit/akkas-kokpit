import express, { Router } from "express";

import { prisma } from "../config/env.js";
import { processKapsoWebhook, verifyKapsoSignature } from "../services/receivable-message.service.js";

/**
 * Kapso webhook'u: POST /api/kapso/webhook
 *
 * Kapso'da telefon numarasının webhook'u olarak eklenir (tür: kapso; olaylar:
 * whatsapp.message.received / sent / delivered / read / failed), gizli anahtar
 * .env'deki KAPSO_WEBHOOK_SECRET ile aynı olmalı.
 *
 * İmza ham gövde üzerinden doğrulandığı için bu yol express.json'dan ÖNCE,
 * express.raw ile bağlanır (app.ts). Kapso 10 sn içinde 200 bekler; hata olsa da
 * 200 döner (aynı olay tekrar gelse de wamid tekil olduğu için çift yazılmaz).
 */
export const kapsoWebhookRouter = Router();

kapsoWebhookRouter.post("/", express.raw({ type: "*/*", limit: "2mb" }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
  const event = req.header("X-Webhook-Event") ?? "";
  if (!verifyKapsoSignature(raw, req.header("X-Webhook-Signature"))) {
    console.warn(
      `[kapso-webhook] ${event || "olay"} reddedildi: imza geçersiz ` +
        `(${req.header("X-Webhook-Signature") ? "Kapso'daki gizli anahtar KAPSO_WEBHOOK_SECRET ile aynı değil" : "imza başlığı yok"})`,
    );
    res.status(401).json({ message: "İmza geçersiz." });
    return;
  }
  console.info(`[kapso-webhook] ${event || "(olay adı yok)"} alındı`);
  try {
    await processKapsoWebhook(prisma, event, JSON.parse(raw.toString("utf8")));
  } catch (error) {
    console.error(`[kapso-webhook] ${event} işlenemedi:`, error);
  }
  res.status(200).json({ ok: true });
});
