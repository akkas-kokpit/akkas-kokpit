import { Router } from "express";

import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { customerImportUpload } from "../middlewares/customer-import-upload.js";
import {
  applyReceivableImport,
  getReceivableHistory,
  getReceivableImportDetails,
  listReceivableImports,
  listReceivables,
  previewReceivableImport,
  readReceivableWorkbook,
} from "../services/receivable-import.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

/**
 * Cari Borçlar sayfası.
 *
 * Görüntüleme ("receivables:view"):
 *   GET  /api/receivables                    -> son yüklemenin bütün satırları (?importId= eski yükleme)
 *   GET  /api/receivables/history?firmKey=   -> firma + birimin yüklemeler boyunca bakiyesi
 *   GET  /api/receivables/imports            -> yükleme geçmişi
 *   GET  /api/receivables/imports/:id        -> yükleme anındaki önizleme
 * Excel yükleme ("receivables:import"):
 *   POST /api/receivables/import/preview (file) -> veritabanına yazmaz
 *   POST /api/receivables/import         (file) -> aynı dosyayı yazar
 *
 * Kurallar: services/receivable-import.service.ts
 */
export const receivableRouter = Router();

const fileNameOf = (file: Express.Multer.File) => Buffer.from(file.originalname, "latin1").toString("utf8");

const positiveInt = (value: unknown) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

receivableRouter.use(authenticate, requirePasswordChanged);

receivableRouter.get("/", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const importId = req.query.importId === undefined ? undefined : positiveInt(req.query.importId);
    if (importId === null) {
      throw new AppError("Geçersiz yükleme numarası.", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: "INVALID_IMPORT_ID",
      });
    }
    res.status(200).json(await listReceivables(prisma, importId));
  } catch (error) {
    next(error);
  }
});

receivableRouter.get("/history", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const firmKey = typeof req.query.firmKey === "string" ? req.query.firmKey.slice(0, 300) : "";
    if (!firmKey) {
      throw new AppError("Firma belirtilmedi.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "FIRM_KEY_REQUIRED" });
    }
    res.status(200).json({ history: await getReceivableHistory(prisma, firmKey) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.get("/imports", requirePermission("receivables:view"), async (_req, res, next) => {
  try {
    res.status(200).json({ imports: await listReceivableImports(prisma) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.get("/imports/:id", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    const item = id ? await getReceivableImportDetails(prisma, id) : null;
    if (!item) {
      throw new AppError("Yükleme kaydı bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "RECEIVABLE_IMPORT_NOT_FOUND",
      });
    }
    res.status(200).json({ import: item });
  } catch (error) {
    next(error);
  }
});

receivableRouter.post(
  "/import/preview",
  requirePermission("receivables:import"),
  customerImportUpload,
  async (req, res, next) => {
    try {
      const sheet = await readReceivableWorkbook(req.file!.buffer);
      res.status(200).json({ fileName: fileNameOf(req.file!), ...(await previewReceivableImport(prisma, sheet)) });
    } catch (error) {
      next(error);
    }
  },
);

receivableRouter.post("/import", requirePermission("receivables:import"), customerImportUpload, async (req, res, next) => {
  try {
    const sheet = await readReceivableWorkbook(req.file!.buffer);
    const user = req.user!;
    const { importId, preview } = await applyReceivableImport(prisma, sheet, {
      fileName: fileNameOf(req.file!),
      userId: user.id,
    });
    console.info(
      `[cari-borclar] kullanıcı ${user.id}, dosya "${fileNameOf(req.file!)}": ` +
        `${preview.counts.rows} satır, ${preview.counts.debtors} borçlu, toplam ${preview.totalDebt} TL`,
    );
    res.status(200).json({ fileName: fileNameOf(req.file!), importId, preview });
  } catch (error) {
    next(error);
  }
});
