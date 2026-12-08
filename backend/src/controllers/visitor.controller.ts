import type { NextFunction, Request, Response } from "express";

import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import type { VisitorService } from "../services/visitor.service.js";
import type {
    CheckInVisitInput,
    CreateMyVisitInput,
    CreateVisitInput,
    SaveLocationInput,
    SavePurposeInput,
    SaveRoomInput,
    UpdateVisitInput,
} from "../types/visitor.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };

/** "Ziyaretçilerim" sayfasının izni; izni olmayan, adına ziyaret kaydı varsa yine görür */
const MINE_PERMISSION: Permission = "my-visitors:view";

function actorIdOf(req: { user?: { id: number } }): number {
    const actorId = req.user?.id;

    if (!actorId) {
        throw new Error("Authenticated user information is missing.");
    }

    return actorId;
}

/** Sorgu parametresindeki pozitif tam sayı; yoksa undefined */
function positiveInt(value: unknown): number | undefined {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : undefined;
}

function queryText(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

type Handler = (req: Request, res: Response) => Promise<void>;

/** Hataları Express'e ileten ortak sarmalayıcı */
function handle(handler: Handler) {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            await handler(req, res);
        } catch (error) {
            next(error);
        }
    };
}

export class VisitorController {
    constructor(private readonly service: VisitorService) { }

    /* ---------- Seçenekler ---------- */

    options = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json(await this.service.options());
    });

    hosts = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ hosts: await this.service.hosts() });
    });

    /* ---------- Resepsiyon ---------- */

    today = handle(async (req, res) => {
        const result = await this.service.today(
            positiveInt(req.query.locationId),
            queryText(req.query.date),
        );
        res.status(HTTP_STATUS.OK).json(result);
    });

    /** Resepsiyon: dolu toplantı yerleri, ziyaretçi adlarıyla */
    roomBookings = handle(async (req, res) => {
        const bookings = await this.service.roomBookings(
            queryText(req.query.date) ?? "",
            positiveInt(req.query.locationId),
            true,
        );
        res.status(HTTP_STATUS.OK).json({ bookings });
    });

    /** Çalışan: dolu toplantı yerleri, yalnızca saatler */
    myRoomBookings = handle(async (req, res) => {
        const bookings = await this.service.roomBookings(
            queryText(req.query.date) ?? "",
            positiveInt(req.query.locationId),
            false,
        );
        res.status(HTTP_STATUS.OK).json({ bookings });
    });

    history = handle(async (req, res) => {
        const visits = await this.service.history({
            from: queryText(req.query.from),
            to: queryText(req.query.to),
            q: queryText(req.query.q),
        });
        res.status(HTTP_STATUS.OK).json({ visits });
    });

    expectedCount = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ count: await this.service.countExpectedToday() });
    });

    create = handle(async (req, res) => {
        const visit = await this.service.create(actorIdOf(req), req.body as CreateVisitInput);
        res.status(HTTP_STATUS.CREATED).json({ visit });
    });

    update = handle(async (req, res) => {
        const visit = await this.service.update(
            actorIdOf(req),
            Number((req.params as IdParams).id),
            req.body as UpdateVisitInput,
        );
        res.status(HTTP_STATUS.OK).json({ visit });
    });

    checkIn = handle(async (req, res) => {
        const visit = await this.service.checkIn(
            actorIdOf(req),
            Number((req.params as IdParams).id),
            (req.body ?? {}) as CheckInVisitInput,
        );
        res.status(HTTP_STATUS.OK).json({ visit });
    });

    checkOut = handle(async (req, res) => {
        const visit = await this.service.checkOut(
            actorIdOf(req),
            Number((req.params as IdParams).id),
        );
        res.status(HTTP_STATUS.OK).json({ visit });
    });

    cancel = handle(async (req, res) => {
        const visit = await this.service.cancel(
            actorIdOf(req),
            Number((req.params as IdParams).id),
        );
        res.status(HTTP_STATUS.OK).json({ visit });
    });

    /* ---------- Çalışan ---------- */

    /**
     * Ziyaretçilerim uçlarının koruması: "my-visitors:view" izni olan ya da
     * adına en az bir ziyaret kaydı olan kişi geçer. alsoAllowed: bu izinlerden biri de yeterli.
     */
    requireMineAccess =
        (...alsoAllowed: Permission[]) =>
            async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
                try {
                    const permissions = req.user?.permissions ?? [];
                    if (alsoAllowed.some((permission) => permissions.includes(permission))) {
                        next();
                        return;
                    }

                    const canView = await this.service.canViewMine(
                        actorIdOf(req),
                        permissions.includes(MINE_PERMISSION),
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

    /** Menü için: "Ziyaretçilerim" bu kişide görünsün mü? */
    mineAccess = handle(async (req, res) => {
        const canView = await this.service.canViewMine(
            actorIdOf(req),
            req.user?.permissions.includes(MINE_PERMISSION) ?? false,
        );
        res.status(HTTP_STATUS.OK).json({ canView });
    });

    listMine = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json(await this.service.listMine(actorIdOf(req)));
    });

    unseenCount = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({ count: await this.service.countUnseen(actorIdOf(req)) });
    });

    markSeen = handle(async (req, res) => {
        await this.service.markSeen(actorIdOf(req));
        res.status(HTTP_STATUS.OK).json({ success: true });
    });

    createMine = handle(async (req, res) => {
        const visit = await this.service.createMine(
            actorIdOf(req),
            req.body as CreateMyVisitInput,
        );
        res.status(HTTP_STATUS.CREATED).json({ visit });
    });

    cancelMine = handle(async (req, res) => {
        const actorId = actorIdOf(req);
        const visit = await this.service.cancel(
            actorId,
            Number((req.params as IdParams).id),
            actorId,
        );
        res.status(HTTP_STATUS.OK).json({ visit });
    });

    /* ---------- Ayarlar ---------- */

    settings = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json(await this.service.settings());
    });

    createLocation = handle(async (req, res) => {
        const location = await this.service.createLocation(actorIdOf(req), req.body as SaveLocationInput);
        res.status(HTTP_STATUS.CREATED).json({ location });
    });

    updateLocation = handle(async (req, res) => {
        const location = await this.service.updateLocation(
            actorIdOf(req),
            Number((req.params as IdParams).id),
            req.body as Partial<SaveLocationInput>,
        );
        res.status(HTTP_STATUS.OK).json({ location });
    });

    createRoom = handle(async (req, res) => {
        const room = await this.service.createRoom(actorIdOf(req), req.body as SaveRoomInput);
        res.status(HTTP_STATUS.CREATED).json({ room });
    });

    updateRoom = handle(async (req, res) => {
        const room = await this.service.updateRoom(
            actorIdOf(req),
            Number((req.params as IdParams).id),
            req.body as Partial<Omit<SaveRoomInput, "locationId">>,
        );
        res.status(HTTP_STATUS.OK).json({ room });
    });

    createPurpose = handle(async (req, res) => {
        const purpose = await this.service.createPurpose(actorIdOf(req), req.body as SavePurposeInput);
        res.status(HTTP_STATUS.CREATED).json({ purpose });
    });

    updatePurpose = handle(async (req, res) => {
        const purpose = await this.service.updatePurpose(
            actorIdOf(req),
            Number((req.params as IdParams).id),
            req.body as Partial<SavePurposeInput>,
        );
        res.status(HTTP_STATUS.OK).json({ purpose });
    });
}