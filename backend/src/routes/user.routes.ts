import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requireRole,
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

// Liste: Admin ve Araç yöneticisi görebilir
userRouter.get(
  "/",
  requireRole("ADMIN", "VEHICLE_MANAGER"),
  userController.list,
);

// Ekleme ve düzenleme: sadece Admin
userRouter.post(
  "/",
  requireRole("ADMIN"),
  validate(createUserSchema),
  userController.create,
);

userRouter.patch(
  "/:id",
  requireRole("ADMIN"),
  validate(updateUserSchema),
  userController.update,
);

userRouter.post(
  "/:id/reset-password",
  requireRole("ADMIN"),
  validate(userIdSchema),
  userController.resetPassword,
);
