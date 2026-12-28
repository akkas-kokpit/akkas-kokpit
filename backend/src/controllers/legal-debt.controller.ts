import type { NextFunction, Request, Response } from "express";

import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import type { LegalDebtImportRow } from "../schemas/legal-debt.schema.js";
import type { LegalDocumentTypeValue } from "../schemas/legal.schema.js";
import { auditLogService } from "../services/audit-log.service.js";
import type { LegalDebtService } from "../services/legal-debt.service.js";
import type { LegalActor } from "../types/legal.js";
import type { LegalDebtDetail } from "../types/legal-debt.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };

/** "Alacak Takibi: görüntüle" izni olmayan yalnızca avukatı olduğu dosyaları görür */
function actorOf(req: Request<unknown>): LegalActor {
    const user = req.user;
    if (!user?.id) throw new Error("Authenticated user information is missing.");
    return { id: user.id, viewAll: user.permissions.includes("legal-debts:view") };
}

function handle<P = Record<string, string>>(fn: (req: Request<P>, res: Response) => Promise<void>) {
    return async (req: Request<P>, res: Response, next: NextFunction): Promise<void> => {
        try {
            await fn(req, res);
        } catch (error) {
            next(error);
        }
    };
}

function sendExcel(res: Response, buffer: Buffer, fileName: string): void {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.status(HTTP_STATUS.OK).send(buffer);
}

export class LegalDebtController {
    constructor(private readonly service: LegalDebtService) {}

    /** Kayıt yazılamazsa işlem bozulmasın: hata sadece konsola düşer */
    private async log(req: Request<unknown>, action: AuditAction, entityId: number | null, details: string) {
        try {
            await auditLogService.create({
                userId: actorOf(req).id,
                action,
                module: AuditModule.LEGAL,
                ...(entityId !== null && { entityId }),
                details,
                ipAddress: req.ip,
            });
        } catch (error) {
            console.error("Alacak Takibi audit log kaydedilemedi:", error);
        }
    }

    /** Değiştiren uçların ortak kalıbı: işlemi yap, kaydet, güncel dosyayı döndür */
    private change(
        action: AuditAction,
        details: string,
        run: (actor: LegalActor, id: number, input: never) => Promise<LegalDebtDetail>,
    ) {
        return handle<IdParams>(async (req, res) => {
            const debt = await run(actorOf(req), Number(req.params.id), req.body as never);
            await this.log(req, action, debt.id, `${details}: ${debt.debtorName} (alacak dosyası ID: ${debt.id})`);
            res.status(HTTP_STATUS.OK).json({ debt });
        });
    }

    list = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({ debts: await this.service.list(actorOf(req)) });
    });

    options = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json(await this.service.options(actorOf(req)));
    });

    searchCustomers = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({
            customers: await this.service.searchCustomers(String(req.query.q ?? "")),
        });
    });

    get = handle<IdParams>(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({ debt: await this.service.get(actorOf(req), Number(req.params.id)) });
    });

    create = handle(async (req, res) => {
        const debt = await this.service.create(actorOf(req), req.body);
        await this.log(req, AuditAction.CREATE, debt.id, `Alacak dosyası eklendi: ${debt.debtorName}`);
        res.status(HTTP_STATUS.CREATED).json({ debt });
    });

    update = this.change(AuditAction.UPDATE, "Alacak dosyası güncellendi", (a, id, input) =>
        this.service.update(a, id, input),
    );

    remove = handle<IdParams>(async (req, res) => {
        const debt = await this.service.remove(actorOf(req), Number(req.params.id));
        await this.log(req, AuditAction.DELETE, debt.id, `Alacak dosyası kaldırıldı: ${debt.debtorName}`);
        res.status(HTTP_STATUS.NO_CONTENT).end();
    });

    move = this.change(AuditAction.UPDATE, "Alacak aşaması değişti", (a, id, input) => this.service.move(a, id, input));
    transfer = this.change(AuditAction.UPDATE, "Alacak hukuki dosyaya aktarıldı", (a, id, input) =>
        this.service.transfer(a, id, input),
    );
    updateStep = this.change(AuditAction.UPDATE, "Alacak aşaması düzenlendi", (a, id, input) =>
        this.service.updateStep(a, id, input),
    );
    deleteStep = this.change(AuditAction.DELETE, "Alacak aşaması geri alındı", (a, id) =>
        this.service.deleteStep(a, id),
    );

    addPayment = this.change(AuditAction.CREATE, "Ödeme eklendi", (a, id, input) =>
        this.service.addPayment(a, id, input),
    );
    updatePayment = this.change(AuditAction.UPDATE, "Ödeme güncellendi", (a, id, input) =>
        this.service.updatePayment(a, id, input),
    );
    deletePayment = this.change(AuditAction.DELETE, "Ödeme kaldırıldı", (a, id) => this.service.deletePayment(a, id));

    addNote = this.change(AuditAction.CREATE, "Alacak notu eklendi", (a, id, input) =>
        this.service.addNote(a, id, input),
    );
    updateNote = this.change(AuditAction.UPDATE, "Alacak notu güncellendi", (a, id, input) =>
        this.service.updateNote(a, id, input),
    );
    deleteNote = this.change(AuditAction.DELETE, "Alacak notu kaldırıldı", (a, id) => this.service.deleteNote(a, id));

    addDocument = handle<{ id: string; type: LegalDocumentTypeValue }>(async (req, res) => {
        const debt = await this.service.addDocument(actorOf(req), Number(req.params.id), req.params.type, req.file);
        await this.log(req, AuditAction.CREATE, debt.id, `Alacak belgesi yüklendi: ${debt.debtorName}`);
        res.status(HTTP_STATUS.OK).json({ debt });
    });
    deleteDocument = this.change(AuditAction.DELETE, "Alacak belgesi kaldırıldı", (a, id) =>
        this.service.deleteDocument(a, id),
    );

    /** PDF ve görseller tarayıcıda açılır, Word dosyaları iner */
    downloadFile = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
        try {
            const file = await this.service.getFile(actorOf(req), Number(req.params.id));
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
        } catch (error) {
            next(error);
        }
    };

    exportExcel = handle(async (req, res) => {
        const { ids } = req.body as { ids: number[] };
        sendExcel(res, await this.service.exportDebts(actorOf(req), ids), "alacak-takibi.xlsx");
    });

    previewImport = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json(await this.service.previewImport(req.file!.buffer));
    });

    importExcel = handle(async (req, res) => {
        const { rows } = req.body as { rows: LegalDebtImportRow[] };
        const count = await this.service.importDebts(actorOf(req), rows);
        await this.log(req, AuditAction.CREATE, null, `Excel'den ${count} alacak dosyası yüklendi`);
        res.status(HTTP_STATUS.CREATED).json({ count });
    });
}
