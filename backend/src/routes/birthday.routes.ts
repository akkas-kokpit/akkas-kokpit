import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";

import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { chatService } from "../modules/chat/chat.module.js";
import {
  BIRTHDAY_MESSAGE_MAX_LENGTH,
  BirthdayWishService,
} from "../services/birthday-wish.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

/**
 * Bugün doğum günü olan çalışanlar ve kutlama (BIRTHDAY_WISHES=on ise).
 * Kutlama KİS mesajı olduğu için "KİS'i görüntüle" yetkisi gerekir.
 */
export const birthdayRouter = Router();

const birthdayWishService = new BirthdayWishService(chatService);

const wishSchema = z.object({
  params: z.object({ userId: z.coerce.number().int().positive("Geçersiz kişi.") }),
  body: z.object({
    message: z
      .string({ error: "Mesaj boş olamaz." })
      .trim()
      .min(1, "Mesaj boş olamaz.")
      .max(
        BIRTHDAY_MESSAGE_MAX_LENGTH,
        `Mesaj en fazla ${BIRTHDAY_MESSAGE_MAX_LENGTH} karakter olabilir.`,
      ),
  }),
});

birthdayRouter.use(authenticate, requirePasswordChanged);

birthdayRouter.get("/today", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const canChat = req.user!.permissions.includes("chat:use");
    const people = canChat ? await birthdayWishService.today(req.user!.id) : [];
    res.setHeader("Cache-Control", "no-store");
    res.status(HTTP_STATUS.OK).json({ people });
  } catch (error) {
    next(error);
  }
});

birthdayRouter.post(
  "/:userId/wish",
  requirePermission("chat:use"),
  validate(wishSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await birthdayWishService.wish(
        req.user!.id,
        Number(req.params.userId),
        String(req.body.message).trim(),
      );
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  },
);
