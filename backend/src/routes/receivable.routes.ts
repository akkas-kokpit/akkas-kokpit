import { Router } from "express";

import { unlink } from "node:fs/promises";

import { prisma } from "../config/env.js";
import { receivableMediaUpload } from "../middlewares/receivable-media-upload.js";
import { isInlineMime } from "../utils/receivable-media-storage.js";
import { AppError } from "../errors/app-error.js";
import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import {
  CONTACT_DELETE_APPROVE,
  countPendingContactDeletes,
  decideContactDelete,
  listContactDeleteRequests,
  requestContactDelete,
} from "../services/contact-delete-requests.service.js";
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
  inboxConversations,
  inboxStamp,
  markRepliesSeen,
  markRepliesUnseen,
  messageStats,
  getRuleSettings,
  recordCallOutcome,
  resolveMissing,
  firmRefOf,
  guessMediaType,
  updateFirm,
  updateRuleSettings,
  validateRuleSettings,
  type RuleSettings,
} from "../services/receivable-collection.service.js";
import {
  accessFor,
  addContact,
  allowedFirmRefs,
  assertFirmAccess,
  assigneesOfFirms,
  assignableUsers,
  contactFirmRef,
  collectorLabeler,
  contactsOfFirms,
  deleteContact,
  filterFirmRefs,
  addNote,
  deleteNote,
  lastNotesOfFirms,
  listCollectorAssignments,
  moveFirmsCollector,
  noteFirmRef,
  updateNote,
  movedCollectors,
  setCollectorAssignment,
  setFirmAssignee,
  setPrimaryMobile,
  updateContact,
  useExcelNumber,
} from "../services/receivable-access.service.js";
import {
  fetchReplyMedia,
  handleReply,
  kapsoStatus,
  sendManualMedia,
  sendManualReply,
  sentMediaFile,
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
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { auditDate, auditFieldChanges, auditJoin, writeAudit } from "../utils/audit.js";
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
 *   PUT  /api/receivables/rules · POST /rules/preview (ayrıca "receivables:view-all" gerekir)
 * WhatsApp ("receivables:send"):
 *   POST /api/receivables/messages/send { firmRefs } -> Kapso ile şablon gönder
 *   GET  /api/receivables/replies/:id/media          -> cevaptaki görsel / belge (Kapso'dan, sunucu üzerinden)
 *   POST /api/receivables/replies/:id/handle         -> cevap Kapso'dan yanıtlandı, "işlendi"
 *   POST /api/receivables/firm/reply { firmRef, text } -> Kokpit'ten serbest cevap (24 saat içinde)
 *   POST /api/receivables/firm/reply-media (multipart firmRef, caption?, file) -> dosya (24 saat içinde)
 *   GET  /api/receivables/messages/:id/media        -> Kokpit'ten gönderilen dosyanın kopyası
 *   POST /api/receivables/messages/jobs { firmRefs, units? } -> toplu gönderim arka planda (iş)
 *   GET  /api/receivables/messages/jobs/current · POST /messages/jobs/:id/stop
 *   GET  /api/receivables/replies/pending-count -> menü/bildirim: bekleyen WhatsApp cevabı (numara) sayısı
 *   GET  /api/receivables/replies/pending       -> bildirimler: bekleyen cevaplar (numara başına en son)
 *   POST /api/receivables/firm/outcome { firmRef, outcome, note, incoming? } -> arama sonucu (iş sırası);
 *        incoming: müşteri WhatsApp'tan aradı (konuşuldu / ödedim dedi / missed: açılamadı → geri aranacak)
 *   POST /api/receivables/firm/replies-unseen { firmRef } -> "Okunmadı yap" (Görülmedi'ye döner)
 *   POST /api/receivables/firm/missing { firmRef, action: confirm|close, units? } -> son yüklemede
 *        olmayan bakiye: "borç devam ediyor" ya da "ödedi" (bakiye 0; firma silinmez)
 * Atamalar ("receivables:view-all"; yoksa kişi yalnız kendisine atanan firmaları görür):
 *   GET  /api/receivables/assignments                     -> Tahsilat Takibi → kişi, atanabilecek kişiler
 *   PUT  /api/receivables/assignments/collector { collector, userId|null }
 *   PUT  /api/receivables/firm/assignee { firmRef, userId|null } -> firmaya özel sorumlu
 *   PUT  /api/receivables/firms/collector { firmRefs, collector|null } -> firmaları başka Tahsilat Takibi'ne taşı
 * İletişim kişileri ("receivables:view" + firmaya erişim):
 *   POST   /api/receivables/firm/contacts { firmRef, name, mobile, email?, note?, isPrimary? }
 *   PUT    /api/receivables/contacts/:id { name?, mobile?, email?, note?, isPrimary? }
 *   DELETE /api/receivables/contacts/:id
 *   POST   /api/receivables/firm/contacts/excel { firmRef } -> öncelikli kişi yok, Excel'deki numara
 * Firma notları ("receivables:view" + firmaya erişim):
 *   POST   /api/receivables/firm/notes { firmRef, text } · PUT /notes/:id { text } (yazan) · DELETE /notes/:id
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

/* ---------- İşlem kaydı (audit log) ---------- */

const MODE_LABELS: Record<string, string> = {
  NORMAL: "Normal",
  NO_MESSAGE: "Mesaj gitmesin",
  CALL_ONLY: "Sadece telefonla aranacak",
};
const KIND_LABELS: Record<string, string> = { REMIND: "Hatırlatma", PROMISE: "Ödeme sözü" };
const OUTCOME_LABELS: Record<string, string> = {
  unreachable: "Ulaşılamadı",
  paid_claim: "Ödedim dedi",
  talked: "Konuşuldu",
  seen: "Görüldü",
  missed: "Açılamadı, geri aranacak",
};

/** Firmanın kayıt geçmişinde görünecek adı ve ayarları */
const firmForAudit = (firmRef: string) =>
  prisma.receivableFirm
    .findUnique({ where: { firmRef }, select: { title: true, mode: true, modeNote: true, monthlyAmount: true } })
    .then((firm) =>
      firm
        ? {
            title: firm.title,
            mode: MODE_LABELS[firm.mode] ?? firm.mode,
            modeNote: firm.modeNote,
            monthlyAmount: firm.monthlyAmount == null ? null : firm.monthlyAmount.toString(),
          }
        : null,
    )
    .catch(() => null);

const auditReceivable = (
  req: { user?: { id: number }; ip?: string },
  action: AuditAction,
  details: string,
  entityId?: string | number | null,
) =>
  writeAudit({
    userId: req.user?.id ?? null,
    action,
    module: AuditModule.RECEIVABLE,
    entityId: entityId ?? null,
    details,
    ipAddress: req.ip ?? null,
  });

const fileNameOf = (file: Express.Multer.File) => Buffer.from(file.originalname, "latin1").toString("utf8");

const positiveInt = (value: unknown) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

receivableRouter.use(authenticate, requirePasswordChanged);

/** WhatsApp yazışmalarını yalnız "WhatsApp mesajı gönder" yetkisi olan görür */
const seesWhatsApp = (req: { user?: { permissions: readonly string[] } }) =>
  !!req.user?.permissions.includes("receivables:send");

/** Firma ayrıntısından WhatsApp yazışmalarını çıkar (yetkisi olmayan için) */
function withoutWhatsApp<T extends Record<string, unknown> | null>(firm: T): T {
  if (!firm) return firm;
  return { ...firm, messages: [], replies: [], replyWindowUntil: null, sharedWith: [] };
}

const firmFor = <T extends Record<string, unknown> | null>(req: { user?: { permissions: readonly string[] } }, firm: T) =>
  seesWhatsApp(req) ? firm : withoutWhatsApp(firm);

/** Kim hangi firmaları görür (bkz. receivable-access.service.ts) */
const accessOf = (req: { user?: { id: number; permissions: readonly string[] } }) => accessFor(prisma, req.user!);
const checkFirm = async (req: { user?: { id: number; permissions: readonly string[] } }, firmRef: string) =>
  assertFirmAccess(prisma, await accessOf(req), firmRef);

receivableRouter.get("/", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const importId = req.query.importId === undefined ? undefined : positiveInt(req.query.importId);
    if (importId === null) {
      throw new AppError("Geçersiz yükleme numarası.", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: "INVALID_IMPORT_ID",
      });
    }
    const access = await accessOf(req);
    const [list, sendBlocks, assignees, contacts, allowed, collectorAssignments, moved, notes] = await Promise.all([
      listReceivables(prisma, importId),
      activeBlocks(prisma),
      assigneesOfFirms(prisma),
      contactsOfFirms(prisma),
      allowedFirmRefs(prisma, access),
      listCollectorAssignments(prisma),
      movedCollectors(prisma),
      lastNotesOfFirms(prisma),
    ]);
    // Yazımı farklı aynı tahsilat tek yazımla gösterilir (filtre, atama, liste)
    const label = collectorLabeler(
      [...list.rows.map((r) => (r.dia as { collector?: string | null } | null)?.collector), ...moved.values()],
      collectorAssignments.map((c) => c.collector),
    );
    const rows = list.rows
      .filter((r) => !allowed || allowed.has(r.firmRef))
      .map((r) => ({
        ...r,
        dia: r.dia ? { ...r.dia, collector: label((r.dia as { collector?: string | null }).collector) } : r.dia,
        // WhatsApp yetkisi yoksa son mesaj / cevap bilgisi gönderilmez
        firm: seesWhatsApp(req)
          ? r.firm
          : {
              ...r.firm,
              lastMessage: null,
              reply: null,
              lastReply: null,
              sharedWith: [],
              contact: { ...r.firm.contact, sent: 0, read: 0, replies: 0, lastReplyAt: null, unanswered: 0 },
            },
        assignee: assignees.get(r.firmRef) ?? null,
        contacts: contacts.get(r.firmRef) ?? [],
        /** Kokpit'te taşındıysa yeni Tahsilat Takibi (DİA'daki değer dia.collector'da kalır) */
        movedCollector: label(moved.get(r.firmRef)) ?? null,
        /** Son not (ve not sayısı) */
        lastNote: notes.get(r.firmRef) ?? null,
      }));
    res.status(200).json({
      ...list,
      rows,
      sendBlocks,
      collectorAssignments: access.all ? collectorAssignments : [],
      viewAll: access.all,
    });
  } catch (error) {
    next(error);
  }
});

receivableRouter.get("/history", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    // Firma (bütün birimler): ?firmRef=  ·  tek birim: ?firmKey=
    if (typeof req.query.firmRef === "string" && req.query.firmRef) {
      await checkFirm(req, req.query.firmRef.slice(0, 100));
      res.status(200).json({ history: await getFirmBalanceHistory(prisma, req.query.firmRef.slice(0, 100)) });
      return;
    }
    const firmKey = typeof req.query.firmKey === "string" ? req.query.firmKey.slice(0, 300) : "";
    if (!firmKey) {
      throw new AppError("Firma belirtilmedi.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "FIRM_KEY_REQUIRED" });
    }
    await checkFirm(req, firmRefOf(firmKey));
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
    // Ayrıntı bütün firmaların adını, borcunu ve telefonunu içerir: yalnız "Tüm tahsilatları gör"
    if (!(await accessOf(req)).all) {
      throw new AppError("Bu yükleme ayrıntısını görme yetkiniz yok.", { statusCode: HTTP_STATUS.FORBIDDEN, code: "FORBIDDEN" });
    }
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
      res
        .status(200)
        .json({ fileName: fileNameOf(req.file!), ...(await previewReceivableImport(prisma, sheet, unit, collectorParam(req.body))) });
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
      collector: collectorParam(req.body),
    });
    console.info(
      `[cari-borclar] kullanıcı ${user.id}, dosya "${fileNameOf(req.file!)}": ` +
        `${preview.counts.rows} satır, ${preview.counts.debtors} borçlu, toplam ${preview.totalDebt} TL`,
    );
    await auditReceivable(
      req,
      AuditAction.CREATE,
      `Bakiye listesi yüklendi: "${fileNameOf(req.file!)}"${req.body?.unit ? ` (${String(req.body.unit).slice(0, 100)})` : ""} — ` +
        `${preview.counts.rows} satır, ${preview.counts.debtors} borçlu, toplam ${preview.totalDebt} TL`,
      importId,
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

/** Yükleme: hangi Tahsilat Takibi (gönderilmezse dosyadan bulunur; "" = bütün liste) */
const collectorParam = (body: unknown) => {
  const value = (body as { collector?: unknown } | null)?.collector;
  return typeof value === "string" ? value.slice(0, 100) : undefined;
};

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
    const firmRef = firmRefParam(req.query.firmRef);
    await checkFirm(req, firmRef);
    const firm = await getFirmDetail(prisma, firmRef);
    res.status(200).json({ firm: firmFor(req, firm) });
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
    const firmRef = firmRefParam(body.firmRef);
    await checkFirm(req, firmRef);
    const before = await firmForAudit(firmRef);
    const firm = await updateFirm(
      prisma,
      {
        firmRef,
        mode,
        modeNote: body.modeNote === undefined ? undefined : body.modeNote === null ? null : String(body.modeNote),
        monthlyAmount: optionalNumber(body.monthlyAmount, "Aylık fatura tutarı"),
      },
      req.user!.id,
    );
    const after = await firmForAudit(firmRef);
    const changes = auditFieldChanges(
      before,
      after,
      { mode: "Tahsilat ayarı", modeNote: "Not", monthlyAmount: "Aylık fatura tutarı" },
      ["modeNote"], // KVKK: serbest not yazılmaz
    );
    await auditReceivable(
      req,
      AuditAction.UPDATE,
      `Firma tahsilat ayarı değişti: ${after?.title ?? firmRef}${changes ? ` — ${changes}` : ""}`,
      firmRef,
    );
    res.status(200).json({ firm: firmFor(req, firm) });
  } catch (error) {
    next(error);
  }
});

/** Cep numarası: { firmRef, mobile } (mobile boş = Excel'deki numaraya dön). Numara iletişim kişisi olarak eklenir. */
receivableRouter.put("/firm/mobile", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const mobile = typeof body.mobile === "string" && body.mobile.trim() ? body.mobile : null;
    const firmRef = firmRefParam(body.firmRef);
    await checkFirm(req, firmRef);
    const firm = await setPrimaryMobile(prisma, firmRef, mobile, req.user!.id);
    await auditReceivable(
      req,
      AuditAction.UPDATE,
      `Firmanın cep numarası ${mobile ? "değiştirildi" : "Excel'deki numaraya döndürüldü"} (${(await firmForAudit(firmRef))?.title ?? firmRef})`,
      firmRef,
    );
    res.status(200).json({ firm: firmFor(req, firm) });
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
    const everyMonths = optionalNumber(body.everyMonths, "Kaç ayda bir");
    const firmRef = firmRefParam(body.firmRef);
    await checkFirm(req, firmRef);
    const date = typeof body.date === "string" ? body.date : null;
    const note = typeof body.note === "string" ? body.note : null;
    const firm = await addReminder(
      prisma,
      {
        firmRef,
        kind,
        date,
        monthlyDay: monthlyDay ?? null,
        everyMonths: everyMonths ?? null,
        note,
      },
      req.user!.id,
    );
    const title = (await firmForAudit(firmRef))?.title ?? firmRef;
    await auditReceivable(
      req,
      AuditAction.CREATE,
      `${KIND_LABELS[kind] ?? kind} eklendi: ${title} — ` +
        auditJoin(
          [
            date ? auditDate(date) : null,
            monthlyDay ? `her ayın ${monthlyDay}. günü` : null,
            everyMonths ? `${everyMonths} ayda bir` : null,
            note ? "not yazıldı" : null,
          ],
          ", ",
        ),
      firmRef,
    );
    res.status(201).json({ firm: firmFor(req, firm) });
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
    const reminder = await prisma.receivableReminder
      .findUnique({ where: { id }, select: { kind: true, firm: { select: { title: true, firmRef: true } } } })
      .catch(() => null);
    const firm = await cancelReminder(prisma, id, note, req.user!.id);
    await auditReceivable(
      req,
      AuditAction.CANCEL,
      `${reminder ? KIND_LABELS[reminder.kind] ?? reminder.kind : "Hatırlatma"} iptal edildi: ` +
        `${reminder?.firm.title ?? `#${id}`}${note ? " (not yazıldı)" : ""}`,
      reminder?.firm.firmRef ?? id,
    );
    res.status(200).json({ firm: firmFor(req, firm) });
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

/** Kural ayarlarının adları (değişiklik geçmişinde ve denetim kaydında) */
const RULE_LABELS: Record<keyof RuleSettings, string> = {
  minAmount: "En az borç",
  minMonths: "En az birikmiş ay",
  minBalance: "Küçük bakiye sınırı",
  regularDays: "Düzenli ödeme: son kaç gün",
  regularRatio: "Düzenli ödeme: kalan borç en fazla (kat)",
  resendDays: "Tekrar mesaj için en az (gün)",
  resendAfterImport: "Yeni Excel yüklenmeden tekrar gitmesin",
  maxUnanswered: "Kaç mesaja dönüş yoksa aransın",
  dailyLimit: "Günlük WhatsApp sınırı",
  maxBalanceAge: "Bakiye en fazla kaç günlük",
};
const RULE_CHANGE_PREFIX = "Mesaj kuralları değişti";

/** İstekteki kural ayarları; gönderilmeyen alan mevcut değerinde kalır */
function rulesFromBody(body: Record<string, unknown> | undefined, current: RuleSettings): RuleSettings {
  const num = (key: keyof RuleSettings) => optionalNumber(body?.[key], RULE_LABELS[key]) ?? (current[key] as number);
  return {
    minAmount: num("minAmount"),
    minMonths: num("minMonths"),
    minBalance: num("minBalance"),
    regularDays: num("regularDays"),
    regularRatio: num("regularRatio"),
    resendDays: num("resendDays"),
    resendAfterImport: typeof body?.resendAfterImport === "boolean" ? body.resendAfterImport : current.resendAfterImport,
    maxUnanswered: num("maxUnanswered"),
    dailyLimit: num("dailyLimit"),
    maxBalanceAge: num("maxBalanceAge"),
  };
}

/**
 * Genel mesaj kuralları bütün firmaları etkiler: değiştirmek (ve önizleme) için hem
 * "receivables:manage" hem "receivables:view-all" gerekir (karar 24 Aralık). Yalnız kendine
 * atanan firmalara bakan tahsilatçı kuralları görür, değiştiremez.
 */
const RULE_EDIT = [requirePermission("receivables:manage"), requirePermission("receivables:view-all")];

receivableRouter.put("/rules", ...RULE_EDIT, async (req, res, next) => {
  try {
    const current = await getRuleSettings(prisma);
    const rules = await updateRuleSettings(prisma, rulesFromBody(req.body, current), req.user!.id);
    const changes = auditFieldChanges(
      current as unknown as Record<string, unknown>,
      rules as unknown as Record<string, unknown>,
      RULE_LABELS,
    );
    if (changes) await auditReceivable(req, AuditAction.UPDATE, `${RULE_CHANGE_PREFIX}: ${changes}`);
    res.status(200).json({ rules });
  } catch (error) {
    next(error);
  }
});

/**
 * Kural önizlemesi: kaydetmeden, verilen ayarlarla bugün kaç firmaya mesaj gideceği
 * (şu anki ayarlarla karşılaştırmalı). Kaydedilmez, kayıt yazılmaz.
 */
receivableRouter.post("/rules/preview", ...RULE_EDIT, async (req, res, next) => {
  try {
    const current = await getRuleSettings(prisma);
    const proposed = rulesFromBody(req.body, current);
    validateRuleSettings(proposed);
    const count = (rows: { firmRef: string; decision: { status: string; label: string } }[]) => {
      const firms = new Map(rows.map((r) => [r.firmRef, r.decision]));
      const by = (fn: (d: { status: string; label: string }) => boolean) => [...firms.values()].filter(fn).length;
      return {
        send: by((d) => d.status === "send"),
        regular: by((d) => d.label.startsWith("Düzenli ödüyor")),
        small: by((d) => d.label.startsWith("Küçük bakiye")),
        recent: by((d) => d.status === "recent"),
        call: by((d) => d.status === "call"),
      };
    };
    const [now, next_] = await Promise.all([
      listReceivables(prisma, undefined, current),
      listReceivables(prisma, undefined, proposed),
    ]);
    res.status(200).json({ current: count(now.rows), proposed: count(next_.rows) });
  } catch (error) {
    next(error);
  }
});

/** Kural değişiklik geçmişi: kim, ne zaman, neyi değiştirdi (denetim kaydından; en yeni önce) */
receivableRouter.get("/rules/history", requirePermission("receivables:view"), async (_req, res, next) => {
  try {
    const logs = await prisma.auditLog.findMany({
      where: { module: AuditModule.RECEIVABLE, details: { startsWith: RULE_CHANGE_PREFIX } },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { createdAt: true, details: true, user: { select: { firstName: true, lastName: true } } },
    });
    res.status(200).json({
      items: logs.map((l) => ({
        at: l.createdAt.toISOString(),
        by: l.user ? `${l.user.firstName} ${l.user.lastName}`.trim() : null,
        // "En az borç (5000 → 6000), Günlük sınır (250 → 2000)" → tek tek
        changes: (l.details ?? "")
          .slice(RULE_CHANGE_PREFIX.length)
          .replace(/^:\s*/, "")
          .split(/(?<=\)),\s+/)
          .filter(Boolean),
      })),
    });
  } catch (error) {
    next(error);
  }
});

/* ---------- WhatsApp (Kapso) ---------- */

/* WhatsApp gönderim sayıları (Genel durum kartı): yalnız "tüm firmaları gör" yetkisi olanlar (karar 24 Aralık) */
receivableRouter.get(
  "/message-stats",
  requirePermission("receivables:view"),
  requirePermission("receivables:view-all"),
  async (req, res, next) => {
    try {
      const allowed = await allowedFirmRefs(prisma, await accessOf(req));
      res.status(200).json(await messageStats(prisma, allowed));
    } catch (error) {
      next(error);
    }
  },
);

/* WhatsApp gelen kutusu: son 60 günde cevap yazan firmaların sohbetleri (son hareket üstte) */
receivableRouter.get("/inbox", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const allowed = await allowedFirmRefs(prisma, await accessOf(req));
    res.status(200).json({ items: await inboxConversations(prisma, allowed) });
  } catch (error) {
    next(error);
  }
});

/* Canlı güncelleme: ekran 5 sn'de bir sorar; damga değiştiyse yeniden yükler */
receivableRouter.get("/inbox/stamp", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const allowed = await allowedFirmRefs(prisma, await accessOf(req));
    res.status(200).json(await inboxStamp(prisma, allowed));
  } catch (error) {
    next(error);
  }
});

/* Menü ve bildirim sayısı: işlenmemiş WhatsApp cevabı olan sohbet (numara) sayısı */
receivableRouter.get("/replies/pending-count", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const allowed = await allowedFirmRefs(prisma, await accessOf(req));
    const rows = (
      await prisma.receivableReply.findMany({
        where: { handledAt: null, firmId: { not: null } },
        distinct: ["phone"],
        orderBy: { receivedAt: "asc" },
        select: { phone: true, receivedAt: true, firm: { select: { firmRef: true } } },
      })
    ).filter((r) => !allowed || (r.firm && allowed.has(r.firm.firmRef)));
    res.status(200).json({ count: rows.length, oldestAt: rows[0]?.receivedAt.toISOString() ?? null });
  } catch (error) {
    next(error);
  }
});

const MEDIA_TEXT: Record<string, string> = {
  image: "Görsel gönderdi",
  document: "Belge gönderdi",
  audio: "Ses kaydı gönderdi",
  video: "Video gönderdi",
  sticker: "Çıkartma gönderdi",
};
const mediaText = (type: string | null, caption: string | null) =>
  type ? `${MEDIA_TEXT[type] ?? "Dosya gönderdi"}${caption ? `: ${caption}` : ""}` : null;

/* Bildirimler sayfası: işlenmemiş WhatsApp cevapları, numara başına en son gelen */
receivableRouter.get("/replies/pending", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const allowed = await allowedFirmRefs(prisma, await accessOf(req));
    const all = await prisma.receivableReply.findMany({
      where: { handledAt: null, firmId: { not: null } },
      orderBy: { receivedAt: "desc" },
      take: 300,
      select: {
        id: true,
        phone: true,
        text: true,
        buttonText: true,
        mediaType: true,
        action: true,
        receivedAt: true,
        firm: { select: { title: true, firmRef: true } },
      },
    });
    const rows = all.filter((r) => !allowed || (r.firm && allowed.has(r.firm.firmRef)));
    const seen = new Set<string>();
    const items = [];
    for (const r of rows) {
      if (seen.has(r.phone)) continue;
      seen.add(r.phone);
      items.push({
        id: r.id,
        phone: r.phone,
        text: mediaText(r.mediaType ?? guessMediaType(r.text), r.mediaType ? r.text : null) ?? r.text ?? r.buttonText ?? null,
        action: r.action,
        receivedAt: r.receivedAt.toISOString(),
        title: r.firm?.title ?? null,
        firmRef: r.firm?.firmRef ?? null,
      });
      if (items.length >= 50) break;
    }
    res.status(200).json({ items });
  } catch (error) {
    next(error);
  }
});

/* Toplu gönderim arka planda: iş başlat / durum / durdur */
receivableRouter.post("/messages/jobs", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const firmRefs = await filterFirmRefs(
      prisma,
      await accessOf(req),
      Array.isArray(req.body?.firmRefs)
        ? (req.body.firmRefs as unknown[]).filter((r): r is string => typeof r === "string")
        : [],
    );
    const units = Array.isArray(req.body?.units)
      ? (req.body.units as unknown[]).filter((u): u is string => typeof u === "string").slice(0, 20)
      : null;
    const job = await startSendJob(prisma, { firmRefs, units }, req.user!.id);
    await auditReceivable(
      req,
      AuditAction.CREATE,
      `WhatsApp toplu gönderim başlatıldı: ${firmRefs.length} firma${units?.length ? ` (${units.join(", ")})` : ""}`,
    );
    res.status(201).json({ job });
  } catch (error) {
    next(error);
  }
});

receivableRouter.get("/messages/jobs/current", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    // Yalnız kendine atananları gören kişi yalnız kendi başlattığı gönderimi görür
    const access = await accessOf(req);
    res.status(200).json({ job: await currentSendJob(prisma, access.all ? null : req.user!.id) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/messages/jobs/:id/stop", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("İş bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
    const access = await accessOf(req);
    const job = await stopSendJob(prisma, id, access.all ? null : req.user!.id);
    await auditReceivable(req, AuditAction.CANCEL, `WhatsApp toplu gönderim durduruldu (iş #${id})`, id);
    res.status(200).json({ job });
  } catch (error) {
    next(error);
  }
});

/** Meta'nın durdurduğu gönderimi erken aç ("Engeli kaldır") */
receivableRouter.post("/messages/blocks/:id/clear", requirePermission("receivables:manage"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("Geçersiz kayıt.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_INPUT" });
    const sendBlocks = await clearBlock(prisma, id, req.user!.id);
    await auditReceivable(req, AuditAction.UPDATE, `Meta'nın durdurduğu WhatsApp gönderimi engeli kaldırıldı (#${id})`, id);
    res.status(200).json({ sendBlocks });
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/messages/send", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const refs = await filterFirmRefs(
      prisma,
      await accessOf(req),
      Array.isArray(req.body?.firmRefs)
        ? (req.body.firmRefs as unknown[]).filter((r): r is string => typeof r === "string")
        : [],
    );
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
    await auditReceivable(
      req,
      AuditAction.CREATE,
      `WhatsApp tahsilat mesajı gönderimi: ${result.sent} gönderildi, ` +
        `${result.failed.length} hata, ${result.skipped.length} atlandı (${refs.length} firma seçildi)`,
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

/**
 * Cevaptaki görsel / belge. Kapso anahtarı tarayıcıya gitmez; dosya bu sunucu üzerinden gelir.
 * Görebilen: mesaj yetkisi olan ve cevabın firmasını (ya da aynı numaralı bir firmayı) görebilen.
 */
receivableRouter.get("/replies/:id/media", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("Cevap bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "REPLY_NOT_FOUND" });
    const reply = await prisma.receivableReply.findUnique({
      where: { id },
      select: { phone: true, firm: { select: { firmRef: true } } },
    });
    if (!reply) throw new AppError("Cevap bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "REPLY_NOT_FOUND" });
    const access = await accessOf(req);
    if (!access.all) {
      // Ortak numara: aynı numaraya mesaj giden firmalardan birini görebiliyorsa yeter
      const sentTo = await prisma.receivableMessage.findMany({
        where: { phone: reply.phone },
        distinct: ["firmId"],
        select: { firm: { select: { firmRef: true } } },
      });
      const refs = [...new Set([reply.firm?.firmRef, ...sentTo.map((m) => m.firm.firmRef)].filter((r): r is string => !!r))];
      if (!(await filterFirmRefs(prisma, access, refs)).length) {
        throw new AppError("Bu cevabı görme yetkiniz yok.", { statusCode: HTTP_STATUS.FORBIDDEN, code: "FORBIDDEN" });
      }
    }
    const file = await fetchReplyMedia(prisma, id);
    res.setHeader("Content-Type", file.mime);
    res.setHeader("Cache-Control", "private, max-age=1800");
    res.setHeader("X-Content-Type-Options", "nosniff");
    // Tarayıcıda çalışabilecek türler (html, svg) dosya olarak iner
    const inline = /^(image\/(jpeg|png|webp|gif)|application\/pdf|audio\/|video\/)/.test(file.mime);
    const name = (file.name ?? `whatsapp-${id}`).replace(/[^\w.\- ]+/g, "_");
    res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${name}"`);
    res.status(200).send(file.body);
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/replies/:id/handle", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("Cevap bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "REPLY_NOT_FOUND" });
    const replyFirm = await prisma.receivableReply.findUnique({ where: { id }, select: { firm: { select: { firmRef: true } } } });
    if (replyFirm?.firm) await checkFirm(req, replyFirm.firm.firmRef);
    const firmRef = await handleReply(prisma, id, req.user!.id);
    await auditReceivable(
      req,
      AuditAction.UPDATE,
      `WhatsApp cevabı yanıtlandı olarak işaretlendi: ${(firmRef && (await firmForAudit(firmRef))?.title) ?? `cevap #${id}`}`,
      firmRef ?? id,
    );
    res.status(200).json({ firm: firmRef ? await getFirmDetail(prisma, firmRef) : null });
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/firm/reply", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    const firmRef = firmRefParam(req.body?.firmRef);
    await checkFirm(req, firmRef);
    const replyTo = typeof req.body?.replyTo === "string" ? req.body.replyTo.slice(0, 200) : null;
    await sendManualReply(prisma, firmRef, text, req.user!.id, replyTo);
    await auditReceivable(
      req,
      AuditAction.CREATE,
      `Kokpit'ten WhatsApp cevabı yazıldı: ${(await firmForAudit(firmRef))?.title ?? firmRef}`,
      firmRef,
    );
    res.status(200).json({ firm: firmFor(req, await getFirmDetail(prisma, firmRef)) });
  } catch (error) {
    next(error);
  }
});

/** Firma penceresi açıldı: bekleyen WhatsApp cevaplarını bu kişi gördü (Bugün listesinde alta iner) */
receivableRouter.post("/firm/replies-seen", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const firmRef = firmRefParam(req.body?.firmRef);
    await checkFirm(req, firmRef);
    res.status(200).json(await markRepliesSeen(prisma, firmRef, req.user!.id));
  } catch (error) {
    next(error);
  }
});

/** "Okunmadı yap": sohbet yeniden "Görülmedi" olur (herkes için) */
receivableRouter.post("/firm/replies-unseen", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const firmRef = firmRefParam(req.body?.firmRef);
    await checkFirm(req, firmRef);
    const firm = await markRepliesUnseen(prisma, firmRef, req.user!.id);
    await auditReceivable(
      req,
      AuditAction.UPDATE,
      `WhatsApp sohbeti okunmadı olarak işaretlendi: ${(await firmForAudit(firmRef))?.title ?? firmRef}`,
      firmRef,
    );
    res.status(200).json({ firm: firmFor(req, firm) });
  } catch (error) {
    next(error);
  }
});

/** Kokpit'ten dosya gönder (24 saat içinde): multipart { firmRef, caption?, file } */
receivableRouter.post("/firm/reply-media", requirePermission("receivables:send"), receivableMediaUpload, async (req, res, next) => {
  const file = req.file;
  try {
    if (!file) throw new AppError("Dosya seçin.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "FILE_REQUIRED" });
    const firmRef = firmRefParam(req.body?.firmRef);
    await checkFirm(req, firmRef);
    const caption = typeof req.body?.caption === "string" ? req.body.caption : "";
    // Multer Türkçe adı latin1 okur: UTF-8'e çevir
    const originalName = Buffer.from(file.originalname, "latin1").toString("utf8");
    await sendManualMedia(
      prisma,
      firmRef,
      { path: file.path, storedName: file.filename, originalName, size: file.size },
      caption,
      req.user!.id,
      typeof req.body?.replyTo === "string" ? req.body.replyTo.slice(0, 200) : null,
    );
    await auditReceivable(
      req,
      AuditAction.CREATE,
      `Kokpit'ten WhatsApp ile dosya gönderildi: ${(await firmForAudit(firmRef))?.title ?? firmRef} — ${originalName}`,
      firmRef,
    );
    res.status(200).json({ firm: firmFor(req, await getFirmDetail(prisma, firmRef)) });
  } catch (error) {
    // Gönderim öncesi hata (yetki, firma): yüklenen kopya kalmasın
    if (file) await unlink(file.path).catch(() => undefined);
    next(error);
  }
});

/** Kokpit'ten gönderilen dosyanın kopyası (sohbette açmak için) */
receivableRouter.get("/messages/:id/media", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("Dosya bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "MEDIA_NOT_FOUND" });
    const file = await sentMediaFile(prisma, id);
    await checkFirm(req, file.firmRef);
    res.setHeader("Content-Type", file.mime);
    res.setHeader("Cache-Control", "private, max-age=1800");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const name = file.name.replace(/[^\w.\- ]+/g, "_");
    res.setHeader(
      "Content-Disposition",
      `${isInlineMime(file.mime) ? "inline" : "attachment"}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    );
    res.status(200).sendFile(file.path);
  } catch (error) {
    next(error);
  }
});

/* ---------- Tahsilat hareketleri: hangi ay ödedi ---------- */

receivableRouter.get("/payments/calendar", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const firmRef = firmRefParam(req.query.firmRef);
    await checkFirm(req, firmRef);
    res.status(200).json({ calendar: await getPaymentCalendar(prisma, firmRef) });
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
      await auditReceivable(
        req,
        AuditAction.CREATE,
        `Tahsilat listesi yüklendi: "${fileNameOf(req.file!)}"${unit ? ` (${unit})` : ""} — ${result.rows} hareket ` +
          `(${result.fromDate} – ${result.toDate}), ${result.replaced} eski hareket değişti`,
      );
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

receivableRouter.get("/payments/calendars", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const [calendars, allowed] = await Promise.all([getPaymentCalendars(prisma), allowedFirmRefs(prisma, await accessOf(req))]);
    if (allowed) {
      calendars.firms = Object.fromEntries(Object.entries(calendars.firms).filter(([ref]) => allowed.has(ref)));
    }
    res.status(200).json(calendars);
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
    const firmRef = firmRefParam(req.body?.firmRef);
    await checkFirm(req, firmRef);
    const result = await resolveMissing(prisma, { firmRef, action, units }, req.user!.id);
    await auditReceivable(
      req,
      AuditAction.UPDATE,
      `Son yüklemede olmayan bakiye: ${action === "confirm" ? "borç devam ediyor" : "ödedi, bakiye kapatıldı"} — ` +
        `${(await firmForAudit(firmRef))?.title ?? firmRef}${units?.length ? ` (${units.join(", ")})` : ""}`,
      firmRef,
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

receivableRouter.post("/firm/outcome", requirePermission("receivables:send"), async (req, res, next) => {
  try {
    const outcome = req.body?.outcome;
    if (
      outcome !== "unreachable" &&
      outcome !== "paid_claim" &&
      outcome !== "talked" &&
      outcome !== "seen" &&
      outcome !== "missed"
    ) {
      throw new AppError("Sonuç geçersiz.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_INPUT" });
    }
    const note = typeof req.body?.note === "string" ? req.body.note : null;
    // Müşteri WhatsApp'tan aradı (arama telefondaki WhatsApp Business'a gelir, burada elle yazılır)
    const incoming = req.body?.incoming === true;
    const firmRef = firmRefParam(req.body?.firmRef);
    await checkFirm(req, firmRef);
    const firm = await recordCallOutcome(prisma, { firmRef, outcome, note, incoming }, req.user!.id);
    await auditReceivable(
      req,
      AuditAction.UPDATE,
      `${incoming ? "WhatsApp'tan aradı" : "Görüşme sonucu girildi"}: ${(await firmForAudit(firmRef))?.title ?? firmRef} — ${OUTCOME_LABELS[outcome]}${note ? " (not yazıldı)" : ""}`,
      firmRef,
    );
    res.status(200).json({ firm: firmFor(req, firm) });
  } catch (error) {
    next(error);
  }
});

/* ---------- Atamalar: Tahsilat Takibi ve firma sorumlusu ---------- */

receivableRouter.get("/assignments", requirePermission("receivables:view-all"), async (_req, res, next) => {
  try {
    const [collectors, users] = await Promise.all([listCollectorAssignments(prisma), assignableUsers(prisma)]);
    res.status(200).json({ collectors, users });
  } catch (error) {
    next(error);
  }
});

const userIdParam = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const id = positiveInt(value);
  if (!id) throw new AppError("Kişi geçersiz.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_INPUT" });
  return id;
};

receivableRouter.put("/assignments/collector", requirePermission("receivables:view-all"), async (req, res, next) => {
  try {
    const collector = typeof req.body?.collector === "string" ? req.body.collector : "";
    const userId = userIdParam(req.body?.userId);
    const name = await setCollectorAssignment(prisma, collector, userId);
    await auditReceivable(
      req,
      AuditAction.UPDATE,
      name ? `Tahsilat ataması: ${collector.trim()} → ${name}` : `Tahsilat ataması kaldırıldı: ${collector.trim()}`,
    );
    res.status(200).json({ collectors: await listCollectorAssignments(prisma) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.put("/firm/assignee", requirePermission("receivables:view-all"), async (req, res, next) => {
  try {
    const firmRef = firmRefParam(req.body?.firmRef);
    const userId = userIdParam(req.body?.userId);
    const result = await setFirmAssignee(prisma, firmRef, userId, req.user!.id);
    await auditReceivable(
      req,
      AuditAction.UPDATE,
      result.name ? `Firma sorumlusu: ${result.title} → ${result.name}` : `Firma sorumlusu kaldırıldı: ${result.title}`,
      firmRef,
    );
    res.status(200).json({ firm: firmFor(req, await getFirmDetail(prisma, firmRef)) });
  } catch (error) {
    next(error);
  }
});

/* ---------- İletişim kişileri ---------- */

receivableRouter.post("/firm/contacts", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const firmRef = firmRefParam(body.firmRef);
    await checkFirm(req, firmRef);
    const firm = await addContact(
      prisma,
      { firmRef, name: body.name, mobile: body.mobile, email: body.email, note: body.note, isPrimary: body.isPrimary },
      req.user!.id,
    );
    await auditReceivable(req, AuditAction.CREATE, `İletişim kişisi eklendi: ${(await firmForAudit(firmRef))?.title ?? firmRef}`, firmRef);
    res.status(201).json({ firm: firmFor(req, firm) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.put("/contacts/:id", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("İletişim kişisi bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
    const firmRef = await contactFirmRef(prisma, id);
    await checkFirm(req, firmRef);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const firm = await updateContact(
      prisma,
      id,
      { name: body.name, mobile: body.mobile, email: body.email, note: body.note, isPrimary: body.isPrimary },
      req.user!.id,
    );
    await auditReceivable(req, AuditAction.UPDATE, `İletişim kişisi güncellendi: ${(await firmForAudit(firmRef))?.title ?? firmRef}`, firmRef);
    res.status(200).json({ firm: firmFor(req, firm) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.delete("/contacts/:id", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("İletişim kişisi bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
    const firmRef = await contactFirmRef(prisma, id);
    await checkFirm(req, firmRef);
    const firm = await deleteContact(prisma, id, req.user!.id);
    await auditReceivable(req, AuditAction.DELETE, `İletişim kişisi silindi: ${(await firmForAudit(firmRef))?.title ?? firmRef}`, firmRef);
    res.status(200).json({ firm: firmFor(req, firm) });
  } catch (error) {
    next(error);
  }
});

// Firma kaydındaki kişiyi silme: talep açılır, "Firma kişisi silme onayı" yetkilisi onaylayınca silinir
receivableRouter.post("/registry-contacts/:id/delete-request", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("Kişi bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
    const firmRef = firmRefParam(req.body?.firmRef);
    await checkFirm(req, firmRef);
    const result = await requestContactDelete(prisma, { contactId: id, firmRef, reason: req.body?.reason }, req.user!.id);
    await auditReceivable(req, AuditAction.CREATE, `Firma kişisi silme talebi: ${(await firmForAudit(firmRef))?.title ?? firmRef}`, firmRef);
    res.status(201).json({ firm: firmFor(req, result.firm), approverCount: result.approverCount });
  } catch (error) {
    next(error);
  }
});

receivableRouter.get("/contact-delete-requests", requirePermission(CONTACT_DELETE_APPROVE), async (req, res, next) => {
  try {
    const status = req.query.durum === "sonuc" ? "DONE" : "PENDING";
    res.status(200).json({ requests: await listContactDeleteRequests(prisma, status) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.get("/contact-delete-requests/count", requirePermission(CONTACT_DELETE_APPROVE), async (_req, res, next) => {
  try {
    res.status(200).json({ pending: await countPendingContactDeletes(prisma) });
  } catch (error) {
    next(error);
  }
});

for (const [path, approve] of [["approve", true], ["reject", false]] as const) {
  receivableRouter.post(`/contact-delete-requests/:id/${path}`, requirePermission(CONTACT_DELETE_APPROVE), async (req, res, next) => {
    try {
      const id = positiveInt(req.params.id);
      if (!id) throw new AppError("Silme talebi bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
      const result = await decideContactDelete(prisma, id, approve, req.body?.note, req.user!.id);
      await auditReceivable(
        req,
        approve ? AuditAction.DELETE : AuditAction.UPDATE,
        `Firma kişisi silme talebi ${approve ? "onaylandı, kişi silindi" : "reddedildi"}: ${result.contactName} · ${result.firmTitle ?? result.firmRef}`,
        result.firmRef,
      );
      res.status(200).json({ status: result.status });
    } catch (error) {
      next(error);
    }
  });
}

receivableRouter.post("/firm/contacts/excel", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const firmRef = firmRefParam(req.body?.firmRef);
    await checkFirm(req, firmRef);
    const firm = await useExcelNumber(prisma, firmRef, req.user!.id);
    await auditReceivable(req, AuditAction.UPDATE, `Mesaj Excel'deki numaraya gidecek: ${(await firmForAudit(firmRef))?.title ?? firmRef}`, firmRef);
    res.status(200).json({ firm: firmFor(req, firm) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.put("/firms/collector", requirePermission("receivables:view-all"), async (req, res, next) => {
  try {
    const firmRefs = Array.isArray(req.body?.firmRefs)
      ? (req.body.firmRefs as unknown[]).filter((r): r is string => typeof r === "string")
      : [];
    const collector = typeof req.body?.collector === "string" && req.body.collector.trim() ? req.body.collector : null;
    const moved = await moveFirmsCollector(prisma, firmRefs, collector, req.user!.id);
    await auditReceivable(
      req,
      AuditAction.UPDATE,
      collector
        ? `${moved} firma Tahsilat takibi "${collector.trim()}" değerine taşındı`
        : `${moved} firmanın Tahsilat takibi DİA'daki değere döndü`,
    );
    res.status(200).json({ moved });
  } catch (error) {
    next(error);
  }
});

/* ---------- Firma notları ---------- */

receivableRouter.post("/firm/notes", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const firmRef = firmRefParam(req.body?.firmRef);
    await checkFirm(req, firmRef);
    const firm = await addNote(prisma, firmRef, req.body?.text, req.user!.id);
    // KVKK: not metni işlem kaydına yazılmaz
    await auditReceivable(req, AuditAction.CREATE, `Firmaya not yazıldı: ${(await firmForAudit(firmRef))?.title ?? firmRef}`, firmRef);
    res.status(201).json({ firm: firmFor(req, firm) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.put("/notes/:id", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("Not bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
    const firmRef = await noteFirmRef(prisma, id);
    await checkFirm(req, firmRef);
    const firm = await updateNote(prisma, id, req.body?.text, req.user!.id);
    await auditReceivable(req, AuditAction.UPDATE, `Firma notu düzeltildi: ${(await firmForAudit(firmRef))?.title ?? firmRef}`, firmRef);
    res.status(200).json({ firm: firmFor(req, firm) });
  } catch (error) {
    next(error);
  }
});

receivableRouter.delete("/notes/:id", requirePermission("receivables:view"), async (req, res, next) => {
  try {
    const id = positiveInt(req.params.id);
    if (!id) throw new AppError("Not bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
    const firmRef = await noteFirmRef(prisma, id);
    await checkFirm(req, firmRef);
    const firm = await deleteNote(prisma, id, req.user!);
    await auditReceivable(req, AuditAction.DELETE, `Firma notu silindi: ${(await firmForAudit(firmRef))?.title ?? firmRef}`, firmRef);
    res.status(200).json({ firm: firmFor(req, firm) });
  } catch (error) {
    next(error);
  }
});
