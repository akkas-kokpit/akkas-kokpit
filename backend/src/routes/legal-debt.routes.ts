import { Router } from "express";

import { requirePermission } from "../middlewares/auth.js";
import { customerImportUpload } from "../middlewares/customer-import-upload.js";
import { legalUpload } from "../middlewares/legal-upload.js";
import { validate } from "../middlewares/validate.js";
import { legalDebtController as c } from "../modules/legal/legal.module.js";
import {
    createLegalDebtSchema,
    exportLegalDebtsSchema,
    importLegalDebtsSchema,
    legalDebtIdSchema,
    legalDebtNoteSchema,
    legalDebtPaymentSchema,
    moveLegalDebtSchema,
    searchLegalDebtCustomersSchema,
    transferLegalDebtSchema,
    updateLegalDebtSchema,
    updateLegalDebtStepSchema,
    uploadLegalDebtDocumentSchema,
} from "../schemas/legal-debt.schema.js";

/**
 * Hukuk Takip → Alacak Takibi (/api/legal/debts). Oturum kontrolü legal.routes.ts'te.
 * - legal-debts:view    bütün alacak dosyaları (davalar görünmez)
 * - legal-debts:manage  ekler, düzenler, Excel'den yükler
 */
export const legalDebtRouter = Router();

const view = requirePermission("legal-debts:view");
const manage = requirePermission("legal-debts:manage");

legalDebtRouter.get("/", view, c.list);
legalDebtRouter.post("/", manage, validate(createLegalDebtSchema), c.create);
legalDebtRouter.get("/options", manage, c.options);
// Müşteri listesinde arama Hukuki Dosyalar ve Özel Dosyalar formlarında da kullanılır
legalDebtRouter.get(
    "/customers",
    requirePermission("legal-debts:manage", "legal-cases:manage", "legal-private:manage"),
    validate(searchLegalDebtCustomersSchema),
    c.searchCustomers,
);
legalDebtRouter.post("/export", view, validate(exportLegalDebtsSchema), c.exportExcel);
legalDebtRouter.post("/import/preview", manage, customerImportUpload, c.previewImport);
legalDebtRouter.post("/import", manage, validate(importLegalDebtsSchema), c.importExcel);

legalDebtRouter.put("/steps/:id", manage, validate(updateLegalDebtStepSchema), c.updateStep);
legalDebtRouter.delete("/steps/:id", manage, validate(legalDebtIdSchema), c.deleteStep);
legalDebtRouter.put("/payments/:id", manage, validate(legalDebtPaymentSchema), c.updatePayment);
legalDebtRouter.delete("/payments/:id", manage, validate(legalDebtIdSchema), c.deletePayment);
legalDebtRouter.put("/notes/:id", manage, validate(legalDebtNoteSchema), c.updateNote);
legalDebtRouter.delete("/notes/:id", manage, validate(legalDebtIdSchema), c.deleteNote);
legalDebtRouter.get("/documents/:id/file", view, validate(legalDebtIdSchema), c.downloadFile);
legalDebtRouter.delete("/documents/:id", manage, validate(legalDebtIdSchema), c.deleteDocument);

legalDebtRouter.get("/:id", view, validate(legalDebtIdSchema), c.get);
legalDebtRouter.put("/:id", manage, validate(updateLegalDebtSchema), c.update);
legalDebtRouter.delete("/:id", manage, validate(legalDebtIdSchema), c.remove);
legalDebtRouter.post("/:id/steps", manage, validate(moveLegalDebtSchema), c.move);
legalDebtRouter.post("/:id/transfer", manage, validate(transferLegalDebtSchema), c.transfer);
legalDebtRouter.post("/:id/payments", manage, validate(legalDebtPaymentSchema), c.addPayment);
legalDebtRouter.post("/:id/notes", manage, validate(legalDebtNoteSchema), c.addNote);
/* Yetki ve parametre kontrolü dosya yüklemeden önce yapılır. */
legalDebtRouter.post(
    "/:id/documents/:type",
    manage,
    validate(uploadLegalDebtDocumentSchema),
    legalUpload,
    c.addDocument,
);
