import { Router } from "express";

import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { legalUpload } from "../middlewares/legal-upload.js";
import { validate } from "../middlewares/validate.js";
import { legalController as c } from "../modules/legal/legal.module.js";
import {
    createLegalCaseSchema,
    createLegalCompanySchema,
    createLegalLawyerSchema,
    exportLegalCasesSchema,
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

legalRouter.get("/cases", view, c.listCases);
legalRouter.post("/cases/export", view, validate(exportLegalCasesSchema), c.exportExcel);
legalRouter.get("/cases/:id", view, validate(legalIdSchema), c.getCase);
legalRouter.post("/cases", manage, validate(createLegalCaseSchema), c.createCase);
legalRouter.patch("/cases/:id", manage, validate(updateLegalCaseSchema), c.updateCase);
legalRouter.delete("/cases/:id", manage, validate(legalIdSchema), c.deleteCase);

/* ----------------------------- Dava alt kayıtları ---------------------------- */

legalRouter.post("/cases/:id/notes", manage, validate(legalNoteSchema), c.addNote);
legalRouter.put("/notes/:id", manage, validate(legalNoteSchema), c.updateNote);
legalRouter.delete("/notes/:id", manage, validate(legalIdSchema), c.deleteNote);

legalRouter.post("/cases/:id/hearings", manage, validate(legalHearingSchema), c.addHearing);
legalRouter.put("/hearings/:id", manage, validate(legalHearingSchema), c.updateHearing);
legalRouter.delete("/hearings/:id", manage, validate(legalIdSchema), c.deleteHearing);

legalRouter.post("/cases/:id/deadlines", manage, validate(legalDeadlineSchema), c.addDeadline);
legalRouter.put("/deadlines/:id", manage, validate(legalDeadlineSchema), c.updateDeadline);
legalRouter.delete("/deadlines/:id", manage, validate(legalIdSchema), c.deleteDeadline);

legalRouter.post("/cases/:id/expenses", manage, validate(legalExpenseSchema), c.addExpense);
legalRouter.put("/expenses/:id", manage, validate(legalExpenseSchema), c.updateExpense);
legalRouter.delete("/expenses/:id", manage, validate(legalIdSchema), c.deleteExpense);

/* ---------------------------------- Belgeler --------------------------------- */
/* Yetki ve parametre kontrolü dosya yüklemeden önce yapılır. */

legalRouter.post(
    "/cases/:id/documents/:type",
    manage,
    validate(uploadLegalDocumentSchema),
    legalUpload,
    c.addDocument,
);
legalRouter.get("/documents/:id/file", view, validate(legalIdSchema), c.downloadFile);
legalRouter.delete("/documents/:id", manage, validate(legalIdSchema), c.deleteDocument);
