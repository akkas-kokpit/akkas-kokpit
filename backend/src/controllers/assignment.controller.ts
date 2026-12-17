import type { NextFunction, Request, Response } from "express";

import type { AssignmentService } from "../services/assignment.service.js";
import type {
  CancelAssignmentInput,
  CreateAssignmentInput,
  EndAssignmentInput,
  UpdateAssignmentInput,
  UpdateReturnHoldInput,
  CreateServiceHoldInput,
} from "../types/assignment.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { AppError } from "../errors/app-error.js";

type AssignmentParams = { id: string };

function actorIdOf(req: { user?: { id: number } }): number {
  const actorId = req.user?.id;

  if (!actorId) {
    throw new Error("Authenticated user information is missing.");
  }

  return actorId;
}

export class AssignmentController {
  constructor(private readonly assignmentService: AssignmentService) { }

  list = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const assignments = await this.assignmentService.list(
        String(req.query.from),
        String(req.query.to),
      );
      res.status(HTTP_STATUS.OK).json({ assignments });
    } catch (error) {
      next(error);
    }
  };

  getManagerNote = async (
    req: Request<AssignmentParams, unknown, unknown, { date: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const managerNote = await this.assignmentService.getManagerNote(
        Number(req.params.id),
        req.query.date,
      );

      res.status(HTTP_STATUS.OK).json({ managerNote });
    } catch (error) {
      next(error);
    }
  };

  create = async (
    req: Request<Record<string, never>, unknown, CreateAssignmentInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      // Talep üzerine atama ayrıca "gelen araç talepleri" yetkisi ister
      if (
        req.body.vehicleRequestId !== undefined &&
        !req.user?.permissions.includes("vehicle-requests:manage")
      ) {
        throw new AppError("Araç taleplerine atama yapma yetkiniz bulunmuyor.", {
          statusCode: HTTP_STATUS.FORBIDDEN,
          code: "FORBIDDEN",
        });
      }

      const result = await this.assignmentService.create(
        actorIdOf(req),
        req.body,
      );
      res.status(HTTP_STATUS.CREATED).json(result);
    } catch (error) {
      next(error);
    }
  };

  update = async (
    req: Request<AssignmentParams, unknown, UpdateAssignmentInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const assignment = await this.assignmentService.update(
        actorIdOf(req),
        Number(req.params.id),
        req.body,
      );
      res.status(HTTP_STATUS.OK).json({ assignment });
    } catch (error) {
      next(error);
    }
  };

  cancel = async (
    req: Request<AssignmentParams, unknown, CancelAssignmentInput | undefined>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const assignment = await this.assignmentService.cancel(
        actorIdOf(req),
        Number(req.params.id),
        req.body?.reason,
      );
      res.status(HTTP_STATUS.OK).json({ assignment });
    } catch (error) {
      next(error);
    }
  };

  end = async (
    req: Request<AssignmentParams, unknown, EndAssignmentInput | undefined>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = req.body;
      // "Geçici geri al": dönüş günü ve neden (yalnızca metin kabul edilir)
      const returnDate =
        typeof body?.returnDate === "string" ? body.returnDate : undefined;
      const reason =
        typeof body?.reason === "string" ? body.reason.slice(0, 200) : null;

      const assignment = await this.assignmentService.end(
        actorIdOf(req),
        Number(req.params.id),
        body?.mode,
        {
          returnDate,
          reason,
          vehicleUnavailable: body?.vehicleUnavailable === true,
        },
      );
      res.status(HTTP_STATUS.OK).json({ assignment });
    } catch (error) {
      next(error);
    }
  };

  /** "Şimdi sahibine döndür": bekleyen dönüş kaydını hemen başlatır */
  startNow = async (
    req: Request<AssignmentParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const assignment = await this.assignmentService.startNow(
        actorIdOf(req),
        Number(req.params.id),
      );
      res.status(HTTP_STATUS.OK).json({ assignment });
    } catch (error) {
      next(error);
    }
  };

  /** Bekleyen dönüş kaydı: dönüş günü, açıklama, "araç kullanılamaz" */
  updateReturnHold = async (
    req: Request<AssignmentParams, unknown, UpdateReturnHoldInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const assignment = await this.assignmentService.updateReturnHold(
        actorIdOf(req),
        Number(req.params.id),
        req.body ?? {},
      );
      res.status(HTTP_STATUS.OK).json({ assignment });
    } catch (error) {
      next(error);
    }
  };

  /** Seçili aralıktaki servis kayıtları (tamir, bakım) */
  listServiceHolds = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const serviceHolds = await this.assignmentService.listServiceHolds(
        String(req.query.from),
        String(req.query.to),
      );
      res.status(HTTP_STATUS.OK).json({ serviceHolds });
    } catch (error) {
      next(error);
    }
  };

  /** Aracı servise al */
  createServiceHold = async (
    req: Request<Record<string, never>, unknown, CreateServiceHoldInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const serviceHold = await this.assignmentService.createServiceHold(
        actorIdOf(req),
        req.body,
      );
      res.status(HTTP_STATUS.CREATED).json({ serviceHold });
    } catch (error) {
      next(error);
    }
  };

  /** "Servisten döndü" */
  endServiceHold = async (
    req: Request<AssignmentParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const serviceHold = await this.assignmentService.endServiceHold(
        actorIdOf(req),
        Number(req.params.id),
      );
      res.status(HTTP_STATUS.OK).json({ serviceHold });
    } catch (error) {
      next(error);
    }
  };

  remove = async (
    req: Request<AssignmentParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.assignmentService.remove(
        actorIdOf(req),
        Number(req.params.id),
      );
      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };
}