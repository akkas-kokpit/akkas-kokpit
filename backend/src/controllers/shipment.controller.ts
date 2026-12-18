import type { NextFunction, Request, Response } from "express";

import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import type { ShipmentService } from "../services/shipment.service.js";
import type {
    CloseShipmentInput,
    CreateIncomingInput,
    CreateOutgoingInput,
    DeliverShipmentInput,
    SaveCarrierInput,
    SavePackageTypeInput,
    ShipmentDirectionValue,
    UpdateShipmentInput,
} from "../types/shipment.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };

/** "Kargolarım" sayfasının izni; izni olmayan, adına kargo kaydı varsa yine görür */
const MINE_PERMISSION: Permission = "my-shipments:view";

function actorIdOf(req: { user?: { id: number } }): number {
    const actorId = req.user?.id;

    if (!actorId) {
        throw new Error("Authenticated user information is missing.");
    }

    return actorId;
}

function idOf(req: Request): number {
    return Number((req.params as IdParams).id);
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

export class ShipmentController {
    constructor(private readonly service: ShipmentService) { }

    /* ---------- Seçenekler ---------- */

    options = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json(await this.service.options());
    });

    employees = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ employees: await this.service.employees() });
    });

    /* ---------- Resepsiyon ---------- */

    open = handle(async (req, res) => {
        const shipments = await this.service.open(
            positiveInt(req.query.locationId),
            queryText(req.query.date),
        );
        res.status(HTTP_STATUS.OK).json({ shipments });
    });

    dayCounts = handle(async (req, res) => {
        const counts = await this.service.dayCounts({
            from: queryText(req.query.from),
            to: queryText(req.query.to),
            locationId: positiveInt(req.query.locationId),
        });
        res.status(HTTP_STATUS.OK).json({ counts });
    });

    history = handle(async (req, res) => {
        const direction = queryText(req.query.direction) as ShipmentDirectionValue | undefined;
        const shipments = await this.service.history({
            from: queryText(req.query.from),
            to: queryText(req.query.to),
            q: queryText(req.query.q),
            direction,
        });
        res.status(HTTP_STATUS.OK).json({ shipments });
    });

    waitingCount = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ count: await this.service.countWaiting() });
    });

    createIncoming = handle(async (req, res) => {
        const shipment = await this.service.createIncoming(
            actorIdOf(req),
            req.body as CreateIncomingInput,
        );
        res.status(HTTP_STATUS.CREATED).json({ shipment });
    });

    createOutgoing = handle(async (req, res) => {
        const shipment = await this.service.createOutgoing(
            actorIdOf(req),
            req.body as CreateOutgoingInput,
        );
        res.status(HTTP_STATUS.CREATED).json({ shipment });
    });

    update = handle(async (req, res) => {
        const shipment = await this.service.update(
            actorIdOf(req),
            idOf(req),
            req.body as UpdateShipmentInput,
        );
        res.status(HTTP_STATUS.OK).json({ shipment });
    });

    deliver = handle(async (req, res) => {
        const shipment = await this.service.deliver(
            actorIdOf(req),
            idOf(req),
            (req.body ?? {}) as DeliverShipmentInput,
        );
        res.status(HTTP_STATUS.OK).json({ shipment });
    });

    forward = handle(async (req, res) => {
        const shipment = await this.service.forward(
            actorIdOf(req),
            idOf(req),
            (req.body as { closeNote: string }).closeNote,
        );
        res.status(HTTP_STATUS.OK).json({ shipment });
    });

    markReturned = handle(async (req, res) => {
        const shipment = await this.service.markReturned(
            actorIdOf(req),
            idOf(req),
            (req.body ?? {}) as CloseShipmentInput,
        );
        res.status(HTTP_STATUS.OK).json({ shipment });
    });

    cancel = handle(async (req, res) => {
        const shipment = await this.service.cancel(
            actorIdOf(req),
            idOf(req),
            (req.body ?? {}) as CloseShipmentInput,
        );
        res.status(HTTP_STATUS.OK).json({ shipment });
    });

    /** Yanlış girilen açık kaydı siler */
    remove = handle(async (req, res) => {
        await this.service.remove(actorIdOf(req), idOf(req));
        res.status(HTTP_STATUS.OK).json({ success: true });
    });

    /* ---------- Çalışan ---------- */

    /**
     * Kargolarım uçlarının koruması: "my-shipments:view" izni olan ya da adına
     * en az bir kargo kaydı olan kişi geçer. alsoAllowed: bu izinlerden biri de yeterli.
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

    /** Menü için: "Kargolarım" bu kişide görünsün mü? */
    mineAccess = handle(async (req, res) => {
        const canView = await this.service.canViewMine(
            actorIdOf(req),
            req.user?.permissions.includes(MINE_PERMISSION) ?? false,
        );
        res.status(HTTP_STATUS.OK).json({ canView });
    });

    /** Çalışan kendi adına giden kargo girer; resepsiyonun Giden listesine düşer */
    createMyOutgoing = handle(async (req, res) => {
        const actorId = actorIdOf(req);
        const shipment = await this.service.createOutgoing(actorId, {
            ...(req.body as Omit<CreateOutgoingInput, "employeeId">),
            employeeId: actorId,
        });
        res.status(HTTP_STATUS.CREATED).json({ shipment });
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

    /* ---------- Ayarlar ---------- */

    settings = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json(await this.service.settings());
    });

    updateGeneral = handle(async (req, res) => {
        const settings = await this.service.updateGeneral(
            actorIdOf(req),
            req.body as { reminderDays: number },
        );
        res.status(HTTP_STATUS.OK).json(settings);
    });

    createCarrier = handle(async (req, res) => {
        const carrier = await this.service.createCarrier(actorIdOf(req), req.body as SaveCarrierInput);
        res.status(HTTP_STATUS.CREATED).json({ carrier });
    });

    updateCarrier = handle(async (req, res) => {
        const carrier = await this.service.updateCarrier(
            actorIdOf(req),
            idOf(req),
            req.body as Partial<SaveCarrierInput>,
        );
        res.status(HTTP_STATUS.OK).json({ carrier });
    });

    createPackageType = handle(async (req, res) => {
        const packageType = await this.service.createPackageType(
            actorIdOf(req),
            req.body as SavePackageTypeInput,
        );
        res.status(HTTP_STATUS.CREATED).json({ packageType });
    });

    updatePackageType = handle(async (req, res) => {
        const packageType = await this.service.updatePackageType(
            actorIdOf(req),
            idOf(req),
            req.body as Partial<SavePackageTypeInput>,
        );
        res.status(HTTP_STATUS.OK).json({ packageType });
    });
}