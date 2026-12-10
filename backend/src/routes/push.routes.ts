import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";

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
 * Telefon bildirimi (Web Push) abonelikleri. Ayrı izin gerekmez: Koqpit'e
 * giren herkes kendi cihazında bildirimi açıp kapatabilir.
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

/** "Deneme bildirimi gönder": kişi kendi cihazlarında dener */
pushRouter.post(
  "/test",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await sendPushToUser(userIdOf(req), {
        title: "Koqpit",
        body: "Bildirimler bu cihazda açık. Rapor hatırlatmaları buraya gelecek.",
        url: "/my-report",
        tag: "push-test",
      });
      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  },
);
