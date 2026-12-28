import { Router, type RequestHandler } from "express";

import type { LegalController } from "../controllers/legal.controller.js";
import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { customerImportUpload } from "../middlewares/customer-import-upload.js";
import { legalUpload } from "../middlewares/legal-upload.js";
import { validate } from "../middlewares/validate.js";
import { legalController as c, legalPrivateController as privateController } from "../modules/legal/legal.module.js";
import {
    createLegalCaseSchema,
    createLegalCompanySchema,
    createLegalLawyerSchema,
    exportLegalCasesSchema,
    importLegalCasesSchema,
    legalDeadlineSchema,
    legalExpenseSchema,
    legalHearingSchema,
    legalIdSchema,
    legalNoteSchema,
    updateLegalCaseSchema,
    updateLegalCompanySchema,
    updateLegalLawyerSchema,
    uploadLegalDocumentSchema,
} from "../schemas/legal.schema.js";
import { legalDebtRouter } from "./legal-debt.routes.js";

/**
 * Hukuk Takip: grup firmalarının dava, icra, arabuluculuk ve ihtarnameleri.
 * - legal:view      sayfayı açar; kişi yalnızca avukatı olduğu dosyaları görür
 * - legal:view-all  bütün dosyaları görür
 * - legal:manage    bütün dosyaları görür, kayıt ekler ve düzenler
 * Son ikisi alttakileri kendiliğinden açar (utils/effective-permissions.ts).
 * Özel dosyalar (/api/legal/private) ayrıdır, yukarıdaki izinler açmaz:
 * - legal-private:view        muhatabı ya da avukatı olduğu özel dosyaları görür
 * - legal-private:manage      aynı dosyaları düzenler; avukatsa yeni özel dosya ekler
 * - legal-private:manage-all  bütün özel dosyaları görür ve düzenler
 * Hangi dosyanın görüneceği legal.repository.ts'teki caseScope ile belirlenir.
 */
export const legalRouter = Router();

legalRouter.use(authenticate, requirePasswordChanged);

legalRouter.use("/debts", legalDebtRouter);

const view = requirePermission("legal:view");
const manage = requirePermission("legal:manage");

/* --------------------------------- Firmalar --------------------------------- */

legalRouter.get("/companies", view, c.listCompanies);
legalRouter.post("/companies", manage, validate(createLegalCompanySchema), c.createCompany);
legalRouter.patch("/companies/:id", manage, validate(updateLegalCompanySchema), c.updateCompany);

/* --------------------------------- Avukatlar -------------------------------- */

legalRouter.get("/lawyers", view, c.listLawyers);
legalRouter.get("/lawyers/candidates", manage, c.listCandidates);
legalRouter.post("/lawyers", manage, validate(createLegalLawyerSchema), c.createLawyer);
legalRouter.patch("/lawyers/:id", manage, validate(updateLegalLawyerSchema), c.updateLawyer);

/* ---------------------------------- Davalar --------------------------------- */

legalRouter.post("/cases/export", view, validate(exportLegalCasesSchema), c.exportExcel);
legalRouter.post("/cases/import/preview", manage, customerImportUpload, c.previewImport);
legalRouter.post("/cases/import", manage, validate(importLegalCasesSchema), c.importExcel);
legalRouter.use(caseRoutes(c, view, manage));

/* ------------------------------ Özel Dosyalar ------------------------------- */

const managePrivate = requirePermission("legal-private:manage");
legalRouter.get("/private/options", managePrivate, privateController.privateOptions);
legalRouter.use("/private", caseRoutes(privateController, requirePermission("legal-private:view"), managePrivate));

/** Dosya ve alt kayıtları; Hukuki Dosyalar ve Özel Dosyalar aynı uçları kendi izinleriyle kullanır */
function caseRoutes(c: LegalController, view: RequestHandler, manage: RequestHandler): Router {
    const router = Router();

    router.get("/cases", view, c.listCases);
    router.get("/cases/:id", view, validate(legalIdSchema), c.getCase);
    router.post("/cases", manage, validate(createLegalCaseSchema), c.createCase);
    router.patch("/cases/:id", manage, validate(updateLegalCaseSchema), c.updateCase);
    router.delete("/cases/:id", manage, validate(legalIdSchema), c.deleteCase);

    /* ----------------------------- Dava alt kayıtları ---------------------------- */

    router.post("/cases/:id/notes", manage, validate(legalNoteSchema), c.addNote);
    router.put("/notes/:id", manage, validate(legalNoteSchema), c.updateNote);
    router.delete("/notes/:id", manage, validate(legalIdSchema), c.deleteNote);

    router.post("/cases/:id/hearings", manage, validate(legalHearingSchema), c.addHearing);
    router.put("/hearings/:id", manage, validate(legalHearingSchema), c.updateHearing);
    router.delete("/hearings/:id", manage, validate(legalIdSchema), c.deleteHearing);

    router.post("/cases/:id/deadlines", manage, validate(legalDeadlineSchema), c.addDeadline);
    router.put("/deadlines/:id", manage, validate(legalDeadlineSchema), c.updateDeadline);
    router.delete("/deadlines/:id", manage, validate(legalIdSchema), c.deleteDeadline);

    router.post("/cases/:id/expenses", manage, validate(legalExpenseSchema), c.addExpense);
    router.put("/expenses/:id", manage, validate(legalExpenseSchema), c.updateExpense);
    router.delete("/expenses/:id", manage, validate(legalIdSchema), c.deleteExpense);

    /* ---------------------------------- Belgeler --------------------------------- */
    /* Yetki ve parametre kontrolü dosya yüklemeden önce yapılır. */

    router.post(
        "/cases/:id/documents/:type",
        manage,
        validate(uploadLegalDocumentSchema),
        legalUpload,
        c.addDocument,
    );
    router.get("/documents/:id/file", view, validate(legalIdSchema), c.downloadFile);
    router.delete("/documents/:id", manage, validate(legalIdSchema), c.deleteDocument);

    return router;
}
