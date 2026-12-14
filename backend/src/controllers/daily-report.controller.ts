import type { NextFunction, Request, Response } from "express";

import { AppError } from "../errors/app-error.js";
import type { DailyReportService } from "../services/daily-report.service.js";
import type { SaveReportInput } from "../types/daily-report.js";
import type {
  AttendanceDecisionInput,
  LeaveInput,
  LeaveOpeningInput,
  LeaveRequestInput,
} from "../types/my-teams.js";
import { auditLogService } from "../services/audit-log.service.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { buildLeaveExcel } from "../utils/leave-excel.js";
import { downloadImageFromUrl } from "../utils/remote-image.js";

function requireUserId(req: Request): number {
  const userId = req.user?.id;

  if (!userId) {
    throw new Error("Authenticated user information is missing.");
  }

  return userId;
}

function requireRoleName(req: Request): string {
  const role = req.user?.role;

  if (!role) {
    throw new Error("Authenticated user information is missing.");
  }

  return role;
}

/** İzinlerde son onayı verebilme izni (Erkan Bey, Onur Bey...) */
const LEAVE_FINAL_APPROVE = "leaves:approve";

/** "X izinli" bildirimi: ?scope=team yönetici, diğer her şey İK */
function leaveInfoScope(req: Request): "all" | "team" {
  return req.query.scope === "team" ? "team" : "all";
}

/**
 * İzin işlemlerinde kullanılan rol: "Tüm izinleri gör" (İK) izni olan kişi
 * izinlerde Admin gibi görür (herkesin izinleri). Onay yetkisi bundan ayrı:
 * "leaves:final-approve" serviste kontrol edilir.
 */
function leaveRoleName(req: Request): string {
  const permissions: readonly string[] = req.user?.permissions ?? [];
  if (permissions.includes(LEAVE_FINAL_APPROVE)) return "ADMIN";
  return requireRoleName(req);
}

/** "Gelen raporlar" izni (rolden ya da kişiye özel) */
function hasInboxPermission(req: Request): boolean {
  return req.user?.permissions.includes("work-reports:view") ?? false;
}

export class DailyReportController {
  constructor(private readonly dailyReportService: DailyReportService) { }

  getMyDay = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const date =
        typeof req.query.date === "string" ? req.query.date : undefined;
      const draftId =
        typeof req.query.draftId === "string" && req.query.draftId
          ? Number(req.query.draftId)
          : undefined;
      const result = await this.dailyReportService.getMyDay(
        requireUserId(req),
        date,
        { draftId, fresh: req.query.fresh === "1" },
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  getRecipientOptions = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const people = await this.dailyReportService.getRecipientOptions(
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ people });
    } catch (error) {
      next(error);
    }
  };

  getRecent = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const reports = await this.dailyReportService.getRecent(
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ reports });
    } catch (error) {
      next(error);
    }
  };

  /** Raporlarımda ara: GET /daily-reports/me/search?q=compro */
  searchMine = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const query = typeof req.query.q === "string" ? req.query.q : "";
      const result = await this.dailyReportService.searchMine(
        requireUserId(req),
        query,
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  saveDraft = async (
    req: Request<Record<string, never>, unknown, SaveReportInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.dailyReportService.saveDraft(
        requireUserId(req),
        req.body,
      );

      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  /** Taslağı sil (mail gibi: taslak silinene kadar kalır) */
  deleteDraft = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.dailyReportService.deleteDraft(
        requireUserId(req),
        Number(req.query.id),
      );

      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  /** Silinenler listesi */
  getTrash = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const reports = await this.dailyReportService.getTrash(
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ reports });
    } catch (error) {
      next(error);
    }
  };

  /** Silinen taslağı geri al */
  restoreDraft = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const restored = await this.dailyReportService.restoreDraft(
        requireUserId(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.OK).json(restored);
    } catch (error) {
      next(error);
    }
  };

  /** Silinen taslağı kalıcı sil */
  purgeDraft = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.dailyReportService.purgeDraft(
        requireUserId(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  submit = async (
    req: Request<Record<string, never>, unknown, SaveReportInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.dailyReportService.submit(
        requireUserId(req),
        req.body,
      );

      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  // ---------- Gelen raporlar ----------

  getInbox = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const date =
        typeof req.query.date === "string" ? req.query.date : undefined;
      const result = await this.dailyReportService.getInbox(
        requireUserId(req),
        requireRoleName(req),
        date,
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  /** Önceki günlerin raporları: ?before=YYYY-AA-GG&authorId= */
  getInboxHistory = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const text = (value: unknown) =>
        typeof value === "string" ? value : undefined;
      const positive = (value: unknown) => {
        const number = Number(text(value));
        return Number.isInteger(number) && number > 0 ? number : undefined;
      };

      const result = await this.dailyReportService.getInboxHistory(
        requireUserId(req),
        requireRoleName(req),
        {
          before: text(req.query.before),
          authorId: positive(req.query.authorId),
        },
      );

      res.status(HTTP_STATUS.OK).json(result);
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
      const report = await this.dailyReportService.markRead(
        requireUserId(req),
        requireRoleName(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.OK).json({ report });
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
      const count = await this.dailyReportService.getUnreadCount(
        requireUserId(req),
        requireRoleName(req),
      );

      res.status(HTTP_STATUS.OK).json({ count });
    } catch (error) {
      next(error);
    }
  };

  /**
   * Gelen raporlar sayfalarının koruması: izni olan ya da
   * kendisine en az bir rapor gönderilmiş olan kişi geçer.
   */
  requireInboxAccess = async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const canView = await this.dailyReportService.canViewInbox(
        requireUserId(req),
        hasInboxPermission(req),
      );

      if (!canView) {
        throw new AppError("Bu işlem için yetkiniz bulunmuyor.", {
          statusCode: HTTP_STATUS.FORBIDDEN,
          code: "FORBIDDEN",
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };

  /** Menü için: "Gelen raporlar" bu kişide görünsün mü? */
  getInboxAccess = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const canView = await this.dailyReportService.canViewInbox(
        requireUserId(req),
        hasInboxPermission(req),
      );

      res.status(HTTP_STATUS.OK).json({ canView });
    } catch (error) {
      next(error);
    }
  };

  // ---------- Ekibim ----------

  getMyTeams = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const date =
        typeof req.query.date === "string" ? req.query.date : undefined;
      const result = await this.dailyReportService.getMyTeams(
        requireUserId(req),
        requireRoleName(req),
        date,
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  /** Rapor takvimi: GET /daily-reports/calendar?from=&to= */
  getReportCalendar = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.dailyReportService.getReportCalendar(
        requireUserId(req),
        requireRoleName(req),
        String(req.query.from),
        String(req.query.to),
        req.user?.permissions.includes("report-calendar:view-all") ?? false,
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  listLeaves = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.dailyReportService.listLeaves(
        requireUserId(req),
        leaveRoleName(req),
        String(req.query.from),
        String(req.query.to),
        req.query.scope === "team" ? "team" : "all",
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  createLeave = async (
    req: Request<Record<string, never>, unknown, LeaveInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const leave = await this.dailyReportService.createLeave(
        requireUserId(req),
        leaveRoleName(req),
        req.body,
      );

      res.status(HTTP_STATUS.OK).json({ leave });
    } catch (error) {
      next(error);
    }
  };

  requestLeave = async (
    req: Request<Record<string, never>, unknown, LeaveRequestInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const leave = await this.dailyReportService.requestLeave(
        requireUserId(req),
        req.body,
      );

      res.status(HTTP_STATUS.OK).json({ leave });
    } catch (error) {
      next(error);
    }
  };

  decideLeave = async (
    req: Request<{ id: string }, unknown, { approve: boolean; note?: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.dailyReportService.decideLeave(
        requireUserId(req),
        leaveRoleName(req),
        Number(req.params.id),
        req.body.approve === true,
        req.body.note,
      );

      res.status(HTTP_STATUS.OK).json({ ok: true });
    } catch (error) {
      next(error);
    }
  };

  cancelOwnLeave = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.dailyReportService.cancelOwnLeave(
        requireUserId(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.OK).json({ ok: true });
    } catch (error) {
      next(error);
    }
  };

  getMyLeaves = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.dailyReportService.getMyLeaves(
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  /** İzinli günde PDKS kaydı: izin geçerli ya da çalıştı */
  resolveAttendance = async (
    req: Request<{ id: string }, unknown, AttendanceDecisionInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.dailyReportService.resolveAttendance(
        requireUserId(req),
        leaveRoleName(req),
        Number(req.params.id),
        req.body,
      );
      res.status(HTTP_STATUS.OK).json({ ok: true });
    } catch (error) {
      next(error);
    }
  };

  /** İzin durumu raporu (.xlsx): Admin herkes, yönetici ekibi */
  downloadLeaveReport = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      // Mazeret sütunları kişi kartındaki gibi yalnızca hassas bilgi yetkisi olana
      const includeExcuses =
        req.user?.permissions.includes("people:profile:sensitive") ?? false;
      const { today, rows } = await this.dailyReportService.getLeaveReport(
        requireUserId(req),
        leaveRoleName(req),
        includeExcuses,
      );
      const buffer = await buildLeaveExcel(rows, today, includeExcuses);
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      res.setHeader("Content-Disposition", `attachment; filename="izin-durumu-${today}.xlsx"`);
      res.setHeader("Cache-Control", "no-store");
      res.status(HTTP_STATUS.OK).send(buffer);
    } catch (error) {
      next(error);
    }
  };

  /** Kişi kartı › İzinler */
  getPersonLeaves = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.dailyReportService.getPersonLeaves(
        requireUserId(req),
        Number(req.params.id),
      );
      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  /** Kişi kartı › İzinler: Excel'den devir */
  setLeaveOpening = async (
    req: Request<{ id: string }, unknown, LeaveOpeningInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = requireUserId(req);
      const userId = Number(req.params.id);
      const balance = await this.dailyReportService.setLeaveOpening(
        actorId,
        userId,
        req.body,
      );

      try {
        await auditLogService.create({
          userId: actorId,
          action: AuditAction.UPDATE,
          module: AuditModule.PERSONNEL,
          entityId: userId,
          details:
            req.body.days === null
              ? "İzinler: yıllık izin devri kaldırıldı"
              : `İzinler: yıllık izin devri ${req.body.days} gün (${req.body.date})`,
          ipAddress: req.ip,
        });
      } catch (error) {
        console.error("İzin devri audit log kaydedilemedi:", error);
      }

      res.status(HTTP_STATUS.OK).json({ balance });
    } catch (error) {
      next(error);
    }
  };

  uploadLeaveAttachment = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.dailyReportService.addLeaveAttachment(
        requireUserId(req),
        leaveRoleName(req),
        Number(req.params.id),
        req.file as Express.Multer.File,
      );

      res.status(HTTP_STATUS.OK).json({ ok: true });
    } catch (error) {
      next(error);
    }
  };

  deleteLeaveAttachment = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.dailyReportService.deleteLeaveAttachment(
        requireUserId(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.OK).json({ ok: true });
    } catch (error) {
      next(error);
    }
  };

  downloadLeaveAttachment = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const file = await this.dailyReportService.getLeaveAttachmentFile(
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

  getLeaveHolidays = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      res.status(HTTP_STATUS.OK).json(this.dailyReportService.getHolidays());
    } catch (error) {
      next(error);
    }
  };

  getUnseenLeaveDecisionCount = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const count = await this.dailyReportService.getUnseenLeaveDecisionCount(
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ count });
    } catch (error) {
      next(error);
    }
  };

  /** Zil: görülmemiş yeni onaylı izin sayısı ("X izinli"; İK ya da yönetici) */
  getLeaveInfoCount = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const count = await this.dailyReportService.getLeaveInfoCount(
        requireUserId(req),
        leaveRoleName(req),
        leaveInfoScope(req),
      );
      res.status(HTTP_STATUS.OK).json({ count });
    } catch (error) {
      next(error);
    }
  };

  /** Bildirimler sayfası: görülmemiş yeni onaylı izinler */
  getLeaveInfo = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const leaves = await this.dailyReportService.getLeaveInfo(
        requireUserId(req),
        leaveRoleName(req),
        leaveInfoScope(req),
      );
      res.status(HTTP_STATUS.OK).json({ leaves });
    } catch (error) {
      next(error);
    }
  };

  /** Tüm İzinler / İzin Talepleri açıldı: "X izinli" bildirimleri görüldü */
  markLeaveInfoSeen = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.dailyReportService.markLeaveInfoSeen(
        requireUserId(req),
        leaveRoleName(req),
        leaveInfoScope(req),
      );
      res.status(HTTP_STATUS.OK).json({ ok: true });
    } catch (error) {
      next(error);
    }
  };

  getPendingLeaveCount = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const count = await this.dailyReportService.getPendingLeaveCount(
        requireUserId(req),
        leaveRoleName(req),
      );

      res.status(HTTP_STATUS.OK).json({ count });
    } catch (error) {
      next(error);
    }
  };

  deleteLeave = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.dailyReportService.deleteLeave(
        requireUserId(req),
        leaveRoleName(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.OK).json({ ok: true });
    } catch (error) {
      next(error);
    }
  };

  // ---------- Cevaplar ----------

  getComments = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const comments = await this.dailyReportService.getComments(
        requireUserId(req),
        requireRoleName(req),
        Number(req.params.id),
      );
      const admins = await this.dailyReportService.getAdmins();

      res.status(HTTP_STATUS.OK).json({ comments, admins });
    } catch (error) {
      next(error);
    }
  };

  addComment = async (
    req: Request<
      { id: string },
      unknown,
      { body: string; toUserId: number; hiddenFromIds?: number[] }
    >,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const comments = await this.dailyReportService.addComment(
        requireUserId(req),
        requireRoleName(req),
        Number(req.params.id),
        typeof req.body?.body === "string" ? req.body.body : "",
        Number(req.body?.toUserId),
        Array.isArray(req.body?.hiddenFromIds) ? req.body.hiddenFromIds : [],
      );
      const admins = await this.dailyReportService.getAdmins();

      res.status(HTTP_STATUS.OK).json({ comments, admins });
    } catch (error) {
      next(error);
    }
  };

  getUnreadReplies = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.dailyReportService.getUnreadReplies(
        requireUserId(req),
        requireRoleName(req),
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  // ---------- Dosya ekleri ----------

  uploadAttachment = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const reportDate =
        typeof req.body?.reportDate === "string"
          ? req.body.reportDate
          : undefined;
      const rawDraftId = Number(req.body?.draftId);
      const draftId =
        Number.isInteger(rawDraftId) && rawDraftId > 0 ? rawDraftId : undefined;
      const report = await this.dailyReportService.addAttachment(
        requireUserId(req),
        reportDate,
        req.file as Express.Multer.File,
        draftId,
      );

      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  /** Yapıştırılan resim linki: resim indirilir, dosya olarak eklenir */
  attachFromUrl = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { url, reportDate, draftId } = req.body as {
        url: string;
        reportDate: string;
        draftId?: number | null;
      };
      const image = await downloadImageFromUrl(url);
      const report = await this.dailyReportService.addAttachment(
        requireUserId(req),
        reportDate,
        {
          originalname: image.originalname,
          filename: image.filename,
          size: image.size,
        } as Express.Multer.File,
        draftId ?? undefined,
      );

      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  deleteAttachment = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.dailyReportService.deleteAttachment(
        requireUserId(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  /** Dosyayı açar: PDF ve görseller tarayıcıda gösterilir, diğerleri indirilir. */
  downloadAttachment = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const file = await this.dailyReportService.getAttachmentFile(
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