import type { NextFunction, Request, Response } from "express";

import type { VehicleRequestService } from "../services/vehicle-request.service.js";
import type {
    CreateVehicleRequestInput,
    RejectVehicleRequestInput,
} from "../types/vehicle-request.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type RequestParams = { id: string };

function actorIdOf(req: { user?: { id: number } }): number {
    const actorId = req.user?.id;

    if (!actorId) {
        throw new Error("Authenticated user information is missing.");
    }

    return actorId;
}

export class VehicleRequestController {
    constructor(private readonly service: VehicleRequestService) { }

    /* ---------- Çalışan ---------- */

    listMine = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            const result = await this.service.listMine(actorIdOf(req));
            res.status(HTTP_STATUS.OK).json(result);
        } catch (error) {
            next(error);
        }
    };

    /** Menü rozeti: çalışanın görmediği sonuç sayısı */
    unseenCount = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            const count = await this.service.countUnseen(actorIdOf(req));
            res.status(HTTP_STATUS.OK).json({ count });
        } catch (error) {
            next(error);
        }
    };

    markSeen = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            await this.service.markSeen(actorIdOf(req));
            res.status(HTTP_STATUS.OK).json({ success: true });
        } catch (error) {
            next(error);
        }
    };

    create = async (
        req: Request<Record<string, never>, unknown, CreateVehicleRequestInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const request = await this.service.create(actorIdOf(req), req.body);
            res.status(HTTP_STATUS.CREATED).json({ request });
        } catch (error) {
            next(error);
        }
    };

    cancel = async (req: Request<RequestParams>, res: Response, next: NextFunction): Promise<void> => {
        try {
            const request = await this.service.cancel(actorIdOf(req), Number(req.params.id));
            res.status(HTTP_STATUS.OK).json({ request });
        } catch (error) {
            next(error);
        }
    };

    /* ---------- Yönetici ---------- */

    list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            const view = req.query.view === "history" ? "history" : "pending";
            const requests = await this.service.list(view);
            res.status(HTTP_STATUS.OK).json({ requests });
        } catch (error) {
            next(error);
        }
    };

    /** Menü rozeti: süresi geçmemiş bekleyen talep sayısı */
    pendingCount = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            const count = await this.service.countPending();
            res.status(HTTP_STATUS.OK).json({ count });
        } catch (error) {
            next(error);
        }
    };

    getById = async (req: Request<RequestParams>, res: Response, next: NextFunction): Promise<void> => {
        try {
            const request = await this.service.getById(Number(req.params.id));
            res.status(HTTP_STATUS.OK).json({ request });
        } catch (error) {
            next(error);
        }
    };

    reject = async (
        req: Request<RequestParams, unknown, RejectVehicleRequestInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const request = await this.service.reject(
                actorIdOf(req),
                Number(req.params.id),
                req.body.reason,
            );
            res.status(HTTP_STATUS.OK).json({ request });
        } catch (error) {
            next(error);
        }
    };
}