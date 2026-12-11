import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";

import { prisma } from "../config/env.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { authenticate } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import {
  pushPublicKey,
  removeSubscription,
  saveSubscription,
  sendPushToUser,
} from "../services/push.service.js";

/**
 * Telefon bildirimi (Web Push) abonelikleri. Ayrı izin gerekmez: telefonun
 * bildirim izni verildiğinde Koqpit cihazı kendiliğinden kaydeder.
 */
export const pushRouter = Router();

const subscriptionBody = z.object({
  body: z.object({
    endpoint: z.string().url().max(2000),
    keys: z.object({
      p256dh: z.string().min(1).max(500),
      auth: z.string().min(1).max(500),
    }),
  }),
});

const unsubscribeBody = z.object({
  body: z.object({ endpoint: z.string().url().max(2000) }),
});

const statusBody = z.object({
  body: z.object({
    deviceId: z.string().min(8).max(64),
    device: z.string().max(40),
    iosVersion: z.string().max(20).nullable(),
    standalone: z.boolean(),
    permission: z.string().max(20),
    serviceWorker: z.string().max(40),
    subscribed: z.boolean(),
    error: z.string().max(500).nullable(),
  }),
});

const userIdOf = (req: Request) => Number(req.user?.id);

/** Sunucunun ortak anahtarı: null ise bildirim kurulmamış */
pushRouter.get("/public-key", authenticate, (_req: Request, res: Response) => {
  res.status(HTTP_STATUS.OK).json({ publicKey: pushPublicKey() });
});

pushRouter.post(
  "/subscriptions",
  authenticate,
  validate(subscriptionBody),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await saveSubscription(
        userIdOf(req),
        req.body,
        req.get("user-agent") ?? null,
      );
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  },
);

pushRouter.delete(
  "/subscriptions",
  authenticate,
  validate(unsubscribeBody),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await removeSubscription(userIdOf(req), req.body.endpoint);
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Cihaz kendi bildirim durumunu yazar (Koqpit açıldığında, izin sorusundan
 * sonra). Kimde bildirim çalışmıyor ve neden, sunucudan listelenebilsin diye.
 */
pushRouter.post(
  "/status",
  authenticate,
  validate(statusBody),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = userIdOf(req);
      const { deviceId, error, ...state } = req.body as z.infer<typeof statusBody>["body"];
      const userAgent = req.get("user-agent")?.slice(0, 500) ?? null;
      // Yeni hata gelirse yazılır; cihaz kaydolunca eski hata silinir
      const errorFields = error
        ? { lastError: error, lastErrorAt: new Date() }
        : state.subscribed
          ? { lastError: null, lastErrorAt: null }
          : {};
      await prisma.pushDeviceStatus.upsert({
        where: { userId_deviceId: { userId, deviceId } },
        create: { userId, deviceId, ...state, ...errorFields, userAgent },
        update: { ...state, ...errorFields, userAgent },
      });
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Deneme: isteği yapan kişinin bildirim açık bütün cihazlarına, akşam
 * hatırlatmasıyla aynı bildirim gider (başkasına gitmez, kayıt tutulmaz).
 * Ekranda düğmesi yok; Postman vb. ile oturum anahtarıyla çağrılır.
 */
pushRouter.post(
  "/test",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const today = new Intl.DateTimeFormat("tr-TR", {
        timeZone: "Europe/Istanbul",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(new Date());
      const result = await sendPushToUser(userIdOf(req), {
        title: "Günlük raporunuz ulaşmadı",
        body: `${today} tarihli günlük raporunuz henüz gönderilmedi. Göndermek için dokunun.`,
        url: "/my-report",
        tag: "push-test",
      });
      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  },
);
