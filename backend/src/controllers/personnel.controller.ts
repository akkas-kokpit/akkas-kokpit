import type { NextFunction, Request, Response } from "express";

import type {
    Actor,
    PersonnelService,
    PersonnelAssetInput,
    UpdatePersonnelAssetInput,
} from "../services/personnel.service.js";
import { auditLogService } from "../services/audit-log.service.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import type {
    CreateGmailAccountInput,
    DependentInput,
    EmergencyContactInput,
    GmailPasswordInput,
    OutlookPasswordInput,
    GroupCompanyInput,
    JobTitleInput,
    RevealableField,
    UpdateGmailAccountInput,
    UpdateProfileInput,
    UploadDocumentInput,
} from "../types/personnel.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type UserParams = { id: string };
type GmailAccountParams = { id: string; accountId: string };
type DependentParams = { id: string; dependentId: string };
type ContactParams = { id: string; contactId: string };
type DocumentParams = { id: string; documentId: string };
type AssetParams = { id: string; assetId: string };
function requireActor(req: Request): Actor {
    const user = req.user;

    if (!user?.id || !user.role) {
        throw new Error("Authenticated user information is missing.");
    }

    return { id: user.id, role: user.role, permissions: user.permissions };
}

export class PersonnelController {
    constructor(private readonly personnelService: PersonnelService) { }

    private async writeAuditLog(
        input: Parameters<typeof auditLogService.create>[0],
    ): Promise<void> {
        try {
            await auditLogService.create(input);
        } catch (error) {
            console.error("Personel audit log kaydedilemedi:", error);
        }
    }

    private async logPersonnelChange(
        req: Request,
        action: AuditAction,
        section: string,
        description: string,
    ): Promise<void> {
        await this.writeAuditLog({
            userId: requireActor(req).id,
            action,
            module: AuditModule.PERSONNEL,
            entityId: Number(req.params.id),
            details: `${section}: ${description}`,
            ipAddress: req.ip,
        });
    }

    /* ------------------------------ Profil ------------------------------ */

    getProfile = async (
        req: Request<UserParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const profile = await this.personnelService.getProfile(
                requireActor(req),
                Number(req.params.id),
            );
            res.status(HTTP_STATUS.OK).json({ profile });
        } catch (error) {
            next(error);
        }
    };

    /** Giriş yapan kişinin kendi kartı (hassas bilgiler olmadan) */
    getMyProfile = async (
        req: Request,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const profile = await this.personnelService.getOwnProfile(
                requireActor(req),
            );
            res.status(HTTP_STATUS.OK).json({ profile });
        } catch (error) {
            next(error);
        }
    };

    updateProfile = async (
        req: Request<UserParams, unknown, UpdateProfileInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const profile = await this.personnelService.updateProfile(
                requireActor(req),
                Number(req.params.id),
                req.body,
                req.ip,
            );

            res.status(HTTP_STATUS.OK).json({ profile });
        } catch (error) {
            next(error);
        }
    };

    /* ------------------------ Göster (açık değer) ------------------------ */

    /** Açık değer yanıtları önbelleğe düşmesin */
    private sendSecret(res: Response, value: string): void {
        res.setHeader("Cache-Control", "no-store");
        res.status(HTTP_STATUS.OK).json({ value });
    }

    private revealField =
        (field: RevealableField) =>
            async (
                req: Request<UserParams>,
                res: Response,
                next: NextFunction,
            ): Promise<void> => {
                try {
                    const value = await this.personnelService.reveal(
                        requireActor(req),
                        Number(req.params.id),
                        field,
                    );
                    this.sendSecret(res, value);
                } catch (error) {
                    next(error);
                }
            };

    revealTcNo = this.revealField("TC_NO");
    revealIban = this.revealField("IBAN");
    revealGmailPassword = this.revealField("GMAIL_PASSWORD");
    revealOutlookPassword = this.revealField("OUTLOOK_PASSWORD");

    revealDependentTcNo = async (
        req: Request<DependentParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const value = await this.personnelService.revealDependentTcNo(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.dependentId),
            );
            this.sendSecret(res, value);
        } catch (error) {
            next(error);
        }
    };

    listSensitiveLogs = async (
        req: Request<UserParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const logs = await this.personnelService.listSensitiveLogs(
                requireActor(req),
                Number(req.params.id),
            );
            res.status(HTTP_STATUS.OK).json({ logs });
        } catch (error) {
            next(error);
        }
    };

    /* ------------------------ Çoklu Gmail hesapları ------------------------ */

    addGmailAccount = async (
        req: Request<UserParams, unknown, CreateGmailAccountInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const account = await this.personnelService.addGmailAccount(
                requireActor(req),
                Number(req.params.id),
                req.body,
            );

            await this.logPersonnelChange(
                req, AuditAction.CREATE, "Gmail Hesapları",
                `Yeni Gmail hesabı oluşturuldu. ` +
                `E-posta adresi: ${account.email}. ` +
                `Şifre: ${account.hasPassword ? "Şifre kaydedildi" : "Şifre girilmedi"}. ` +
                `Hesap ID: ${account.id}.`,
            );

            res.status(HTTP_STATUS.CREATED).json({ account });
        } catch (error) {
            next(error);
        }
    };

    updateGmailAccount = async (
        req: Request<GmailAccountParams, unknown, UpdateGmailAccountInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const previousProfile = await this.personnelService.getProfile(
                requireActor(req),
                Number(req.params.id),
            );

            const previousAccount = previousProfile.gmailAccounts.find(
                (item) => item.id === Number(req.params.accountId),
            );

            const account = await this.personnelService.updateGmailAccount(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.accountId),
                req.body,
            );

            if (previousAccount && previousAccount.email !== account.email) {
                await this.logPersonnelChange(
                    req,
                    AuditAction.UPDATE,
                    "Gmail Hesapları",
                    `Hesap ID: ${account.id}. E-posta adresi değiştirildi. ` +
                    `Önceki: ${previousAccount.email} → Yeni: ${account.email}.`,
                );
            }

            res.status(HTTP_STATUS.OK).json({ account });
        } catch (error) {
            next(error);
        }
    };

    deleteGmailAccount = async (
        req: Request<GmailAccountParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            await this.personnelService.deleteGmailAccount(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.accountId),
            );

            await this.logPersonnelChange(
                req, AuditAction.DELETE, "Gmail Hesapları",
                `Gmail hesabı silindi. Hesap ID: ${req.params.accountId}.`,
            );

            res.status(HTTP_STATUS.OK).json({ ok: true });
        } catch (error) {
            next(error);
        }
    };

    revealGmailAccountPassword = async (
        req: Request<GmailAccountParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const value = await this.personnelService.revealGmailAccountPassword(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.accountId),
            );
            this.sendSecret(res, value);
        } catch (error) {
            next(error);
        }
    };

    /* --------------------------- Gmail şifresi -------------------------- */

    setGmailPassword = async (
        req: Request<UserParams, unknown, GmailPasswordInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            await this.personnelService.setGmailPassword(
                requireActor(req),
                Number(req.params.id),
                req.body.password,
            );
            res.status(HTTP_STATUS.OK).json({ ok: true });
        } catch (error) {
            next(error);
        }
    };

    /* -------------------------- Outlook şifresi -------------------------- */

    setOutlookPassword = async (
        req: Request<UserParams, unknown, OutlookPasswordInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            await this.personnelService.setOutlookPassword(
                requireActor(req),
                Number(req.params.id),
                req.body.password,
            );

            res.status(HTTP_STATUS.OK).json({ ok: true });
        } catch (error) {
            next(error);
        }
    };

    /* ------------------------------- Aile ------------------------------- */

    addDependent = async (
        req: Request<UserParams, unknown, DependentInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const dependent = await this.personnelService.addDependent(
                requireActor(req),
                Number(req.params.id),
                req.body,
            );

            await this.logPersonnelChange(
                req, AuditAction.CREATE, "Aile Bilgileri",
                `Aile üyesi eklendi. Kayıt ID: ${dependent.id}.`,
            );

            res.status(HTTP_STATUS.CREATED).json({ dependent });
        } catch (error) {
            next(error);
        }
    };

    updateDependent = async (
        req: Request<DependentParams, unknown, Partial<DependentInput>>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const dependent = await this.personnelService.updateDependent(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.dependentId),
                req.body,
            );

            await this.logPersonnelChange(
                req, AuditAction.UPDATE, "Aile Bilgileri",
                `Aile üyesi güncellendi. Kayıt ID: ${dependent.id}.`,
            );

            res.status(HTTP_STATUS.OK).json({ dependent });
        } catch (error) {
            next(error);
        }
    };

    deleteDependent = async (
        req: Request<DependentParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            await this.personnelService.deleteDependent(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.dependentId),
            );

            await this.logPersonnelChange(
                req, AuditAction.DELETE, "Aile Bilgileri",
                `Aile üyesi silindi. Kayıt ID: ${req.params.dependentId}.`,
            );

            res.status(HTTP_STATUS.OK).json({ ok: true });
        } catch (error) {
            next(error);
        }
    };

    /* ---------------------------- Acil durum ---------------------------- */

    addEmergencyContact = async (
        req: Request<UserParams, unknown, EmergencyContactInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const contact = await this.personnelService.addEmergencyContact(
                requireActor(req),
                Number(req.params.id),
                req.body,
            );

            await this.logPersonnelChange(
                req, AuditAction.CREATE, "Acil Durum Kişileri",
                `Acil durum kişisi eklendi. Kayıt ID: ${contact.id}.`,
            );

            res.status(HTTP_STATUS.CREATED).json({ contact });
        } catch (error) {
            next(error);
        }
    };

    updateEmergencyContact = async (
        req: Request<ContactParams, unknown, Partial<EmergencyContactInput>>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const contact = await this.personnelService.updateEmergencyContact(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.contactId),
                req.body,
            );

            await this.logPersonnelChange(
                req, AuditAction.UPDATE, "Acil Durum Kişileri",
                `Acil durum kişisi güncellendi. Kayıt ID: ${contact.id}.`,
            );

            res.status(HTTP_STATUS.OK).json({ contact });
        } catch (error) {
            next(error);
        }
    };

    deleteEmergencyContact = async (
        req: Request<ContactParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            await this.personnelService.deleteEmergencyContact(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.contactId),
            );

            await this.logPersonnelChange(
                req, AuditAction.DELETE, "Acil Durum Kişileri",
                `Acil durum kişisi silindi. Kayıt ID: ${req.params.contactId}.`,
            );

            res.status(HTTP_STATUS.OK).json({ ok: true });
        } catch (error) {
            next(error);
        }
    };


    /* -------------------------- Zimmet Bilgileri -------------------------- */

    // Tüm personelin zimmetlerini listele
    listAllAssets = async (
        req: Request,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const assets = await this.personnelService.listAllAssets(
                requireActor(req),
            );

            res.setHeader("Cache-Control", "private, no-store");
            res.status(HTTP_STATUS.OK).json({ assets });
        } catch (error) {
            next(error);
        }
    };

    // Tek personelin zimmetlerini listele


    listAssets = async (
        req: Request<UserParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const assets = await this.personnelService.listAssets(
                requireActor(req),
                Number(req.params.id),
            );

            res.status(HTTP_STATUS.OK).json({ assets });
        } catch (error) {
            next(error);
        }
    };

    addAsset = async (
        req: Request<UserParams, unknown, PersonnelAssetInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const asset = await this.personnelService.addAsset(
                requireActor(req),
                Number(req.params.id),
                req.body,
            );

            await this.logPersonnelChange(
                req, AuditAction.CREATE, "Zimmet Bilgileri",
                `Yeni zimmet eklendi. Zimmet ID: ${asset.id}.`,
            );

            res.status(HTTP_STATUS.CREATED).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    updateAsset = async (
        req: Request<AssetParams, unknown, UpdatePersonnelAssetInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const asset = await this.personnelService.updateAsset(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.assetId),
                req.body,
            );

            await this.logPersonnelChange(
                req, AuditAction.UPDATE, "Zimmet Bilgileri",
                `Zimmet güncellendi. Zimmet ID: ${asset.id}.`,
            );

            res.status(HTTP_STATUS.OK).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    /** Zimmet kaydına PDF, Word veya görsel tutanak yükler. */
    uploadAssetReport = async (
        req: Request<AssetParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const asset = await this.personnelService.uploadAssetReport(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.assetId),
                req.file as Express.Multer.File,
            );

            await this.logPersonnelChange(
                req, AuditAction.UPDATE, "Zimmet Bilgileri",
                `Zimmet tutanağı yüklendi veya değiştirildi. Zimmet ID: ${asset.id}.`,
            );

            res.status(HTTP_STATUS.OK).json({ asset });
        } catch (error) {
            next(error);
        }
    };

    /** Zimmet tutanağını yetki kontrolünden sonra görüntüler veya indirir. */
    downloadAssetReport = async (
        req: Request<AssetParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const file = await this.personnelService.getAssetReportFile(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.assetId),
            );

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

    /* ----------------------------- Evraklar ----------------------------- */

    /** multipart: "file" + type, title, validUntil alanları */
    uploadDocument = async (
        req: Request<UserParams, unknown, UploadDocumentInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const document = await this.personnelService.uploadDocument(
                requireActor(req),
                Number(req.params.id),
                req.file as Express.Multer.File,
                req.body ?? {},
            );

            await this.logPersonnelChange(
                req, AuditAction.CREATE, "Personel Evrakları",
                `Yeni evrak yüklendi. Evrak ID: ${document.id}.`,
            );

            res.status(HTTP_STATUS.CREATED).json({ document });
        } catch (error) {
            next(error);
        }
    };

    deleteDocument = async (
        req: Request<DocumentParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            await this.personnelService.deleteDocument(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.documentId),
            );

            await this.logPersonnelChange(
                req, AuditAction.DELETE, "Personel Evrakları",
                `Evrak silindi. Evrak ID: ${req.params.documentId}.`,
            );

            res.status(HTTP_STATUS.OK).json({ ok: true });
        } catch (error) {
            next(error);
        }
    };

    /** Dosyayı açar: PDF ve görseller tarayıcıda gösterilir, diğerleri indirilir. */
    downloadDocument = async (
        req: Request<DocumentParams>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const file = await this.personnelService.getDocumentFile(
                requireActor(req),
                Number(req.params.id),
                Number(req.params.documentId),
            );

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

    /* -------------------------- Firma / unvan --------------------------- */

    listCompanies = async (
        _req: Request,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const companies = await this.personnelService.listCompanies();
            res.status(HTTP_STATUS.OK).json({ companies });
        } catch (error) {
            next(error);
        }
    };

    createCompany = async (
        req: Request<Record<string, never>, unknown, GroupCompanyInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const company = await this.personnelService.createCompany(req.body);
            res.status(HTTP_STATUS.CREATED).json({ company });
        } catch (error) {
            next(error);
        }
    };

    listJobTitles = async (
        _req: Request,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const jobTitles = await this.personnelService.listJobTitles();
            res.status(HTTP_STATUS.OK).json({ jobTitles });
        } catch (error) {
            next(error);
        }
    };

    createJobTitle = async (
        req: Request<Record<string, never>, unknown, JobTitleInput>,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const jobTitle = await this.personnelService.createJobTitle(req.body);
            res.status(HTTP_STATUS.CREATED).json({ jobTitle });
        } catch (error) {
            next(error);
        }
    };
}