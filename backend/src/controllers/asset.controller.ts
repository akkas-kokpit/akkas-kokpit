import type { NextFunction, Request, Response } from "express";

import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import type { AssetActor, AssetReportFile, AssetService } from "../services/asset.service.js";
import { auditLogService } from "../services/audit-log.service.js";
import type {
    AssetDetail,
    AssignAssetInput,
    CreateAssetCategoryInput,
    CreateAssetInput,
    DisposeAssetInput,
    ReturnAssetInput,
    ReturnFromServiceInput,
    SendToServiceInput,
    UpdateAssetInput,
} from "../types/asset.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type AssetParams = { assetId: string };
type PersonParams = { userId: string };
type EventParams = { assetId: string; eventId: string };

function requireActor(req: Request): AssetActor {
    const user = req.user;
    if (!user?.id) {
        throw new Error("Authenticated user information is missing.");
    }
    return { id: user.id, permissions: user.permissions };
}

/** "Lenovo ThinkPad E14 (SN PF3K2A9X)" */
function label(asset: AssetDetail): string {
    const name = `${asset.brand} ${asset.model}`.trim();
    return asset.serialNumber ? `${name} (SN ${asset.serialNumber})` : name;
}

/** "2026-11-19" → "19.11.2026" */
function trDate(value: string | null): string {
    if (!value) return "-";
    const [y, m, d] = value.split("-");
    return `${d}.${m}.${y}`;
}

export class AssetController {
    constructor(private readonly assetService: AssetService) { }

    /** Kayıt yazılamazsa işlem bozulmasın: hata sadece konsola düşer */
    private async log(
        req: Request,
        action: AuditAction,
        assetId: number,
        details: string,
    ): Promise<void> {
        try {
            await auditLogService.create({
                userId: requireActor(req).id,
                action,
                module: AuditModule.ASSET,
                entityId: assetId,
                details,
                ipAddress: req.ip,
            });
        } catch (error) {
            console.error("Demirbaş audit log kaydedilemedi:", error);
        }
    }

    /* ----------------------------- Kategoriler ----------------------------- */

    listCategories = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            const categories = await this.assetService.listCategories(requireActor(req));
            res.status(HTTP_STATUS.OK).json({ categories });
        } catch (error) {
            next(error);
        }
    };


    /* ----------------------------- Operatörler ----------------------------- */

    listPhoneOperators = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            const operators = await this.assetService.listPhoneOperators(requireActor(req));
            res.status(HTTP_STATUS.OK).json({ operators });
        } catch (error) {
            next(error);
        }
    };

    createCategory = async (
        req: Request<Record<string, never>, unknown, CreateAssetCategoryInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const category = await this.assetService.createCategory(requireActor(req), req.body);
            await this.log(req, AuditAction.CREATE, category.id, `Kategori eklendi: ${category.name}.`);
            res.status(HTTP_STATUS.CREATED).json({ category });
        } catch (error) {
            next(error);
        }
    };

    /* ------------------------------- Okuma ------------------------------- */

    list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            const assets = await this.assetService.list(requireActor(req));
            res.setHeader("Cache-Control", "private, no-store");
            res.status(HTTP_STATUS.OK).json({ assets });
        } catch (error) {
            next(error);
        }
    };

    get = async (req: Request<AssetParams>, res: Response, next: NextFunction): Promise<void> => {
        try {
            const asset = await this.assetService.get(requireActor(req), Number(req.params.assetId));
            res.setHeader("Cache-Control", "private, no-store");
            res.status(HTTP_STATUS.OK).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    /** Kişi kartı: personelin zimmet dönemleri */
    listForPerson = async (
        req: Request<PersonParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const periods = await this.assetService.listForPerson(
                requireActor(req),
                Number(req.params.userId),
            );
            res.setHeader("Cache-Control", "private, no-store");
            res.status(HTTP_STATUS.OK).json({ periods });
        } catch (error) {
            next(error);
        }
    };

    /** Zimmetlerim: oturumdaki kişinin zimmet dönemleri */
    listMine = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            const periods = await this.assetService.listMine(requireActor(req));
            res.setHeader("Cache-Control", "private, no-store");
            res.status(HTTP_STATUS.OK).json({ periods });
        } catch (error) {
            next(error);
        }
    };

    /* ---------------------------- Oluştur / düzenle ---------------------------- */

    create = async (
        req: Request<Record<string, never>, unknown, CreateAssetInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const asset = await this.assetService.create(requireActor(req), req.body);
            const where = asset.holder
                ? `${asset.holder.fullName} adlı personele zimmetlendi (${trDate(asset.assignedAt)})`
                : "depoya alındı";
            const replaced = asset.currentAssignment?.replacedAsset;
            await this.log(
                req,
                AuditAction.CREATE,
                asset.id,
                `Yeni cihaz eklendi: ${label(asset)}, ${where}.` +
                (replaced ? ` ${replaced.label} cihazının yerine verildi.` : ""),
            );
            res.status(HTTP_STATUS.CREATED).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    update = async (
        req: Request<AssetParams, unknown, UpdateAssetInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const asset = await this.assetService.update(
                requireActor(req),
                Number(req.params.assetId),
                req.body,
            );
            await this.log(req, AuditAction.UPDATE, asset.id, `Cihaz bilgileri güncellendi: ${label(asset)}.`);
            res.status(HTTP_STATUS.OK).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    /* ------------------------------ Hareketler ------------------------------ */

    assign = async (
        req: Request<AssetParams, unknown, AssignAssetInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const asset = await this.assetService.assign(
                requireActor(req),
                Number(req.params.assetId),
                req.body,
            );
            const replaced = asset.currentAssignment?.replacedAsset;
            await this.log(
                req,
                AuditAction.UPDATE,
                asset.id,
                `${label(asset)} ${asset.holder?.fullName ?? "-"} adlı personele zimmetlendi (${trDate(asset.assignedAt)}).` +
                (replaced ? ` ${replaced.label} cihazının yerine verildi.` : ""),
            );
            res.status(HTTP_STATUS.OK).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    returnAsset = async (
        req: Request<AssetParams, unknown, ReturnAssetInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const asset = await this.assetService.returnAsset(
                requireActor(req),
                Number(req.params.assetId),
                req.body,
            );
            await this.log(
                req,
                AuditAction.UPDATE,
                asset.id,
                `${label(asset)} ${asset.lastHolder?.fullName ?? "-"} adlı personelden iade alındı ` +
                `(${trDate(asset.returnedAt)}, ${asset.status === "FAULTY" ? "arızalı" : "sağlam"}).`,
            );
            res.status(HTTP_STATUS.OK).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    sendToService = async (
        req: Request<AssetParams, unknown, SendToServiceInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const asset = await this.assetService.sendToService(
                requireActor(req),
                Number(req.params.assetId),
                req.body,
            );
            await this.log(
                req,
                AuditAction.UPDATE,
                asset.id,
                `${label(asset)} servise gönderildi: ${asset.service?.vendor ?? "-"} (${trDate(asset.service?.sentAt ?? null)}).`,
            );
            res.status(HTTP_STATUS.OK).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    returnFromService = async (
        req: Request<AssetParams, unknown, ReturnFromServiceInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const asset = await this.assetService.returnFromService(
                requireActor(req),
                Number(req.params.assetId),
                req.body,
            );
            await this.log(
                req,
                AuditAction.UPDATE,
                asset.id,
                `${label(asset)} servisten döndü (${trDate(req.body.date)}, ` +
                `${asset.status === "IN_STOCK" ? "tamir edildi, depoya alındı" : "tamir edilemedi, arızalı"}).`,
            );
            res.status(HTTP_STATUS.OK).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    dispose = async (
        req: Request<AssetParams, unknown, DisposeAssetInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const asset = await this.assetService.dispose(
                requireActor(req),
                Number(req.params.assetId),
                req.body,
            );
            await this.log(
                req,
                AuditAction.UPDATE,
                asset.id,
                `${label(asset)} imha edildi (${trDate(req.body.date)}). Sebep: ${req.body.reason.trim()}`,
            );
            res.status(HTTP_STATUS.OK).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    /* ------------------------------ Tutanaklar ------------------------------ */

    /** multipart: "file" alanında PDF, Word ya da görsel */
    uploadReport = async (
        req: Request<EventParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const asset = await this.assetService.uploadEventReport(
                requireActor(req),
                Number(req.params.assetId),
                Number(req.params.eventId),
                req.file,
            );
            await this.log(
                req,
                AuditAction.UPDATE,
                asset.id,
                `${label(asset)} için tutanak yüklendi (hareket ID: ${req.params.eventId}).`,
            );
            res.status(HTTP_STATUS.OK).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    /** PDF ve görseller tarayıcıda açılır, Word dosyaları indirilir. */
    downloadReport = async (
        req: Request<EventParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const file = await this.assetService.getEventReportFile(
                requireActor(req),
                Number(req.params.assetId),
                Number(req.params.eventId),
            );
            this.sendReport(res, next, file);
        } catch (error) {
            next(error);
        }
    };

    /** Zimmetlerim: kişinin kendi zimmet/iade tutanağı */
    downloadMyReport = async (
        req: Request<EventParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const file = await this.assetService.getMyEventReportFile(
                requireActor(req),
                Number(req.params.assetId),
                Number(req.params.eventId),
            );
            this.sendReport(res, next, file);
        } catch (error) {
            next(error);
        }
    };

    private sendReport(res: Response, next: NextFunction, file: AssetReportFile): void {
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
    }
}