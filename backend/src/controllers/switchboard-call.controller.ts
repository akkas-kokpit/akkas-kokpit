import type { NextFunction, Request, Response } from "express";

import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import { getDailyReportFile, listDailyReports, markDailyReportsSeen } from "../services/switchboard-daily-report.js";
import type { SwitchboardCallService } from "../services/switchboard-call.service.js";
import type {
    SaveSwitchboardCallInput,
    SwitchboardCallOutcomeValue,
    UpdateSwitchboardCallInput,
} from "../types/switchboard-call.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };

/** Resepsiyon: aramaları kaydeder, düzenler, siler */
export const MANAGE_PERMISSION: Permission = "calls:manage";
/** "Aramalarım" sayfasının izni; izni olmayan, kendisine aktarılmış arama varsa yine görür */
const MINE_PERMISSION: Permission = "my-calls:view";

const OUTCOMES: readonly SwitchboardCallOutcomeValue[] = ["CONNECTED", "CALLBACK", "HANDLED"];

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

function positiveInt(value: unknown): number | undefined {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : undefined;
}

function queryText(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function hasManage(req: Request): boolean {
    return req.user?.permissions.includes(MANAGE_PERMISSION) ?? false;
}

type Handler = (req: Request, res: Response) => Promise<void>;

function handle(handler: Handler) {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            await handler(req, res);
        } catch (error) {
            next(error);
        }
    };
}

export class SwitchboardCallController {
    constructor(private readonly service: SwitchboardCallService) { }

    /* ---------- Resepsiyon ---------- */

    employees = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ employees: await this.service.employees() });
    });

    day = handle(async (req, res) => {
        const calls = await this.service.day(queryText(req.query.date));
        res.status(HTTP_STATUS.OK).json({ calls });
    });

    dayCounts = handle(async (req, res) => {
        const counts = await this.service.dayCounts({
            from: queryText(req.query.from),
            to: queryText(req.query.to),
        });
        res.status(HTTP_STATUS.OK).json({ counts });
    });

    history = handle(async (req, res) => {
        const outcome = queryText(req.query.outcome) as SwitchboardCallOutcomeValue | undefined;
        const calls = await this.service.history({
            from: queryText(req.query.from),
            to: queryText(req.query.to),
            q: queryText(req.query.q),
            outcome: outcome && OUTCOMES.includes(outcome) ? outcome : undefined,
            employeeId: positiveInt(req.query.employeeId),
        });
        res.status(HTTP_STATUS.OK).json({ calls });
    });

    dailyReports = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ reports: await listDailyReports() });
    });

    /** Zil: bana bildirilen, henüz görmediğim akşam raporları */
    unseenDailyReports = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({ reports: await listDailyReports(actorIdOf(req)) });
    });

    markDailyReportsSeen = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({ count: await markDailyReportsSeen(actorIdOf(req)) });
    });

    dailyReportFile = handle(async (req, res) => {
        const report = await getDailyReportFile(idOf(req));
        if (!report) {
            throw new AppError("Rapor bulunamadı.", {
                statusCode: HTTP_STATUS.NOT_FOUND,
                code: "REPORT_NOT_FOUND",
            });
        }
        res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.attachment(report.fileName);
        res.send(Buffer.from(report.file));
    });

    pendingCount = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ count: await this.service.countPending() });
    });

    knownCallers = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({ callers: await this.service.knownCallers(queryText(req.query.q)) });
    });

    knownCompanies = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({ companies: await this.service.knownCompanies(queryText(req.query.q)) });
    });

    create = handle(async (req, res) => {
        const call = await this.service.create(actorIdOf(req), req.body as SaveSwitchboardCallInput);
        res.status(HTTP_STATUS.CREATED).json({ call });
    });

    update = handle(async (req, res) => {
        const call = await this.service.update(
            actorIdOf(req),
            idOf(req),
            req.body as UpdateSwitchboardCallInput,
        );
        res.status(HTTP_STATUS.OK).json({ call });
    });

    remove = handle(async (req, res) => {
        await this.service.remove(actorIdOf(req), idOf(req));
        res.status(HTTP_STATUS.OK).json({ success: true });
    });

    /** Resepsiyon ya da aramanın aktarıldığı kişi */
    callbackDone = handle(async (req, res) => {
        const call = await this.service.markCallbackDone(
            actorIdOf(req),
            idOf(req),
            hasManage(req),
            (req.body as { callbackNote?: string | null } | undefined)?.callbackNote,
        );
        res.status(HTTP_STATUS.OK).json({ call });
    });

    /* ---------- Çalışan ---------- */

    /**
     * Aramalarım uçlarının koruması: "my-calls:view" izni olan ya da kendisine
     * aktarılmış en az bir arama olan kişi geçer. alsoAllowed: bu izinlerden biri de yeterli.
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

    minePendingCount = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({
            count: await this.service.countPendingForEmployee(actorIdOf(req)),
        });
    });

    markSeen = handle(async (req, res) => {
        await this.service.markSeen(actorIdOf(req));
        res.status(HTTP_STATUS.OK).json({ success: true });
    });
}