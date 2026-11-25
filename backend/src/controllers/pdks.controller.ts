
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { AppError } from "../errors/app-error.js";
import { PdksService } from "../services/pdks.service.js";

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

export class PdksController {
  constructor(
    private readonly pdksService: PdksService,
  ) {}

  // ==========================================
  // PERSONEL PDKS İŞLEMLERİ
  // ==========================================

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

      const result =
        await this.pdksService.getAdminEmployees(date);

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}
