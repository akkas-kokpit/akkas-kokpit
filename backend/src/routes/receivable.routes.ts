import { Router } from "express";

import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { customerImportUpload } from "../middlewares/customer-import-upload.js";
import {
  applyReceivableImport,
  getFirmBalanceHistory,
  getReceivableHistory,
  getReceivableImportDetails,
  listReceivableImports,
  listReceivables,
  previewReceivableImport,
  readReceivableWorkbook,
} from "../services/receivable-import.service.js";
import {
  addReminder,
  cancelReminder,
  getFirmDetail,
  getRuleSettings,
  recordCallOutcome,
  resolveMissing,
  updateFirm,
  updateFirmMobile,
  updateRuleSettings,
} from "../services/receivable-collection.service.js";
import {
  handleReply,
  kapsoStatus,
  sendManualReply,
  sendReceivableMessages,
} from "../services/receivable-message.service.js";
import {
  applyMovementImport,
  getPaymentCalendar,
  getPaymentCalendars,
  listMovementImports,
  previewMovementImport,
  readMovementWorkbook,
} from "../services/receivable-payment.service.js";
import { currentSendJob, startSendJob, stopSendJob } from "../services/receivable-send-job.service.js";
import { activeBlocks, clearBlock } from "../services/receivable-send-guard.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

/**
 * Cari Borçlar sayfası.
 *
 * Görüntüleme ("receivables:view"):
 *   GET  /api/receivables                    -> son yüklemenin bütün satırları (?importId= eski yükleme)
 *   GET  /api/receivables/history?firmKey=   -> firma + birimin yüklemeler boyunca bakiyesi
 *   GET  /api/receivables/imports            -> yükleme geçmişi
 *   GET  /api/receivables/imports/:id        -> yükleme anındaki önizleme
 *   GET  /api/receivables/firm?firmRef=      -> tahsilat ayarı, hatırlatmalar, geçmiş, karar
 *   GET  /api/receivables/rules              -> kural rakamları (5.000 TL, 3 ay)
 * Tahsilat yönetimi ("receivables:manage"):
 *   PUT  /api/receivables/firm               -> ayar / not / aylık fatura tutarı
 *   POST /api/receivables/firm/reminders     -> hatırlatma ya da ödeme sözü ekle
 *   POST /api/receivables/reminders/:id/cancel
 *   PUT  /api/receivables/rules
 * WhatsApp ("receivables:send"):
 *   POST /api/receivables/messages/send { firmRefs } -> Kapso ile şablon gönder
 *   POST /api/receivables/replies/:id/handle         -> cevap Kapso'dan yanıtlandı, "işlendi"
 *   POST /api/receivables/firm/reply { firmRef, text } -> Kokpit'ten serbest cevap (24 saat içinde)
 *   POST /api/receivables/messages/jobs { firmRefs, units? } -> toplu gönderim arka planda (iş)
 *   GET  /api/receivables/messages/jobs/current · POST /messages/jobs/:id/stop
 *   GET  /api/receivables/replies/pending-count -> menü/bildirim: bekleyen WhatsApp cevabı (numara) sayısı
 *   POST /api/receivables/firm/outcome { firmRef, outcome, note } -> arama sonucu (iş sırası)
 *   POST /api/receivables/firm/missing { firmRef, action: confirm|close, units? } -> son yüklemede
 *        olmayan bakiye: "borç devam ediyor" ya da "ödedi" (bakiye 0; firma silinmez)
 * Excel yükleme ("receivables:import"):
 *   POST /api/receivables/import/preview (file) -> veritabanına yazmaz
 *   POST /api/receivables/import         (file) -> aynı dosyayı yazar
 * Tahsilat hareketleri (hangi ay ödedi):
 *   GET  /api/receivables/payments/calendar?firmRef= -> son 12 ay ("receivables:view")
 *   GET  /api/receivables/payments/calendars         -> bütün firmalar, kısa biçim
 *   GET  /api/receivables/payments/imports           -> tahsilat dosyası yüklemeleri
 *   POST /api/receivables/payments/import/preview (file) · /payments/import (file) ("receivables:import")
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
    const [list, sendBlocks] = await Promise.all([listReceivables(prisma, importId), activeBlocks(prisma)]);
    res.status(200).json({ ...list, sendBlocks });
  } catch (error) {
    next(error);
  }
});

receivableRouter.get("/history", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    // Firma (bütün birimler): ?firmRef=  ·  tek birim: ?firmKey=
    if (typeof req.query.firmRef === "string" && req.query.firmRef) {
      res.status(200).json({ history: await getFirmBalanceHistory(prisma, req.query.firmRef.slice(0, 100)) });
      return;
    }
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
      const unit = typeof req.body?.unit === "string" ? req.body.unit.slice(0, 100) : null;
      res.status(200).json({ fileName: fileNameOf(req.file!), ...(await previewReceivableImport(prisma, sheet, unit)) });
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
      // "Bu dosya hangi grup şirketine ait?" (dosyada sütun yoksa)
      unit: typeof req.body?.unit === "string" ? req.body.unit.slice(0, 100) : null,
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

/* ---------- Tahsilat ayarları ---------- */

const MODES = ["NORMAL", "NO_MESSAGE", "CALL_ONLY"] as const;
// Ödeme sözü (PROMISE) takibi kaldırıldı: yalnız müşterinin istediği gün hatırlatma
const KINDS = ["REMIND"] as const;

const firmRefParam = (value: unknown) => {
  const ref = typeof value === "string" ? value.trim() : "";
  if (!ref) throw new AppError("Firma belirtilmedi.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "FIRM_REF_REQUIRED" });
  return ref.slice(0, 100);
};

const optionalNumber = (value: unknown, label: string): number | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n)) {
    throw new AppError(`${label} sayı olmalı.`, { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_INPUT" });
  }
  return n;
};

receivableRouter.get("/firm", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    res.status(200).json({ firm: await getFirmDetail(prisma, firmRefParam(req.query.firmRef)) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.put("/firm", requirePermission("receivables:manage"), async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const mode = body.mode === undefined ? undefined : MODES.find((m) => m === body.mode);
    if (body.mode !== undefined && !mode) {
      throw new AppError("Tahsilat ayarı geçersiz.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_INPUT" });
    }
    const firm = await updateFirm(
      prisma,
      {
        firmRef: firmRefParam(body.firmRef),
        mode,
        modeNote: body.modeNote === undefined ? undefined : body.modeNote === null ? null : String(body.modeNote),
        monthlyAmount: optionalNumber(body.monthlyAmount, "Aylık fatura tutarı"),
      },
      req.user!.id,
    );
    res.status(200).json({ firm });
  } catch (error) {
    next(error);
  }
});

/** Cep numarası: { firmRef, mobile } (mobile boş = Excel'deki numaraya dön) */
receivableRouter.put("/firm/mobile", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const mobile = typeof body.mobile === "string" && body.mobile.trim() ? body.mobile : null;
    res.status(200).json({ firm: await updateFirmMobile(prisma, { firmRef: firmRefParam(body.firmRef), mobile }, req.user!.id) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/firm/reminders", requirePermission("receivables:manage"), async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const kind = KINDS.find((k) => k === body.kind);
    if (!kind) {
      throw new AppError("Hatırlatma türü geçersiz.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_INPUT" });
    }
    const monthlyDay = optionalNumber(body.monthlyDay, "Ayın günü");
    const firm = await addReminder(
      prisma,
      {
        firmRef: firmRefParam(body.firmRef),
        kind,
        date: typeof body.date === "string" ? body.date : null,
        monthlyDay: monthlyDay ?? null,
        note: typeof body.note === "string" ? body.note : null,
      },
      req.user!.id,
    );
    res.status(201).json({ firm });
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/reminders/:id/cancel", requirePermission("receivables:manage"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) {
      throw new AppError("Hatırlatma bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "REMINDER_NOT_FOUND" });
    }
    const note = typeof req.body?.note === "string" ? req.body.note : null;
    res.status(200).json({ firm: await cancelReminder(prisma, id, note, req.user!.id) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.get("/rules", requirePermission("receivables:view"), async (_req, res, next) => {
  try {
    res.status(200).json({ rules: await getRuleSettings(prisma) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.put("/rules", requirePermission("receivables:manage"), async (req, res, next) => {
  try {
    const minAmount = optionalNumber(req.body?.minAmount, "En az tutar");
    const minMonths = optionalNumber(req.body?.minMonths, "Ay sayısı");
    const resendDays = optionalNumber(req.body?.resendDays, "Tekrar gönderim aralığı");
    const maxUnanswered = optionalNumber(req.body?.maxUnanswered, "Dönüşsüz mesaj sınırı") ?? 2;
    const current = await getRuleSettings(prisma);
    const dailyLimit = optionalNumber(req.body?.dailyLimit, "Günlük WhatsApp sınırı") ?? current.dailyLimit;
    const maxBalanceAge = optionalNumber(req.body?.maxBalanceAge, "Bakiye en fazla kaç günlük") ?? current.maxBalanceAge;
    if (minAmount == null || minMonths == null || resendDays == null) {
      throw new AppError("Tutar, ay sayısı ve gün aralığını girin.", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: "INVALID_INPUT",
      });
    }
    res
      .status(200)
      .json({
        rules: await updateRuleSettings(
          prisma,
          { minAmount, minMonths, resendDays, maxUnanswered, dailyLimit, maxBalanceAge },
          req.user!.id,
        ),
      });
  } catch (error) {
    next(error);
  }
});

/* ---------- WhatsApp (Kapso) ---------- */

/* Menü ve bildirim sayısı: işlenmemiş WhatsApp cevabı olan sohbet (numara) sayısı */
receivableRouter.get("/replies/pending-count", requirePermission("receivables:view"), async (_req, res, next) => {
  try {
    const rows = await prisma.receivableReply.findMany({
      where: { handledAt: null, firmId: { not: null } },
      distinct: ["phone"],
      orderBy: { receivedAt: "asc" },
      select: { phone: true, receivedAt: true },
    });
    res.status(200).json({ count: rows.length, oldestAt: rows[0]?.receivedAt.toISOString() ?? null });
  } catch (error) {
    next(error);
  }
});

/* Toplu gönderim arka planda: iş başlat / durum / durdur */
receivableRouter.post("/messages/jobs", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const firmRefs = Array.isArray(req.body?.firmRefs)
      ? (req.body.firmRefs as unknown[]).filter((r): r is string => typeof r === "string")
      : [];
    const units = Array.isArray(req.body?.units)
      ? (req.body.units as unknown[]).filter((u): u is string => typeof u === "string").slice(0, 20)
      : null;
    res.status(201).json({ job: await startSendJob(prisma, { firmRefs, units }, req.user!.id) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.get("/messages/jobs/current", requirePermission("receivables:view"), async (_req, res, next) => {
  try {
    res.status(200).json({ job: await currentSendJob(prisma) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/messages/jobs/:id/stop", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("İş bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
    res.status(200).json({ job: await stopSendJob(prisma, id) });
  } catch (error) {
    next(error);
  }
});

/** Meta'nın durdurduğu gönderimi erken aç ("Engeli kaldır") */
receivableRouter.post("/messages/blocks/:id/clear", requirePermission("receivables:manage"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("Geçersiz kayıt.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_INPUT" });
    res.status(200).json({ sendBlocks: await clearBlock(prisma, id, req.user!.id) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/messages/send", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const refs = Array.isArray(req.body?.firmRefs) ? req.body.firmRefs.filter((r: unknown) => typeof r === "string") : [];
    const units = Array.isArray(req.body?.units)
      ? (req.body.units as unknown[]).filter((u): u is string => typeof u === "string").slice(0, 20)
      : null;
    // "Beklemeyi kaldır": yalnız tek firma için
    const force = req.body?.force === true && refs.length === 1;
    const result = await sendReceivableMessages(prisma, refs, req.user!.id, units, force);
    console.info(
      `[cari-borclar] kullanıcı ${req.user!.id} WhatsApp: ${result.sent} gönderildi, ` +
        `${result.failed.length} hata, ${result.skipped.length} atlandı`,
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/replies/:id/handle", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("Cevap bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "REPLY_NOT_FOUND" });
    const firmRef = await handleReply(prisma, id, req.user!.id);
    res.status(200).json({ firm: firmRef ? await getFirmDetail(prisma, firmRef) : null });
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/firm/reply", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    const firmRef = firmRefParam(req.body?.firmRef);
    await sendManualReply(prisma, firmRef, text, req.user!.id);
    res.status(200).json({ firm: await getFirmDetail(prisma, firmRef) });
  } catch (error) {
    next(error);
  }
});

/* ---------- Tahsilat hareketleri: hangi ay ödedi ---------- */

receivableRouter.get("/payments/calendar", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    res.status(200).json({ calendar: await getPaymentCalendar(prisma, firmRefParam(req.query.firmRef)) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.get("/payments/imports", requirePermission("receivables:view"), async (_req, res, next) => {
  try {
    res.status(200).json({ imports: await listMovementImports(prisma) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.post(
  "/payments/import/preview",
  requirePermission("receivables:import"),
  customerImportUpload,
  async (req, res, next) => {
    try {
      const sheet = await readMovementWorkbook(req.file!.buffer);
      const unit = typeof req.body?.unit === "string" ? req.body.unit.slice(0, 100) : null;
      res.status(200).json({ fileName: fileNameOf(req.file!), ...(await previewMovementImport(prisma, sheet, unit)) });
    } catch (error) {
      next(error);
    }
  },
);

receivableRouter.post(
  "/payments/import",
  requirePermission("receivables:import"),
  customerImportUpload,
  async (req, res, next) => {
    try {
      const sheet = await readMovementWorkbook(req.file!.buffer);
      const unit = typeof req.body?.unit === "string" ? req.body.unit.slice(0, 100) : null;
      const result = await applyMovementImport(prisma, sheet, {
        fileName: fileNameOf(req.file!),
        userId: req.user!.id,
        unit,
      });
      console.info(
        `[cari-borclar] kullanıcı ${req.user!.id} tahsilat dosyası: ${result.rows} hareket ` +
          `(${result.fromDate} – ${result.toDate}), ${result.replaced} eski hareket değişti`,
      );
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

receivableRouter.get("/payments/calendars", requirePermission("receivables:view"), async (_req, res, next) => {
  try {
    res.status(200).json(await getPaymentCalendars(prisma));
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/firm/missing", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const action = req.body?.action;
    if (action !== "confirm" && action !== "close") {
      throw new AppError("İşlem geçersiz.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_INPUT" });
    }
    const units = Array.isArray(req.body?.units)
      ? (req.body.units as unknown[]).filter((u): u is string => typeof u === "string").slice(0, 20)
      : null;
    res.status(200).json(await resolveMissing(prisma, { firmRef: firmRefParam(req.body?.firmRef), action, units }, req.user!.id));
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/firm/outcome", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const outcome = req.body?.outcome;
    if (outcome !== "unreachable" && outcome !== "paid_claim" && outcome !== "talked" && outcome !== "seen") {
      throw new AppError("Sonuç geçersiz.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_INPUT" });
    }
    const note = typeof req.body?.note === "string" ? req.body.note : null;
    res.status(200).json({
      firm: await recordCallOutcome(prisma, { firmRef: firmRefParam(req.body?.firmRef), outcome, note }, req.user!.id),
    });
  } catch (error) {
    next(error);
  }
});
