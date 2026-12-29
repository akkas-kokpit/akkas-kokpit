import type { NextFunction, Request, Response } from "express";

import type { Permission } from "../constants/permissions.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import type { LegalCaseImportRow, LegalDocumentTypeValue } from "../schemas/legal.schema.js";
import { auditLogService } from "../services/audit-log.service.js";
import type { LegalService } from "../services/legal.service.js";
import type { LegalActor, LegalCaseDetail } from "../types/legal.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };

function userOf(req: Request<unknown>) {
    const user = req.user;
    if (!user?.id) throw new Error("Authenticated user information is missing.");
    return user;
}

/** try/catch kalıbı: hata error-handler'a gider */
function handle<P = Record<string, string>>(fn: (req: Request<P>, res: Response) => Promise<void>) {
    return async (req: Request<P>, res: Response, next: NextFunction): Promise<void> => {
        try {
            await fn(req, res);
        } catch (error) {
            next(error);
        }
    };
}

/** Kayıtta davanın içeriği değil, hangi dosya olduğu yazar */
function caseLabel(item: LegalCaseDetail): string {
    // İşlem kayıtlarını okuyan kişi özel dosyanın kime ait olduğunu öğrenmesin
    if (item.isPrivate) return `özel dosya (dosya ID: ${item.id})`;
    return `${item.company?.name ?? item.clientName}${item.fileNo ? `, ${item.fileNo}` : ""} (dosya ID: ${item.id})`;
}

export class LegalController {
    /** isPrivate: Özel Dosyalar uçları (/api/legal/private) aynı işlemleri kendi izinleriyle yapar */
    constructor(
        private readonly service: LegalService,
        private readonly isPrivate = false,
    ) {}

    private actorOf(req: Request<unknown>): LegalActor {
        const { id, permissions } = userOf(req);
        return this.isPrivate
            ? { id, viewAll: permissions.includes("legal-private:manage-all"), isPrivate: true }
            : { id, viewAll: permissions.includes("legal-cases:manage-all") };
    }

    /** Dosya ekleyen kişi firmaların, Avukatlar sekmesini gören kişi hem firmaların hem avukatların tamamını görür */
    private seesAll(req: Request<unknown>, ...permissions: Permission[]): boolean {
        return permissions.some((permission) => userOf(req).permissions.includes(permission));
    }

    /** Kayıt yazılamazsa işlem bozulmasın: hata sadece konsola düşer */
    private async log(req: Request<unknown>, action: AuditAction, entityId: number | null, details: string): Promise<void> {
        try {
            await auditLogService.create({
                userId: userOf(req).id,
                action,
                module: AuditModule.LEGAL,
                entityId,
                details,
                ipAddress: req.ip,
            });
        } catch (error) {
            console.error("Hukuk Takip audit log kaydedilemedi:", error);
        }
    }

    /** Alt kayıt uçlarının ortak kalıbı: işlemi yap, kaydet, güncel davayı döndür */
    private change<Input>(
        action: AuditAction,
        details: string,
        run: (actor: LegalActor, id: number, input: Input) => Promise<LegalCaseDetail>,
    ) {
        return handle<IdParams>(async (req, res) => {
            const item = await run(this.actorOf(req), Number(req.params.id), req.body as Input);
            await this.log(req, action, item.id, `${details}: ${caseLabel(item)}`);
            res.status(HTTP_STATUS.OK).json({ case: item });
        });
    }

    /* ------------------------------- Firmalar ------------------------------- */

    listCompanies = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({
            companies: await this.service.listCompanies(
                this.actorOf(req),
                this.seesAll(req, "legal-cases:manage", "legal-lawyers:view"),
            ),
        });
    });

    createCompany = handle(async (req, res) => {
        const company = await this.service.createCompany(req.body);
        await this.log(req, AuditAction.CREATE, company.id, `Firma eklendi: ${company.name}`);
        res.status(HTTP_STATUS.CREATED).json({ company });
    });

    updateCompany = handle<IdParams>(async (req, res) => {
        const company = await this.service.updateCompany(Number(req.params.id), req.body);
        await this.log(req, AuditAction.UPDATE, company.id, `Firma güncellendi: ${company.name}`);
        res.status(HTTP_STATUS.OK).json({ company });
    });

    /* ------------------------------- Avukatlar ------------------------------ */

    listLawyers = handle(async (req, res) => {
        const actor = this.actorOf(req);
        const viewAll = this.seesAll(req, "legal-cases:manage-all", "legal-lawyers:view");
        res.status(HTTP_STATUS.OK).json({ lawyers: await this.service.listLawyers({ ...actor, viewAll }) });
    });

    listCandidates = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ people: await this.service.listCandidates() });
    });

    privateOptions = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json(await this.service.privateOptions(this.actorOf(req)));
    });

    createLawyer = handle(async (req, res) => {
        const lawyer = await this.service.createLawyer(this.actorOf(req), req.body);
        await this.log(req, AuditAction.CREATE, lawyer.id, `Avukat eklendi: ${lawyer.name}`);
        res.status(HTTP_STATUS.CREATED).json({ lawyer });
    });

    updateLawyer = handle<IdParams>(async (req, res) => {
        const lawyer = await this.service.updateLawyer(this.actorOf(req), Number(req.params.id), req.body);
        await this.log(req, AuditAction.UPDATE, lawyer.id, `Avukat güncellendi: ${lawyer.name}`);
        res.status(HTTP_STATUS.OK).json({ lawyer });
    });

    /* -------------------------------- Davalar ------------------------------- */

    listCases = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({ cases: await this.service.listCases(this.actorOf(req)) });
    });

    getCase = handle<IdParams>(async (req, res) => {
        res.status(HTTP_STATUS.OK).json({
            case: await this.service.getCase(this.actorOf(req), Number(req.params.id)),
        });
    });

    createCase = handle(async (req, res) => {
        const item = await this.service.createCase(this.actorOf(req), req.body);
        await this.log(req, AuditAction.CREATE, item.id, `Hukuk dosyası eklendi: ${caseLabel(item)}`);
        res.status(HTTP_STATUS.CREATED).json({ case: item });
    });

    updateCase = this.change(AuditAction.UPDATE, "Hukuk dosyası güncellendi", (actor, id, input: never) =>
        this.service.updateCase(actor, id, input),
    );

    deleteCase = handle<IdParams>(async (req, res) => {
        const item = await this.service.deleteCase(this.actorOf(req), Number(req.params.id));
        await this.log(req, AuditAction.DELETE, item.id, `Hukuk dosyası kaldırıldı: ${caseLabel(item)}`);
        res.status(HTTP_STATUS.NO_CONTENT).end();
    });

    previewImport = handle(async (req, res) => {
        res.status(HTTP_STATUS.OK).json(await this.service.previewImport(this.actorOf(req), req.file!.buffer));
    });

    importExcel = handle(async (req, res) => {
        const { rows } = req.body as { rows: LegalCaseImportRow[] };
        const result = await this.service.importCases(this.actorOf(req), rows);
        await this.log(req, AuditAction.CREATE, null, `Excel'den ${result.count} hukuk dosyası yüklendi`);
        res.status(HTTP_STATUS.CREATED).json(result);
    });

    /* --------------------------- Dava alt kayıtları -------------------------- */

    addNote = this.change(AuditAction.CREATE, "Son durum notu eklendi", (a, id, input: never) =>
        this.service.addNote(a, id, input),
    );
    updateNote = this.change(AuditAction.UPDATE, "Son durum notu güncellendi", (a, id, input: never) =>
        this.service.updateNote(a, id, input),
    );
    deleteNote = this.change(AuditAction.DELETE, "Son durum notu kaldırıldı", (a, id) => this.service.deleteNote(a, id));

    addHearing = this.change(AuditAction.CREATE, "Duruşma eklendi", (a, id, input: never) =>
        this.service.addHearing(a, id, input),
    );
    updateHearing = this.change(AuditAction.UPDATE, "Duruşma güncellendi", (a, id, input: never) =>
        this.service.updateHearing(a, id, input),
    );
    deleteHearing = this.change(AuditAction.DELETE, "Duruşma kaldırıldı", (a, id) => this.service.deleteHearing(a, id));

    addDeadline = this.change(AuditAction.CREATE, "Son tarih eklendi", (a, id, input: never) =>
        this.service.addDeadline(a, id, input),
    );
    updateDeadline = this.change(AuditAction.UPDATE, "Son tarih güncellendi", (a, id, input: never) =>
        this.service.updateDeadline(a, id, input),
    );
    deleteDeadline = this.change(AuditAction.DELETE, "Son tarih kaldırıldı", (a, id) =>
        this.service.deleteDeadline(a, id),
    );

    addExpense = this.change(AuditAction.CREATE, "Masraf eklendi", (a, id, input: never) =>
        this.service.addExpense(a, id, input),
    );
    updateExpense = this.change(AuditAction.UPDATE, "Masraf güncellendi", (a, id, input: never) =>
        this.service.updateExpense(a, id, input),
    );
    deleteExpense = this.change(AuditAction.DELETE, "Masraf kaldırıldı", (a, id) => this.service.deleteExpense(a, id));

    /* -------------------------------- Belgeler ------------------------------- */

    addDocument = handle<{ id: string; type: LegalDocumentTypeValue }>(async (req, res) => {
        const item = await this.service.addDocument(
            this.actorOf(req),
            Number(req.params.id),
            req.params.type,
            req.file,
        );
        await this.log(req, AuditAction.CREATE, item.id, `Belge yüklendi: ${caseLabel(item)}`);
        res.status(HTTP_STATUS.OK).json({ case: item });
    });

    deleteDocument = this.change(AuditAction.DELETE, "Belge kaldırıldı", (a, id) => this.service.deleteDocument(a, id));

    /** PDF ve görseller tarayıcıda açılır, Word dosyaları iner */
    downloadFile = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
        try {
            const file = await this.service.getFile(this.actorOf(req), Number(req.params.id));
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

    /* ---------------------------------- Excel --------------------------------- */

    exportExcel = handle(async (req, res) => {
        const { ids } = req.body as { ids: number[] };
        const buffer = await this.service.exportCases(this.actorOf(req), ids);
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", 'attachment; filename="hukuk-dosyalari.xlsx"');
        res.setHeader("Cache-Control", "private, no-store");
        res.status(HTTP_STATUS.OK).send(buffer);
    });
}
