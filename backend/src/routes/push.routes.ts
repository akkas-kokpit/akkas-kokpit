import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";

import { HTTP_STATUS } from "../utils/http-status.js";
import { authenticate } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import {
  pushPublicKey,
  removeSubscription,
  saveSubscription,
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
