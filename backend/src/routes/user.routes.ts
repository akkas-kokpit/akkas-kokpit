import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { userController } from "../modules/user/user.module.js";
import {
  createUserSchema,
  updateUserSchema,
  userIdSchema,
} from "../schemas/user.schema.js";

export const userRouter = Router();

userRouter.use(authenticate, requirePasswordChanged);

// Liste: Kişiler ekranı ve atama ekranı (kişi seçimi) kullanır
userRouter.get(
  "/",
  requirePermission("people:view", "assignments:manage"),
  userController.list,
);

// Avatar rehberi: giriş yapan herkes (sadece id, fotoğraf ve cinsiyet döner).
// Zimmet, raporlar, yetkilendirme gibi sayfalarda kişi avatarları için.
userRouter.get("/avatars", userController.listAvatars);

// Ekleme, düzenleme, şifre sıfırlama

userRouter.post(
  "/",
  requirePermission("people:manage"),
  validate(createUserSchema),
  userController.create,
);
userRouter.post(
  "/:id/reset-password",
  requirePermission("people:password:reset"),
  validate(userIdSchema),
  userController.resetPassword,
);

userRouter.patch(
  "/:id",
  requirePermission("people:manage"),
  validate(updateUserSchema),
  userController.update,
);

userRouter.post(
  "/:id/reset-password",
  requirePermission("people:manage"),
  validate(userIdSchema),
  userController.resetPassword,
);