import type { NextFunction, Request, Response } from "express";

import { prisma } from "../config/env.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import type {
  CheckupReportService,
  ReportDownload,
} from "../services/checkup-report.service.js";
import { auditFor } from "../utils/audit-request.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type CheckupParams = { id: string };
type FileParams = { id: string; fileId: string };

const log = auditFor(AuditModule.CHECKUP);

/** Rapor işlemi, firmanın Check-Up kaydına yazılır */
function logReport(req: Request<CheckupParams, unknown, unknown>, event: string): Promise<void> {
  const id = Number(req.params.id);
  return log(req as unknown as Request, AuditAction.UPDATE, id, async () => {
    const checkup = await prisma.checkup.findUnique({ where: { id }, select: { companyName: true } });
    return `${event}: ${checkup?.companyName ?? `#${id}`}`;
  });
}

function sendDownload(
  res: Response,
  next: NextFunction,
  file: ReportDownload,
): void {
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  // Frontend farklı adresteyse (yerelde 3000 → 4001) dosya adını okuyabilsin
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
  );

  res.sendFile(file.path, (error) => {
    if (error && !res.headersSent) next(error);
  });
}

export class CheckupReportController {
  constructor(private readonly reportService: CheckupReportService) {}

  state = async (
    req: Request<CheckupParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.getState(Number(req.params.id));
      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  downloadDraft = async (
    req: Request<CheckupParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const draft = await this.reportService.buildDraft(Number(req.params.id));
      res.setHeader("Content-Type", draft.mimeType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      // Frontend farklı adresteyse (yerelde 3000 → 4001) başlıkları okuyabilsin
      res.setHeader(
        "Access-Control-Expose-Headers",
        "Content-Disposition, X-Brand-Section",
      );
      // Önceki sürümün marka bölümü taşındı mı (ekranda bilgi vermek için)
      res.setHeader("X-Brand-Section", draft.brandSection);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(draft.fileName)}`,
      );
      res.status(HTTP_STATUS.OK).send(draft.buffer);
    } catch (error) {
      next(error);
    }
  };

  upload = async (
    req: Request<CheckupParams, unknown, { force?: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.upload(
        Number(req.params.id),
        req.file as Express.Multer.File,
        req.body?.force === "true",
        req.user!.id,
      );
      await logReport(req, "Check-Up raporu yüklendi");
      res.status(HTTP_STATUS.CREATED).json({ report });
    } catch (error) {
      next(error);
    }
  };

  approve = async (
    req: Request<CheckupParams, unknown, { fileId: number }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.approve(
        Number(req.params.id),
        req.body.fileId,
        req.user!.id,
      );
      await logReport(req, "Check-Up raporu onaylandı");
      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  downloadWord = async (
    req: Request<FileParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const file = await this.reportService.getWordFile(
        Number(req.params.id),
        Number(req.params.fileId),
      );
      sendDownload(res, next, file);
    } catch (error) {
      next(error);
    }
  };

  uploadLogo = async (
    req: Request<CheckupParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.uploadCoverLogo(
        Number(req.params.id),
        req.file as Express.Multer.File,
      );
      await logReport(req, "Check-Up rapor logosu yüklendi");
      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  removeLogo = async (
    req: Request<CheckupParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.removeCoverLogo(Number(req.params.id));
      await logReport(req, "Check-Up rapor logosu kaldırıldı");
      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  downloadLogo = async (
    req: Request<CheckupParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const file = await this.reportService.getCoverLogoFile(Number(req.params.id));
      sendDownload(res, next, file);
    } catch (error) {
      next(error);
    }
  };

  downloadPdf = async (
    req: Request<CheckupParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const file = await this.reportService.getApprovedPdf(Number(req.params.id));
      sendDownload(res, next, file);
    } catch (error) {
      next(error);
    }
  };
}
