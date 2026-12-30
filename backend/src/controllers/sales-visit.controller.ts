import type { NextFunction, Request, Response } from "express";

import type { SalesVisitService } from "../services/sales-visit.service.js";
import type { SalesVisitInput } from "../types/sales-visit.js";
import { prisma } from "../config/env.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { auditDate, auditFieldChanges, writeAudit } from "../utils/audit.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type VisitParams = { id: string };
type SubmitDayInput = { date: string };

/** Kayıt geçmişinde gösterilen ziyaret alanları */
const VISIT_FIELD_LABELS = {
  firmName: "Firma",
  date: "Tarih",
  visitedAt: "Ziyaret saati",
  meetingType: "Görüşme şekli",
  address: "Adres",
  employeeCount: "Çalışan sayısı",
  contactName: "Görüşülen kişi",
  contactTitle: "Görevi",
  phone: "Telefon",
  email: "E-posta",
  services: "Hizmetler",
  otherService: "Diğer hizmet",
  potentialJobs: "Çıkabilecek işler",
  notes: "Notlar",
} as const;

/** KVKK: kişisel veri ya da serbest metin; değeri yazılmaz, yalnız "değişti" */
const VISIT_HIDDEN_FIELDS = [
  "address",
  "contactName",
  "contactTitle",
  "phone",
  "email",
  "otherService",
  "potentialJobs",
  "notes",
] as const;

function findVisitForAudit(id: number) {
  return prisma.salesVisit.findUnique({ where: { id } }).catch(() => null);
}

function requireUserId(req: Request): number {
  const userId = req.user?.id;

  if (!userId) {
    throw new Error("Authenticated user information is missing.");
  }

  return userId;
}

export class SalesVisitController {
  constructor(private readonly salesVisitService: SalesVisitService) { }

  getMyDay = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const date =
        typeof req.query.date === "string" ? req.query.date : undefined;

      const day = await this.salesVisitService.getMyDay(
        requireUserId(req),
        date,
      );

      res.status(HTTP_STATUS.OK).json({ day });
    } catch (error) {
      next(error);
    }
  };

  /** Kendi geçmiş görüşmeleri, en yeni üstte */
  getMyPastVisits = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { q, exclude, offset } = req.query;
      const result = await this.salesVisitService.getMyPastVisits(
        requireUserId(req),
        {
          query: typeof q === "string" ? q : undefined,
          excludeDate: typeof exclude === "string" ? exclude : undefined,
          offset: Number(offset ?? 0),
        },
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  /** Bildirim: gönderilmemiş ziyaret günleri */
  getUnsentDays = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const days = await this.salesVisitService.getUnsentDays(
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ days });
    } catch (error) {
      next(error);
    }
  };

  create = async (
    req: Request<Record<string, never>, unknown, SalesVisitInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = requireUserId(req);
      const visit = await this.salesVisitService.create(
        actorId,
        req.body,
        req.user!.permissions,
      );

      await writeAudit({
        userId: actorId,
        action: AuditAction.CREATE,
        module: AuditModule.SALES_VISIT,
        entityId: visit.id,
        details: `Müşteri ziyareti eklendi: ${visit.firmName} (${auditDate(visit.date)})`,
        ipAddress: req.ip,
      });

      res.status(HTTP_STATUS.CREATED).json({ visit });
    } catch (error) {
      next(error);
    }
  };

  update = async (
    req: Request<VisitParams, unknown, SalesVisitInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = requireUserId(req);
      const visitId = Number(req.params.id);
      const before = await findVisitForAudit(visitId);
      const visit = await this.salesVisitService.update(
        actorId,
        visitId,
        req.body,
        req.user!.permissions,
      );
      const after = await findVisitForAudit(visitId);

      const changes = auditFieldChanges(
        before,
        after,
        VISIT_FIELD_LABELS,
        VISIT_HIDDEN_FIELDS,
      );
      await writeAudit({
        userId: actorId,
        action: AuditAction.UPDATE,
        module: AuditModule.SALES_VISIT,
        entityId: visitId,
        details: `Müşteri ziyareti düzenlendi: ${visit.firmName} (${auditDate(visit.date)})${changes ? ` — ${changes}` : ""}`,
        ipAddress: req.ip,
      });

      res.status(HTTP_STATUS.OK).json({ visit });
    } catch (error) {
      next(error);
    }
  };

  remove = async (
    req: Request<VisitParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = requireUserId(req);
      const visitId = Number(req.params.id);
      const before = await findVisitForAudit(visitId);
      await this.salesVisitService.remove(actorId, visitId);

      await writeAudit({
        userId: actorId,
        action: AuditAction.DELETE,
        module: AuditModule.SALES_VISIT,
        entityId: visitId,
        details: before
          ? `Müşteri ziyareti silindi: ${before.firmName} (${auditDate(before.date)})`
          : `Müşteri ziyareti silindi: #${visitId}`,
        ipAddress: req.ip,
      });

      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  submitDay = async (
    req: Request<Record<string, never>, unknown, SubmitDayInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = requireUserId(req);
      const day = await this.salesVisitService.submitDay(actorId, req.body.date);

      await writeAudit({
        userId: actorId,
        action: AuditAction.UPDATE,
        module: AuditModule.SALES_VISIT,
        details: `Ziyaret günü kapatılıp gönderildi: ${auditDate(req.body.date)}`,
        ipAddress: req.ip,
      });

      res.status(HTTP_STATUS.OK).json({ day });
    } catch (error) {
      next(error);
    }
  };
  list = async (
    req: Request<
      Record<string, never>,
      unknown,
      unknown,
      { from: string; to: string }
    >,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const visits = await this.salesVisitService.list(
        req.query.from,
        req.query.to,
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ visits });
    } catch (error) {
      next(error);
    }
  };

  search = async (
    req: Request<Record<string, never>, unknown, unknown, { q: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const visits = await this.salesVisitService.search(
        req.query.q,
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ visits });
    } catch (error) {
      next(error);
    }
  };

  firmHistory = async (
    req: Request<Record<string, never>, unknown, unknown, { firmName: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const visits = await this.salesVisitService.firmHistory(
        req.query.firmName,
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ visits });
    } catch (error) {
      next(error);
    }
  };
  getTeamDay = async (
    req: Request<
      Record<string, never>,
      unknown,
      unknown,
      { date: string; from?: string; to?: string }
    >,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { date, from, to } = req.query;
      const team = await this.salesVisitService.getTeamDay(
        date,
        from && to ? { from, to } : undefined,
      );

      res.status(HTTP_STATUS.OK).json({ team });
    } catch (error) {
      next(error);
    }
  };
  getUnreadCount = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const count = await this.salesVisitService.getUnreadCount();

      res.status(HTTP_STATUS.OK).json({ count });
    } catch (error) {
      next(error);
    }
  };

  markRead = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.salesVisitService.markRead(Number(req.params.id));

      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  // ---------- Dosyalar (teklif vb.) ----------

  uploadAttachment = async (
    req: Request<VisitParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = requireUserId(req);
      const file = req.file as Express.Multer.File;
      const visit = await this.salesVisitService.addAttachment(
        actorId,
        Number(req.params.id),
        file,
      );

      await writeAudit({
        userId: actorId,
        action: AuditAction.CREATE,
        module: AuditModule.SALES_VISIT,
        entityId: visit.id,
        details: `Ziyarete dosya eklendi: ${file?.originalname ?? "-"} (${visit.firmName}, ${auditDate(visit.date)})`,
        ipAddress: req.ip,
      });

      res.status(HTTP_STATUS.OK).json({ visit });
    } catch (error) {
      next(error);
    }
  };

  deleteAttachment = async (
    req: Request<VisitParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = requireUserId(req);
      const attachmentId = Number(req.params.id);
      const attachment = await prisma.salesVisitAttachment
        .findUnique({ where: { id: attachmentId }, select: { fileName: true } })
        .catch(() => null);
      const visit = await this.salesVisitService.deleteAttachment(
        actorId,
        attachmentId,
      );

      await writeAudit({
        userId: actorId,
        action: AuditAction.DELETE,
        module: AuditModule.SALES_VISIT,
        entityId: visit.id,
        details: `Ziyaretten dosya silindi: ${attachment?.fileName ?? `#${attachmentId}`} (${visit.firmName}, ${auditDate(visit.date)})`,
        ipAddress: req.ip,
      });

      res.status(HTTP_STATUS.OK).json({ visit });
    } catch (error) {
      next(error);
    }
  };

  /** Dosyayı açar: PDF ve görseller tarayıcıda gösterilir, diğerleri indirilir. */
  downloadAttachment = async (
    req: Request<VisitParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const file = await this.salesVisitService.getAttachmentFile(
        Number(req.params.id),
        token,
      );

      res.setHeader("Content-Type", file.mimeType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader(
        "Content-Disposition",
        `${file.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      );

      res.sendFile(file.path, (error) => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  };
}

