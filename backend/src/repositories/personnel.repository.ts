import type {
    Prisma,
    SensitiveAction,
    SensitiveField,
} from "../generated/prisma/client.js";

import { prisma } from "../config/env.js";

const profileInclude = {
    company: true,
    jobTitle: true,
    dependents: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
    emergencyContacts: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
    gmailAccounts: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    },
    documents: {
        where: { deletedAt: null },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: {
            uploadedBy: { select: { id: true, firstName: true, lastName: true } },
        },
    },
} satisfies Prisma.PersonnelProfileInclude;

export type ProfileWithRelations = Prisma.PersonnelProfileGetPayload<{
    include: typeof profileInclude;
}>;

export type DependentRow = ProfileWithRelations["dependents"][number];
export type DocumentRow = ProfileWithRelations["documents"][number];
export type GmailAccountRow = ProfileWithRelations["gmailAccounts"][number];

const documentInclude = profileInclude.documents.include;

/** Hassas alan kaydı. Değerin kendisi asla yazılmaz. */
export type SensitiveLogEntry = {
    viewerId: number;
    targetUserId: number;
    field: SensitiveField;
    action: SensitiveAction;
    dependentId?: number | null;
    documentId?: number | null;
    gmailAccountId?: number | null;
};

export type SensitiveSecrets = {
    tcNoEnc: string | null;
    ibanEnc: string | null;
    gmailPasswordEnc: string | null;
    outlookPasswordEnc: string | null;
};

export class PersonnelRepository {
    /* ----------------------------- Profil ----------------------------- */

    async findProfile(userId: number): Promise<ProfileWithRelations | null> {
        return prisma.personnelProfile.findUnique({
            where: { userId },
            include: profileInclude,
        });
    }

    async findSecrets(userId: number): Promise<SensitiveSecrets | null> {
        return prisma.personnelProfile.findUnique({
            where: { userId },
            select: {
                tcNoEnc: true,
                ibanEnc: true,
                gmailPasswordEnc: true,
                outlookPasswordEnc: true,
            },
        });
    }

    /** Profil güncellemesi ve hassas alan kayıtları tek işlemde: biri olmazsa ikisi de olmaz. */
    async saveProfile(
        userId: number,
        data: Prisma.PersonnelProfileUncheckedUpdateInput,
        logs: SensitiveLogEntry[],
        audit?: { actorId: number; ipAddress?: string },
    ): Promise<ProfileWithRelations> {
        return prisma.$transaction(async (tx) => {
            const before = await tx.personnelProfile.findUnique({
                where: { userId },
                include: {
                    company: true,
                    jobTitle: true,
                },
            });
            const profile = await tx.personnelProfile.upsert({
                where: { userId },
                create: {
                    ...(data as Prisma.PersonnelProfileUncheckedCreateInput),
                    userId,
                },
                update: data,
                include: profileInclude,
            });
            if (logs.length) await tx.sensitiveAccessLog.createMany({ data: logs });

            if (audit) {

                const fields = [
                    // Genel Bilgiler
                    { key: "maidenName", label: "Kızlık soyadı", section: "Genel Bilgiler", sensitive: true },
                    { key: "birthDate", label: "Doğum tarihi", section: "Genel Bilgiler", sensitive: true },
                    { key: "gender", label: "Cinsiyet", section: "Genel Bilgiler", sensitive: true },
                    { key: "maritalStatus", label: "Medeni durum", section: "Genel Bilgiler", sensitive: true },
                    { key: "bloodType", label: "Kan grubu", section: "Genel Bilgiler", sensitive: true },

                    // Kurum Bilgileri
                    { key: "companyId", label: "Şirket", section: "Kurum Bilgileri", sensitive: false },
                    { key: "jobTitleId", label: "Unvan", section: "Kurum Bilgileri", sensitive: false },
                    { key: "employmentStatus", label: "Çalışma durumu", section: "Kurum Bilgileri", sensitive: false },

                    { key: "companyGmail", label: "Şirket Gmail", section: "İletişim Bilgileri", sensitive: false },
                    { key: "extension", label: "Dahili telefon", section: "İletişim Bilgileri", sensitive: false },
                    { key: "personalEmail", label: "Şahsi e-posta", section: "İletişim Bilgileri", sensitive: false },
                    { key: "personalPhone", label: "Şahsi telefon", section: "İletişim Bilgileri", sensitive: false },

                    // İş Bilgileri
                    { key: "actualStartDate", label: "Fiilî işe giriş tarihi", section: "İş Bilgileri", sensitive: false },
                    { key: "officialStartDate", label: "Resmî işe giriş tarihi", section: "İş Bilgileri", sensitive: false },
                    { key: "leaveDate", label: "İşten ayrılış tarihi", section: "İş Bilgileri", sensitive: false },
                    { key: "leaveReason", label: "İşten ayrılış nedeni", section: "İş Bilgileri", sensitive: true },
                    { key: "hasBes", label: "BES", section: "İş Bilgileri", sensitive: false },
                    { key: "hasIep", label: "İEP", section: "İş Bilgileri", sensitive: false },
                    { key: "hasMesem", label: "MESEM", section: "İş Bilgileri", sensitive: false },

                    // Özlük Bilgileri
                    { key: "address", label: "Adres", section: "Özlük Bilgileri", sensitive: true },
                ] as const;


                const formatValue = (value: unknown): string | null => {
                    if (value == null) return null;
                    if (value instanceof Date) {
                        return value.toISOString().slice(0, 10);
                    }
                    return String(value);
                };

                const labels: Record<string, string> = {
                    MALE: "Erkek",
                    FEMALE: "Kadın",
                    SINGLE: "Bekâr",
                    MARRIED: "Evli",
                    AB_POS: "AB Rh (+)",
                    AB_NEG: "AB Rh (-)",
                    A_POS: "A Rh (+)",
                    A_NEG: "A Rh (-)",
                    B_POS: "B Rh (+)",
                    B_NEG: "B Rh (-)",
                    O_POS: "0 Rh (+)",
                    O_NEG: "0 Rh (-)",
                    WORKING: "Çalışıyor",
                    LEFT: "İşten ayrıldı",
                    true: "Evet",
                    false: "Hayır",
                };

                const formatLogValue = (value: string | null): string =>
                    value === null ? "Boş" : (labels[value] ?? value);

                const changes = fields.flatMap(({ key, label, section }) => {
                    let oldValue = formatValue(before?.[key]);
                    let newValue = formatValue(profile[key]);

                    if (key === "companyId") {
                        oldValue = before?.company?.name ?? null;
                        newValue = profile.company?.name ?? null;
                    }

                    if (key === "jobTitleId") {
                        oldValue = before?.jobTitle?.nameTr ?? null;
                        newValue = profile.jobTitle?.nameTr ?? null;
                    }

                    if (oldValue === newValue) return [];

                    return [{
                        section,
                        field: label,
                        old: oldValue,
                        new: newValue,
                    }];
                });


                if (changes.length > 0) {
                    const description = changes
                        .map((change) => {
                            const oldValue = formatLogValue(change.old);
                            const newValue = formatLogValue(change.new);

                            return `${change.section}: ${change.field} (${oldValue} → ${newValue}) olarak güncellendi.`;
                        })
                        .join(" ");

                    await tx.auditLog.create({
                        data: {
                            userId: audit.actorId,
                            action: "UPDATE",
                            module: "PERSONNEL",
                            entityId: String(userId),
                            details: description,
                            ipAddress: audit.ipAddress ?? null,
                        },
                    });
                }

            }

            return profile;
        });
    }

    /** Aile / acil durum eklenmeden önce profil satırının var olmasını sağlar. */
    async ensureProfile(userId: number, actorId: number): Promise<void> {
        await prisma.personnelProfile.upsert({
            where: { userId },
            create: { userId, updatedById: actorId },
            update: {},
        });
    }

    async touchProfile(userId: number, actorId: number): Promise<void> {
        await prisma.personnelProfile.update({
            where: { userId },
            data: { updatedById: actorId },
        });
    }

    async log(entry: SensitiveLogEntry): Promise<void> {
        await prisma.sensitiveAccessLog.create({ data: entry });
    }

    async findLogs(targetUserId: number, take = 100) {
        const rows = await prisma.sensitiveAccessLog.findMany({
            where: { targetUserId },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take,
            include: {
                viewer: {
                    select: { id: true, firstName: true, lastName: true },
                },
            },
        });

        const targetUser = await prisma.user.findUnique({
            where: { id: targetUserId },
            select: { id: true, firstName: true, lastName: true },
        });

        const accountIds = [
            ...new Set(
                rows
                    .map((r) => r.gmailAccountId)
                    .filter((id): id is number => id !== null)
            ),
        ];

        const accounts = await prisma.personnelGmailAccount.findMany({
            where: {
                id: { in: accountIds },
                userId: targetUserId,
            },
            select: { id: true, email: true },
        });

        const accountMap = new Map(
            accounts.map((account) => [account.id, account])
        );

        return rows.map((row) => ({
            ...row,
            targetUser,
            gmailAccount: row.gmailAccountId !== null
                ? accountMap.get(row.gmailAccountId) ?? null
                : null,
        }));
    }

    /* ------------------------ Çoklu Gmail hesapları ------------------------ */

    async findGmailAccount(userId: number, accountId: number) {
        return prisma.personnelGmailAccount.findFirst({
            where: { id: accountId, userId },
        });
    }

    async createGmailAccount(
        userId: number,
        actorId: number,
        email: string,
        passwordEnc: string | null,
    ): Promise<GmailAccountRow> {
        return prisma.$transaction(async (tx) => {
            const last = await tx.personnelGmailAccount.findFirst({
                where: { userId },
                orderBy: [{ sortOrder: "desc" }, { id: "desc" }],
                select: { sortOrder: true },
            });

            const account = await tx.personnelGmailAccount.create({
                data: {
                    userId,
                    email,
                    passwordEnc,
                    passwordUpdatedAt: passwordEnc ? new Date() : null,
                    sortOrder: (last?.sortOrder ?? -1) + 1,
                },
            });

            if (passwordEnc) {
                await tx.sensitiveAccessLog.create({
                    data: {
                        viewerId: actorId,
                        targetUserId: userId,
                        gmailAccountId: account.id,
                        field: "GMAIL_PASSWORD",
                        action: "UPDATE",
                    },
                });
            }

            await tx.personnelProfile.update({
                where: { userId },
                data: { updatedById: actorId },
            });

            return account;
        });
    }

    async updateGmailAccount(
        userId: number,
        accountId: number,
        actorId: number,
        data: Prisma.PersonnelGmailAccountUncheckedUpdateInput,
        action: SensitiveAction | null,
    ): Promise<GmailAccountRow> {
        return prisma.$transaction(async (tx) => {
            const account = await tx.personnelGmailAccount.update({
                where: { id: accountId, userId },
                data,
            });

            if (action) {
                await tx.sensitiveAccessLog.create({
                    data: {
                        viewerId: actorId,
                        targetUserId: userId,
                        gmailAccountId: accountId,
                        field: "GMAIL_PASSWORD",
                        action,
                    },
                });
            }

            await tx.personnelProfile.update({
                where: { userId },
                data: { updatedById: actorId },
            });

            return account;
        });
    }

    async deleteGmailAccount(
        userId: number,
        accountId: number,
        actorId: number,
        hadPassword: boolean,
    ): Promise<void> {
        await prisma.$transaction(async (tx) => {
            await tx.personnelGmailAccount.delete({
                where: { id: accountId, userId },
            });

            if (hadPassword) {
                await tx.sensitiveAccessLog.create({
                    data: {
                        viewerId: actorId,
                        targetUserId: userId,
                        gmailAccountId: accountId,
                        field: "GMAIL_PASSWORD",
                        action: "CLEAR",
                    },
                });
            }

            await tx.personnelProfile.update({
                where: { userId },
                data: { updatedById: actorId },
            });
        });
    }

    /* ------------------------------ Aile ------------------------------ */

    async findDependent(userId: number, id: number): Promise<DependentRow | null> {
        return prisma.dependent.findFirst({ where: { id, userId } });
    }

    async nextDependentOrder(userId: number): Promise<number> {
        const last = await prisma.dependent.findFirst({
            where: { userId },
            orderBy: { sortOrder: "desc" },
            select: { sortOrder: true },
        });
        return (last?.sortOrder ?? -1) + 1;
    }

    async createDependent(
        data: Prisma.DependentUncheckedCreateInput,
        log: Omit<SensitiveLogEntry, "dependentId"> | null,
    ): Promise<DependentRow> {
        return prisma.$transaction(async (tx) => {
            const row = await tx.dependent.create({ data });
            if (log) {
                await tx.sensitiveAccessLog.create({
                    data: { ...log, dependentId: row.id },
                });
            }
            return row;
        });
    }

    async updateDependent(
        id: number,
        data: Prisma.DependentUncheckedUpdateInput,
        log: SensitiveLogEntry | null,
    ): Promise<DependentRow> {
        return prisma.$transaction(async (tx) => {
            const row = await tx.dependent.update({ where: { id }, data });
            if (log) await tx.sensitiveAccessLog.create({ data: log });
            return row;
        });
    }

    async deleteDependent(
        id: number,
        log: SensitiveLogEntry | null,
    ): Promise<void> {
        await prisma.$transaction(async (tx) => {
            await tx.dependent.delete({ where: { id } });
            if (log) await tx.sensitiveAccessLog.create({ data: log });
        });
    }

    /* --------------------------- Acil durum --------------------------- */

    async findEmergencyContact(userId: number, id: number) {
        return prisma.emergencyContact.findFirst({ where: { id, userId } });
    }

    async nextEmergencyContactOrder(userId: number): Promise<number> {
        const last = await prisma.emergencyContact.findFirst({
            where: { userId },
            orderBy: { sortOrder: "desc" },
            select: { sortOrder: true },
        });
        return (last?.sortOrder ?? -1) + 1;
    }

    async createEmergencyContact(
        data: Prisma.EmergencyContactUncheckedCreateInput,
    ) {
        return prisma.emergencyContact.create({ data });
    }

    async updateEmergencyContact(
        id: number,
        data: Prisma.EmergencyContactUncheckedUpdateInput,
    ) {
        return prisma.emergencyContact.update({ where: { id }, data });
    }

    async deleteEmergencyContact(id: number): Promise<void> {
        await prisma.emergencyContact.delete({ where: { id } });
    }

    /* ----------------------------- Evraklar ---------------------------- */

    /** Silinmiş evraklar bulunmaz. */
    async findDocument(userId: number, id: number): Promise<DocumentRow | null> {
        return prisma.personnelDocument.findFirst({
            where: { id, userId, deletedAt: null },
            include: documentInclude,
        });
    }

    /** Evrak ve yükleme kaydı tek işlemde. */
    async createDocument(
        data: Prisma.PersonnelDocumentUncheckedCreateInput,
        log: Omit<SensitiveLogEntry, "documentId">,
    ): Promise<DocumentRow> {
        return prisma.$transaction(async (tx) => {
            const row = await tx.personnelDocument.create({
                data,
                include: documentInclude,
            });
            await tx.sensitiveAccessLog.create({
                data: { ...log, documentId: row.id },
            });
            return row;
        });
    }

    /** Evrak kayıttan düşmez, silindi olarak işaretlenir. */
    async softDeleteDocument(
        id: number,
        actorId: number,
        log: SensitiveLogEntry,
    ): Promise<void> {
        await prisma.$transaction(async (tx) => {
            await tx.personnelDocument.update({
                where: { id },
                data: { deletedAt: new Date(), deletedById: actorId },
            });
            await tx.sensitiveAccessLog.create({ data: log });
        });
    }

    /* ------------------------- Firma / unvan -------------------------- */

    async findCompanies() {
        return prisma.groupCompany.findMany({
            where: { isActive: true },
            orderBy: { name: "asc" },
        });
    }

    async findCompanyById(id: number) {
        return prisma.groupCompany.findUnique({ where: { id } });
    }

    async createCompany(name: string) {
        return prisma.groupCompany.create({ data: { name } });
    }

    async findJobTitles() {
        return prisma.jobTitle.findMany({
            where: { isActive: true },
            orderBy: { nameTr: "asc" },
        });
    }

    async findJobTitleById(id: number) {
        return prisma.jobTitle.findUnique({ where: { id } });
    }

    async createJobTitle(nameTr: string, nameEn: string | null) {
        return prisma.jobTitle.create({ data: { nameTr, nameEn } });
    }


    /* -------------------------- Zimmet Bilgileri -------------------------- */

    /** Tüm personelin zimmet kayıtlarını listeler. */
    async findAllAssets() {
        const assets = await prisma.personnelAsset.findMany({
            orderBy: [
                { receivedAt: "desc" },
                { id: "desc" },
            ],
        });

        const userIds = [...new Set(assets.map((asset) => asset.userId))];

        const users = await prisma.user.findMany({
            where: { id: { in: userIds } },
            select: {
                id: true,
                firstName: true,
                lastName: true,
            },
        });

        const userMap = new Map(users.map((user) => [user.id, user]));

        return assets.map((asset) => ({
            asset,
            person: userMap.get(asset.userId) ?? null,
        }));
    }


    /** Personele ait tüm zimmetleri listeler. */
    async findAssets(userId: number) {
        return prisma.personnelAsset.findMany({
            where: { userId },
            orderBy: [
                { receivedAt: "desc" },
                { id: "desc" },
            ],
        });
    }

    /** Belirli bir zimmet kaydını bulur. */
    async findAsset(userId: number, assetId: number) {
        return prisma.personnelAsset.findFirst({
            where: {
                id: assetId,
                userId,
            },
        });
    }

    /** Yeni zimmet kaydı oluşturur. */
    async createAsset(
        data: Prisma.PersonnelAssetUncheckedCreateInput,
    ) {
        return prisma.personnelAsset.create({ data });
    }

    /** Zimmet bilgilerini günceller. */
    async updateAsset(
        userId: number,
        assetId: number,
        data: Prisma.PersonnelAssetUncheckedUpdateInput,
    ) {
        return prisma.personnelAsset.update({
            where: {
                id: assetId,
                userId,
            },
            data,
        });
    }

}