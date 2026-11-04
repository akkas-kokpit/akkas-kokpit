import { Router } from "express";

import {
    authenticate,
    requirePasswordChanged,
    requireRole,
} from "../middlewares/auth.js";
import { personnelDocumentUpload } from "../middlewares/personnel-document-upload.js";
import { validate } from "../middlewares/validate.js";
import { personnelController as c } from "../modules/personnel/personnel.module.js";
import {
    contactIdSchema,
    createCompanySchema,
    createDependentSchema,
    createEmergencyContactSchema,
    createJobTitleSchema,
    dependentIdSchema,
    documentIdSchema,
    profileUserIdSchema,
    setGmailPasswordSchema,
    updateDependentSchema,
    updateEmergencyContactSchema,
    updateProfileSchema,
} from "../schemas/personnel.schema.js";

/**
 * Kişi kartı uç noktaları.
 * app.ts'de userRouter'ın yanına bağlanır:
 *   app.use("/users", userRouter);
 *   app.use("/personnel", personnelRouter);   // yeni satır
 *
 * Yetki (şimdilik):
 *   - Kartı görmek: Admin + Araç yöneticisi (kişi listesini görenler).
 *     Hassas bölüm sadece Admin'e gelir (servis içinde ayrılır).
 *   - Düzenlemek, Gmail şifresi, aile, acil durum, evraklar: sadece Admin.
 *   - TC, IBAN, eş/çocuk TC ve Gmail şifresi standart yanıtta maskeli gelir;
 *     açık hali sadece /reveal uç noktalarından (Admin + kayıt).
 */
export const personnelRouter = Router();

personnelRouter.use(authenticate, requirePasswordChanged);

const admin = requireRole("ADMIN");
const viewers = requireRole("ADMIN", "VEHICLE_MANAGER");

/* ---------------------------- Firma / unvan ---------------------------- */

personnelRouter.get("/group-companies", viewers, c.listCompanies);
personnelRouter.post(
    "/group-companies",
    admin,
    validate(createCompanySchema),
    c.createCompany,
);

personnelRouter.get("/job-titles", viewers, c.listJobTitles);
personnelRouter.post(
    "/job-titles",
    admin,
    validate(createJobTitleSchema),
    c.createJobTitle,
);

/* -------------------------------- Profil ------------------------------- */

personnelRouter.get(
    "/:id/profile",
    viewers,
    validate(profileUserIdSchema),
    c.getProfile,
);
personnelRouter.patch(
    "/:id/profile",
    admin,
    validate(updateProfileSchema),
    c.updateProfile,
);

/* ------------------- Göster (açık değer) + erişim kaydı ------------------ */
/* Her çağrı yetki kontrolünden geçer ve SensitiveAccessLog'a yazılır.      */

personnelRouter.get(
    "/:id/reveal/tc-no",
    admin,
    validate(profileUserIdSchema),
    c.revealTcNo,
);
personnelRouter.get(
    "/:id/reveal/iban",
    admin,
    validate(profileUserIdSchema),
    c.revealIban,
);
personnelRouter.get(
    "/:id/reveal/gmail-password",
    admin,
    validate(profileUserIdSchema),
    c.revealGmailPassword,
);
personnelRouter.get(
    "/:id/dependents/:dependentId/reveal/tc-no",
    admin,
    validate(dependentIdSchema),
    c.revealDependentTcNo,
);
personnelRouter.get(
    "/:id/sensitive-logs",
    admin,
    validate(profileUserIdSchema),
    c.listSensitiveLogs,
);

/* ---------------------------- Gmail şifresi ---------------------------- */

personnelRouter.put(
    "/:id/gmail-password",
    admin,
    validate(setGmailPasswordSchema),
    c.setGmailPassword,
);

/* --------------------------------- Aile -------------------------------- */

personnelRouter.post(
    "/:id/dependents",
    admin,
    validate(createDependentSchema),
    c.addDependent,
);
personnelRouter.patch(
    "/:id/dependents/:dependentId",
    admin,
    validate(updateDependentSchema),
    c.updateDependent,
);
personnelRouter.delete(
    "/:id/dependents/:dependentId",
    admin,
    validate(dependentIdSchema),
    c.deleteDependent,
);

/* ------------------------------ Acil durum ----------------------------- */

personnelRouter.post(
    "/:id/emergency-contacts",
    admin,
    validate(createEmergencyContactSchema),
    c.addEmergencyContact,
);
personnelRouter.patch(
    "/:id/emergency-contacts/:contactId",
    admin,
    validate(updateEmergencyContactSchema),
    c.updateEmergencyContact,
);
personnelRouter.delete(
    "/:id/emergency-contacts/:contactId",
    admin,
    validate(contactIdSchema),
    c.deleteEmergencyContact,
);
/* ------------------------------- Evraklar ------------------------------ */
/* Sıra önemli: yetki ve kişi no kontrolü dosya diske yazılmadan önce yapılır. */

personnelRouter.post(
    "/:id/documents",
    admin,
    validate(profileUserIdSchema),
    personnelDocumentUpload,
    c.uploadDocument,
);
personnelRouter.get(
    "/:id/documents/:documentId/file",
    admin,
    validate(documentIdSchema),
    c.downloadDocument,
);
personnelRouter.delete(
    "/:id/documents/:documentId",
    admin,
    validate(documentIdSchema),
    c.deleteDocument,
);