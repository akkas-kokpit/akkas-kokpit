import { Router } from "express";

import {
    authenticate,
    requirePasswordChanged,
    requirePermission,
} from "../middlewares/auth.js";
import { personnelDocumentUpload } from "../middlewares/personnel-document-upload.js";
import { validate } from "../middlewares/validate.js";
import { personnelController as c } from "../modules/personnel/personnel.module.js";
import { assetRouter } from "./asset.routes.js";
import {
    createGmailAccountSchema,
    updateGmailAccountSchema,
    gmailAccountIdSchema,
    createCompanySchema,
    createDependentSchema,
    createEmergencyContactSchema,
    contactIdSchema,
    updateDependentSchema,
    updateEmergencyContactSchema,
    createJobTitleSchema,
    updateJobTitleSchema,
    dependentIdSchema,
    documentIdSchema,
    profileUserIdSchema,
    setGmailPasswordSchema,
    updateSignatureSchema,
    setOutlookPasswordSchema,
    updateProfileSchema,
    updateWorkLocationSchema,
} from "../schemas/personnel.schema.js";

export const personnelRouter = Router();

personnelRouter.use(authenticate, requirePasswordChanged);

/* Demirbaş (zimmet): /api/personnel/assets/... (asset.routes.ts)
   "/:id/..." uçlarından önce bağlanmalı. */
personnelRouter.use("/assets", assetRouter);

const profileView = requirePermission("people:profile:view");
const profileEdit = requirePermission("people:profile:edit");
const sensitiveView = requirePermission("people:profile:sensitive");
const logsView = requirePermission("people:profile:logs");
// Erişim kaydı ayrı izin: hassas bilgileri görmeden de kaydı denetleyebilir

/* ---------------------------- Firma / unvan ---------------------------- */
// Kişi kartındaki açılır listeler: kartı görebilen okur, düzenleyebilen ekler.

personnelRouter.get("/group-companies", profileView, c.listCompanies);
personnelRouter.post(
    "/group-companies",
    profileEdit,
    validate(createCompanySchema),
    c.createCompany,
);

personnelRouter.get("/job-titles", profileView, c.listJobTitles);
personnelRouter.post(
    "/job-titles",
    profileEdit,
    validate(createJobTitleSchema),
    c.createJobTitle,
);

// Kişi kartında yanlış yazılmış unvanı düzeltmek (unvanı kullanan herkese yansır)
personnelRouter.patch(
    "/job-titles/:titleId",
    profileEdit,
    validate(updateJobTitleSchema),
    c.renameJobTitle,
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

/**
 * Mail İmzaları sayfası: çalışan herkesin imza bilgileri (ad, unvan,
 * şirket cebi, Outlook e-postası). Hassas bilgi içermez.
 * "/:id/..." uçlarından önce tanımlanmalı.
 */
const signaturesView = requirePermission("signatures:view-all");
const signaturesEdit = requirePermission("signatures:edit");

personnelRouter.get("/signatures", signaturesView, c.listSignatures);

/* Unvan / şirket cebini doldurmak ayrı izin: "Mail imzası bilgilerini
   düzenle". Mail İmzaları, Mail İmzam ve kişi kartındaki imza bölümü
   kullanır; bu yüzden tüm imzaları görme izni ayrıca istenmez.
   Değerler kişi kartına yazılır. */
personnelRouter.get(
    "/signatures/job-titles",
    signaturesEdit,
    c.listSignatureJobTitles,
);

// Yanlış yazılmış unvanı düzeltmek (unvanı kullanan herkese yansır)
personnelRouter.patch(
    "/signatures/job-titles/:titleId",
    signaturesEdit,
    validate(updateJobTitleSchema),
    c.renameJobTitle,
);

// Listede olmayan unvanı eklemek: kişi kartındaki "Yeni" ile aynı işlem
personnelRouter.post(
    "/signatures/job-titles",
    signaturesEdit,
    validate(createJobTitleSchema),
    c.createJobTitle,
);

personnelRouter.patch(
    "/signatures/:id",
    signaturesEdit,
    validate(updateSignatureSchema),
    c.updateSignature,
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

/**
 * Çalışma modeli: kişinin ekip yöneticisi Ekibim ekranından belirler.
 * Kişi kartı izni istenmez; yetki serviste (yönetici ya da Admin).
 */
personnelRouter.patch(
    "/:id/work-location",
    validate(updateWorkLocationSchema),
    c.setWorkLocation,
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

/* Aile kaydı eklendikten sonra 7 gün düzenlenip silinebilir, sonra kilitlenir
   (Admin için süre sınırı yok). Süre kontrolü serviste. */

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

/* Kişi kartından eklenen acil durum kişisi 7 gün kişi kartından düzenlenip
   silinebilir; kişinin Profilim'den eklediğine buradan dokunulamaz.
   Admin için ikisi de geçerli değil. Kontroller serviste. */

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