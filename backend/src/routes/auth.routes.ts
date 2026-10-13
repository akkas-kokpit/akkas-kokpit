import { Router } from "express";

import { authenticate } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { authController } from "../modules/auth/auth.module.js";
import { changePasswordSchema, loginSchema } from "../schemas/auth.schema.js";

export const authRouter = Router();

authRouter.post("/login", validate(loginSchema), authController.login);

authRouter.post("/activity", authenticate, authController.recordActivity);

authRouter.post("/logout", authenticate, authController.logout);

authRouter.get("/me", authenticate, authController.getProfile);

authRouter.post(
  "/change-password",
  authenticate,
  validate(changePasswordSchema),
  authController.changePassword,
);
