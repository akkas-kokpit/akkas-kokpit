
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { AppError } from "../errors/app-error.js";
import { PdksService } from "../services/pdks.service.js";
import {
  canViewLateAlerts,
  countUnseenLateAlerts,
  listLateAlerts,
  listLateArrivals,
  markLateAlertsSeen,
} from "../services/pdks-late-alerts.js";

// Giriş yapan kullanıcının ID bilgisini al
function requireUserId(req: Request): number {
  const userId = req.user?.id;

  if (typeof userId !== "number") {
    throw new AppError("Oturum bulunamadı.", {
      statusCode: 401,
      code: "UNAUTHORIZED",
    });
  }

  return userId;
}

// Geç kalma uyarılarını yalnızca "pdks:late-alerts" izni olanlar görür
function requireLateAlertsPermission(req: Request): void {
  if (!canViewLateAlerts(req.user!)) {
    throw new AppError("Geç kalma uyarılarını görme yetkiniz yok.", {
      statusCode: 403,
      code: "FORBIDDEN",
    });
  }
}

export class PdksController {
  constructor(
    private readonly pdksService: PdksService,
  ) {}

  // ==========================================
  // PERSONEL PDKS İŞLEMLERİ
  // ==========================================

  getOvertime = async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ data: await this.pdksService.getOvertime(requireUserId(req)) });
    } catch (error) {
      next(error);
    }
  };

  getOvertimeRequests = async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ data: { mine: null, pending: await this.pdksService.listOvertimeRequests(requireUserId(req)) } });
    } catch (error) {
      next(error);
    }
  };

  requestOvertime = async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(201).json({ data: await this.pdksService.requestOvertime(requireUserId(req), req.body?.reason) });
    } catch (error) {
      next(error);
    }
  };

  decideOvertime = async (req: Request, res: Response, next: NextFunction) => {
    try {
      await this.pdksService.decideOvertime(requireUserId(req), Number(req.params.id), req.body?.approved);
      res.json({ data: null });
    } catch (error) {
      next(error);
    }
  };

  startOvertime = async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(201).json({ data: await this.pdksService.startOvertime(requireUserId(req), req.body) });
    } catch (error) {
      next(error);
    }
  };

  scanQr = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const data = await this.pdksService.scanQr(requireUserId(req), req.body);
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };


  // Mesai başlat
  clockIn = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.pdksService.clockIn(
        requireUserId(req),
        req.body,
      );

      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  };

  recordPresence = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const data = await this.pdksService.recordPresence(requireUserId(req), req.body);
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  // Molaya çık
  startBreak = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.pdksService.startBreak(
        requireUserId(req),
      );

      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  };

  // Moladan dön
  endBreak = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.pdksService.endBreak(
        requireUserId(req),
      );

      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  };

  // Mesai bitir
  clockOut = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.pdksService.clockOut(
        requireUserId(req),
        req.body,
      );

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };

  // Günlük çalışma ve mola özeti
  getToday = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const date =
        typeof req.query.date === "string"
          ? req.query.date
          : undefined;

      const result = await this.pdksService.getToday(
        requireUserId(req),
        date,
      );

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };

  // Geçmiş mesai kayıtları
  getHistory = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const page = Number(req.query.page ?? 1);
      const limit = Number(req.query.limit ?? 30);

      const result = await this.pdksService.getHistory(
        requireUserId(req),
        page,
        limit,
      );

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };

  // ==========================================
  // PDKS ADMIN İŞLEMLERİ
  // ==========================================

  // Admin: Personellerin günlük mesai durumları
  // Geç Kalma Uyarıları ("pdks:late-alerts" izni olanlar)
  lateAlertsAccess = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      requireUserId(req);
      res.status(200).json({ canView: canViewLateAlerts(req.user!) });
    } catch (error) {
      next(error);
    }
  };

  lateAlertsUnseenCount = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = requireUserId(req);
      // İzni olmayanlarda rozet hiç çıkmasın
      const count = canViewLateAlerts(req.user!) ? await countUnseenLateAlerts(userId) : 0;
      res.status(200).json({ count });
    } catch (error) {
      next(error);
    }
  };

  // Seçilen aralıkta geç kalan herkes (Geç Kalma Uyarıları sayfası)
  lateArrivals = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      requireUserId(req);
      requireLateAlertsPermission(req);
      const from = typeof req.query.from === "string" ? req.query.from : "";
      const to = typeof req.query.to === "string" ? req.query.to : "";
      try {
        res.status(200).json({ data: await listLateArrivals(from, to) });
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 400) {
          throw new AppError((error as Error).message, { statusCode: 400, code: "INVALID_RANGE" });
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  };

  lateAlerts = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = requireUserId(req);
      requireLateAlertsPermission(req);
      res.status(200).json({ data: await listLateAlerts(userId) });
    } catch (error) {
      next(error);
    }
  };

  markLateAlertsSeen = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = requireUserId(req);
      requireLateAlertsPermission(req);
      await markLateAlertsSeen(userId);
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };

  // Mesai Takvimi: kapsamdaki personelin ay boyunca gün gün durumu
  getAdminCalendar = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const scope = await this.pdksService.getAdminScope(req.user!);
      const month = typeof req.query.month === "string" ? req.query.month : undefined;
      res.status(200).json({ data: await this.pdksService.getAdminCalendar(month, scope) });
    } catch (error) {
      next(error);
    }
  };

  getAdminEmployeeMonth = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const rawUserId = req.params.userId;
      const userId = Number(rawUserId);
      if (typeof rawUserId !== "string" || !/^[1-9]\d*$/.test(rawUserId) ||
          !Number.isSafeInteger(userId) || userId > 2_147_483_647) {
        throw new AppError("Geçersiz personel numarası.", {
          statusCode: 400,
          code: "INVALID_EMPLOYEE_ID",
        });
      }
      await this.pdksService.assertInAdminScope(req.user!, userId);
      const month = typeof req.query.month === "string" ? req.query.month : undefined;
      const result = await this.pdksService.getMonth(userId, month);

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };

  getAdminEmployeeToday = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const rawUserId = req.params.userId;
      const userId = Number(rawUserId);
      if (typeof rawUserId !== "string" || !/^[1-9]\d*$/.test(rawUserId) ||
          !Number.isSafeInteger(userId) || userId > 2_147_483_647) {
        throw new AppError("Geçersiz personel numarası.", {
          statusCode: 400,
          code: "INVALID_EMPLOYEE_ID",
        });
      }
      await this.pdksService.assertInAdminScope(req.user!, userId);
      const date = typeof req.query.date === "string" ? req.query.date : undefined;
      const result = await this.pdksService.getToday(userId, date);

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };

  getAdminEmployees = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const date =
        typeof req.query.date === "string"
          ? req.query.date
          : undefined;

      const scope = await this.pdksService.getAdminScope(req.user!);
      const result =
        await this.pdksService.getAdminEmployees(date, scope);

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}
