import { Router } from "express";

import {
    authenticate,
    requirePasswordChanged,
    requirePermission,
    requireRole,
} from "../middlewares/auth.js";
import { personnelDocumentUpload } from "../middlewares/personnel-document-upload.js";
import { validate } from "../middlewares/validate.js";
import { personnelController as c } from "../modules/personnel/personnel.module.js";
import {
    listPersonnelAssetsSchema,
    createPersonnelAssetSchema,
    updatePersonnelAssetSchema,
    contactIdSchema,
    createGmailAccountSchema,
    updateGmailAccountSchema,
    gmailAccountIdSchema,
    createCompanySchema,
    createDependentSchema,
    createEmergencyContactSchema,
    createJobTitleSchema,
    dependentIdSchema,
    documentIdSchema,
    profileUserIdSchema,
    setGmailPasswordSchema,
    setOutlookPasswordSchema,
    updateDependentSchema,
    updateEmergencyContactSchema,
    updateProfileSchema,
    personnelAssetReportSchema,
} from "../schemas/personnel.schema.js";

export const personnelRouter = Router();

personnelRouter.use(authenticate, requirePasswordChanged);

const admin = requireRole("ADMIN");
const viewers = requireRole("ADMIN", "VEHICLE_MANAGER");
const profileView = requirePermission("people:profile:view");
const profileEdit = requirePermission("people:profile:edit");
const sensitiveView = requirePermission("people:profile:sensitive");
const logsView = requirePermission("people:profile:logs");
// Erişim kaydı ayrı izin: hassas bilgileri görmeden de kaydı denetleyebilir


const assetsView = requirePermission("assets:view");
const assetsEdit = requirePermission("assets:edit");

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

/**
 * Kendi kartım (Mail imzam sayfası için). Herkes yalnızca kendi kartını
 * okur; hassas bilgiler bu yanıtta hiç yoktur. "/:id/profile"dan önce
 * tanımlanmalı.
 */
personnelRouter.get(
    "/me/profile",
    requirePermission("home:view"),
    c.getMyProfile,
);

personnelRouter.get(
    "/:id/profile",
    profileView,
    validate(profileUserIdSchema),
    c.getProfile,
);

personnelRouter.patch(
    "/:id/profile",
    profileView,
    profileEdit,
    validate(updateProfileSchema),
    c.updateProfile,
);

/* ------------------- Göster (açık değer) + erişim kaydı ------------------ */
/* Her çağrı yetki kontrolünden geçer ve SensitiveAccessLog'a yazılır.      */

personnelRouter.get(
    "/:id/reveal/tc-no",
    profileView,
    sensitiveView,
    validate(profileUserIdSchema),
    c.revealTcNo,
);

personnelRouter.get(
    "/:id/reveal/iban",
    profileView,
    sensitiveView,
    validate(profileUserIdSchema),
    c.revealIban,
);

personnelRouter.get(
    "/:id/reveal/gmail-password",
    profileView,
    sensitiveView,
    validate(profileUserIdSchema),
    c.revealGmailPassword,
);

personnelRouter.get(
    "/:id/reveal/outlook-password",
    profileView,
    sensitiveView,
    validate(profileUserIdSchema),
    c.revealOutlookPassword,
);

personnelRouter.get(
    "/:id/dependents/:dependentId/reveal/tc-no",
    profileView,
    sensitiveView,
    validate(dependentIdSchema),
    c.revealDependentTcNo,
);

personnelRouter.get(
    "/:id/sensitive-logs",
    profileView,
    logsView,
    validate(profileUserIdSchema),
    c.listSensitiveLogs,
);

/* ----------------------- Çoklu Gmail hesapları ----------------------- */

// Yeni Gmail hesabı ekle
personnelRouter.post(
    "/:id/gmail-accounts",
    profileView,
    profileEdit,
    validate(createGmailAccountSchema),
    c.addGmailAccount,
);

// Gmail hesabını güncelle
personnelRouter.patch(
    "/:id/gmail-accounts/:accountId",
    profileView,
    profileEdit,
    validate(updateGmailAccountSchema),
    c.updateGmailAccount,
);

// Gmail hesabını sil
personnelRouter.delete(
    "/:id/gmail-accounts/:accountId",
    profileView,
    profileEdit,
    validate(gmailAccountIdSchema),
    c.deleteGmailAccount,
);

// Gmail hesabının şifresini görüntüle
personnelRouter.get(
    "/:id/gmail-accounts/:accountId/reveal/password",
    profileView,
    sensitiveView,
    validate(gmailAccountIdSchema),
    c.revealGmailAccountPassword,
);
/* ---------------------------- Gmail şifresi ---------------------------- */

personnelRouter.put(
    "/:id/gmail-password",
    profileView,
    profileEdit,
    validate(setGmailPasswordSchema),
    c.setGmailPassword,
);

/* --------------------------- Outlook şifresi --------------------------- */

personnelRouter.put(
    "/:id/outlook-password",
    profileView,
    profileEdit,
    validate(setOutlookPasswordSchema),
    c.setOutlookPassword,
);

/* --------------------------------- Aile -------------------------------- */

personnelRouter.post(
    "/:id/dependents",
    profileView,
    profileEdit,
    validate(createDependentSchema),
    c.addDependent,
);

personnelRouter.patch(
    "/:id/dependents/:dependentId",
    profileView,
    profileEdit,
    validate(updateDependentSchema),
    c.updateDependent,
);

personnelRouter.delete(
    "/:id/dependents/:dependentId",
    profileView,
    profileEdit,
    validate(dependentIdSchema),
    c.deleteDependent,
);

/* ------------------------------ Acil durum ----------------------------- */

personnelRouter.post(
    "/:id/emergency-contacts",
    profileView,
    profileEdit,
    validate(createEmergencyContactSchema),
    c.addEmergencyContact,
);

personnelRouter.patch(
    "/:id/emergency-contacts/:contactId",
    profileView,
    profileEdit,
    validate(updateEmergencyContactSchema),
    c.updateEmergencyContact,
);

personnelRouter.delete(
    "/:id/emergency-contacts/:contactId",
    profileView,
    profileEdit,
    validate(contactIdSchema),
    c.deleteEmergencyContact,
);


/* --------------------------- Zimmet Bilgileri --------------------------- */

// Tüm personelin zimmetlerini listele
personnelRouter.get(
    "/assets",
    assetsView,
    c.listAllAssets,
);

// Personelin zimmet kayıtlarını listele
personnelRouter.get(
    "/:id/assets",
    assetsView,
    validate(listPersonnelAssetsSchema),
    c.listAssets,
);

// Yeni zimmet kaydı ekle
personnelRouter.post(
    "/:id/assets",
    assetsView,
    assetsEdit,
    validate(createPersonnelAssetSchema),
    c.addAsset,
);

// Zimmet kaydını güncelle
personnelRouter.patch(
    "/:id/assets/:assetId",
    assetsView,
    assetsEdit,
    validate(updatePersonnelAssetSchema),
    c.updateAsset,
);

// Zimmet tutanağı yükle veya güncelle
personnelRouter.post(
    "/:id/assets/:assetId/report",
    assetsView,
    assetsEdit,
    validate(personnelAssetReportSchema),
    personnelDocumentUpload,
    c.uploadAssetReport,
);

// Zimmet tutanağını görüntüle veya indir
personnelRouter.get(
    "/:id/assets/:assetId/report",
    assetsView,
    validate(personnelAssetReportSchema),
    c.downloadAssetReport,
);


/* ------------------------------- Evraklar ------------------------------ */
/* Yetki kontrolü dosya yükleme işleminden önce yapılır. */

personnelRouter.post(
    "/:id/documents",
    profileView,
    profileEdit,
    validate(profileUserIdSchema),
    personnelDocumentUpload,
    c.uploadDocument,
);

personnelRouter.get(
    "/:id/documents/:documentId/file",
    profileView,
    validate(documentIdSchema),
    c.downloadDocument,
);

personnelRouter.delete(
    "/:id/documents/:documentId",
    profileView,
    profileEdit,
    validate(documentIdSchema),
    c.deleteDocument,
);