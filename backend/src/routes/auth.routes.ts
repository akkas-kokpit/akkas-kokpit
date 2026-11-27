import { Router } from "express";

import { authenticate } from "../middlewares/auth.js";
import { profilePhotoUpload } from "../middlewares/profile-photo-upload.js";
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

// Profil fotoğrafı: önce giriş kontrolü, sonra dosya alınır
// (giriş yapmamış birinin isteği diske dosya yazmasın)
authRouter.put(
  "/me/photo",
  authenticate,
  profilePhotoUpload,
  authController.uploadPhoto,
);

authRouter.delete("/me/photo", authenticate, authController.removePhoto);

// Profilim: kişinin kendi bilgileri ve acil durum kişileri
authRouter.get("/me/profile", authenticate, authController.getMyProfile);
authRouter.patch("/me/profile", authenticate, authController.updateMyProfile);
authRouter.post("/me/emergency-contacts", authenticate, authController.addEmergencyContact);
authRouter.patch(
  "/me/emergency-contacts/:id",
  authenticate,
  authController.updateEmergencyContact,
);
authRouter.delete(
  "/me/emergency-contacts/:id",
  authenticate,
  authController.removeEmergencyContact,
);

// Profilim: kişi kendi Outlook / Gmail şifresini görebilir (her görüntüleme kayda geçer)
authRouter.get("/me/reveal/outlook-password", authenticate, authController.revealMyPassword);
authRouter.get(
  "/me/accounts/:accountId/reveal/password",
  authenticate,
  authController.revealMyPassword,
);

// Fotoğraf <img> ile açıldığı için giriş kontrolü yok (adlar tahmin edilemez UUID)
authRouter.get("/photos/:storedName", authController.servePhoto);