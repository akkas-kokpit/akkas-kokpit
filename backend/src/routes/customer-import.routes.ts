import { Router } from "express";

import { prisma } from "../config/env.js";
import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { customerImportUpload } from "../middlewares/customer-import-upload.js";
import { AppError } from "../errors/app-error.js";
import {
  applyCustomerImport,
  buildImportPreview,
  getCustomerImport,
  listCustomerImports,
  planCustomerImport,
  readCustomerWorkbook,
} from "../services/customer-import.service.js";
import { isgService } from "../modules/isg/isg.module.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { writeAudit } from "../utils/audit.js";
import { HTTP_STATUS } from "../utils/http-status.js";

/**
 * Cari Aktarımı sayfası. Yetki: "companies:import" (Cari listesi yükle).
 *
 * 1) POST /api/customers/import/preview  (file)  -> veritabanına yazmaz, ne olacağını döner
 * 2) POST /api/customers/import          (file)  -> aynı dosyayı yazar, geçmişe kaydeder
 * 3) GET  /api/customers/import/history          -> son yüklemeler
 *    GET  /api/customers/import/history/:id      -> eklenen / güncellenen firmalar
 *
 * Dosya iki adımda da gönderilir; sunucuda saklanmaz. Kurallar:
 * services/customer-import.service.ts
 */
export const customerImportRouter = Router();

/** multer dosya adını latin1 okur: "AKKAŞ" -> "AKKAÅ". UTF-8'e çevir. */
const fileNameOf = (file: Express.Multer.File) => Buffer.from(file.originalname, "latin1").toString("utf8");

customerImportRouter.use(authenticate, requirePasswordChanged, requirePermission("companies:import"));

customerImportRouter.post("/preview", customerImportUpload, async (req, res, next) => {
  try {
    const sheet = await readCustomerWorkbook(req.file!.buffer);
    const plan = await planCustomerImport(prisma, sheet.rows);
    res.status(200).json({ fileName: fileNameOf(req.file!), ...buildImportPreview(sheet, plan) });
  } catch (error) {
    next(error);
  }
});

customerImportRouter.post("/", customerImportUpload, async (req, res, next) => {
  try {
    const sheet = await readCustomerWorkbook(req.file!.buffer);
    const user = req.user!;
    // Yeni gelen OSGB firmaları İSG listesine de eklenir; buradaki hata cari yüklemesini bozmaz
    const osgbBefore = await isgService.pendingOsgbIds().catch(() => null);
    const { result, importId } = await applyCustomerImport(prisma, sheet, {
      fileName: fileNameOf(req.file!),
      userId: user.id,
    });
    console.info(
      `[cari-aktarimi] kullanıcı ${user.id}, dosya "${fileNameOf(req.file!)}": ` +
        `${result.created} yeni, ${result.updated} güncellenen, ${result.mergedUserFirms} kullanıcı firması birleşti`,
    );
    await writeAudit({
      userId: user.id,
      action: AuditAction.CREATE,
      module: AuditModule.CUSTOMER,
      entityId: importId,
      details:
        `Cari listesi yüklendi: "${fileNameOf(req.file!)}" — ${result.created} yeni, ` +
        `${result.updated} güncellenen firma, ${result.mergedUserFirms} kullanıcı firması birleşti`,
      ipAddress: req.ip,
    });
    if (osgbBefore) {
      try {
        const isg = await isgService.importNewOsgbFirms(user.id, osgbBefore);
        if (isg.created || isg.linked) {
          await writeAudit({
            userId: user.id,
            action: AuditAction.CREATE,
            module: AuditModule.ISG,
            details: `Cari listesiyle gelen OSGB firmaları İSG listesine eklendi: ${isg.created} yeni, ${isg.linked} eşleşen`,
            ipAddress: req.ip,
          });
        }
      } catch (error) {
        console.error("[isg] yeni OSGB firmaları eklenemedi:", error);
      }
    }
    res.status(200).json({ fileName: fileNameOf(req.file!), importId, result });
  } catch (error) {
    next(error);
  }
});

customerImportRouter.get("/history", async (_req, res, next) => {
  try {
    res.status(200).json({ imports: await listCustomerImports(prisma) });
  } catch (error) {
    next(error);
  }
});

customerImportRouter.get("/history/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const item = Number.isInteger(id) && id > 0 ? await getCustomerImport(prisma, id) : null;
    if (!item) {
      throw new AppError("Yükleme kaydı bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "CUSTOMER_IMPORT_NOT_FOUND",
      });
    }
    res.status(200).json({ import: item });
  } catch (error) {
    next(error);
  }
});
