import type { NextFunction, Request, Response } from "express";

import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import type { CheckupService } from "../services/checkup.service.js";
import type { CheckupInput } from "../types/checkup.js";
import { auditFor, auditSafe } from "../utils/audit-request.js";
import { checkupChanges } from "../utils/checkup-audit.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type CheckupParams = { id: string };

/** İşlem kaydı (AuditLog): kayıt yazılamazsa kullanıcının işlemi bozulmaz */
const log = auditFor(AuditModule.CHECKUP);

export class CheckupController {
  constructor(private readonly checkupService: CheckupService) {}

  list = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const checkups = await this.checkupService.list();
      res.status(HTTP_STATUS.OK).json({ checkups });
    } catch (error) {
      next(error);
    }
  };

  listDetails = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const checkups = await this.checkupService.listDetails();
      res.status(HTTP_STATUS.OK).json({ checkups });
    } catch (error) {
      next(error);
    }
  };

  get = async (
    req: Request<CheckupParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const checkup = await this.checkupService.get(
        Number(req.params.id),
      );
      res.status(HTTP_STATUS.OK).json({ checkup });
    } catch (error) {
      next(error);
    }
  };

  create = async (
    req: Request<Record<string, never>, unknown, CheckupInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const checkup = await this.checkupService.create(
        req.body,
        req.user!.id,
        req.user!.permissions,
      );
      await log(req, AuditAction.CREATE, checkup.id, `Check-Up kaydı oluşturuldu: ${checkup.companyName}`);
      res.status(HTTP_STATUS.CREATED).json({ checkup });
    } catch (error) {
      next(error);
    }
  };

  update = async (
    req: Request<CheckupParams, unknown, CheckupInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const before = await auditSafe(() => this.checkupService.get(Number(req.params.id)));
      const checkup = await this.checkupService.update(
        Number(req.params.id),
        req.body,
        req.user!.id,
        req.user!.permissions,
      );
      await log(req, AuditAction.UPDATE, checkup.id, () => {
        const changes = before && checkupChanges(before, checkup);
        return changes ? `Check-Up kaydı güncellendi: ${checkup.companyName} — ${changes}` : null;
      });
      res.status(HTTP_STATUS.OK).json({ checkup });
    } catch (error) {
      next(error);
    }
  };

  remove = async (
    req: Request<CheckupParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const id = Number(req.params.id);
      const before = await auditSafe(() => this.checkupService.get(id));
      await this.checkupService.remove(id);
      await log(req, AuditAction.DELETE, id, `Check-Up kaydı silindi: ${before?.companyName ?? `#${id}`}`);
      res.status(HTTP_STATUS.OK).json({ success: true });
    } catch (error) {
      next(error);
    }
  };
}
