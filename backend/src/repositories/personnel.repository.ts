import type {
    PersonnelAccountKind as AccountKind,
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
export type EmergencyContactRow = ProfileWithRelations["emergencyContacts"][number];
export type DocumentRow = ProfileWithRelations["documents"][number];
export type GmailAccountRow = ProfileWithRelations["gmailAccounts"][number];

const documentInclude = profileInclude.documents.include;

/** Mail İmzaları: imzada görünen alanlar (hassas bilgi yok) */
const signatureSelect = {
    id: true,
    firstName: true,
    lastName: true,
    email: true,
    phone: true,
    profile: {
        select: {
            jobTitle: { select: { id: true, nameTr: true, nameEn: true } },
            company: { select: { name: true } },
            // Şirket cebi yoksa imzada şahsi telefon kullanılır
            personalPhone: true,
        },
    },
} satisfies Prisma.UserSelect;

export type SignaturePersonRow = Prisma.UserGetPayload<{
    select: typeof signatureSelect;
}>;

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

/** Ek hesabın şifre kayıtları hangi alana düşer */
const passwordFieldFor = (kind: AccountKind): SensitiveField =>
    kind === "OUTLOOK" ? "OUTLOOK_PASSWORD" : "GMAIL_PASSWORD";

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

    /**
     * Mail İmzaları: aktif ve işten ayrılmamış kişiler (kartı hiç
     * doldurulmamış olanlar dahil). Yalnızca imza alanları seçilir.
     */
    async findSignaturePeople(): Promise<SignaturePersonRow[]> {
        return prisma.user.findMany({
            where: {
                isActive: true,
                OR: [
                    { profile: { is: null } },
                    { profile: { is: { employmentStatus: "WORKING" } } },
                ],
            },
            select: signatureSelect,
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
        });
    }

    /** Mail İmzaları: tek kişinin imza alanları (kaydettikten sonra) */
    async findSignaturePerson(userId: number): Promise<SignaturePersonRow | null> {
        return prisma.user.findUnique({
            where: { id: userId },
            select: signatureSelect,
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
                    { key: "birthDate", label: "Doğum tarihi", section: "Genel Bilgiler", sensitive: true },
                    { key: "gender", label: "Cinsiyet", section: "Genel Bilgiler", sensitive: true },
                    { key: "maritalStatus", label: "Medeni durum", section: "Genel Bilgiler", sensitive: true },

                    // Kurum Bilgileri
                    { key: "companyId", label: "Şirket", section: "Kurum Bilgileri", sensitive: false },
                    { key: "jobTitleId", label: "Unvan", section: "Kurum Bilgileri", sensitive: false },
                    { key: "employmentStatus", label: "Çalışma durumu", section: "Kurum Bilgileri", sensitive: false },

                    { key: "companyGmail", label: "Şirket Gmail", section: "İletişim Bilgileri", sensitive: false },
                    { key: "extension", label: "Dahili telefon", section: "İletişim Bilgileri", sensitive: false },
                    { key: "personalEmails", label: "Şahsi e-posta", section: "İletişim Bilgileri", sensitive: false },
                    { key: "personalPhone", label: "Şahsi telefon", section: "İletişim Bilgileri", sensitive: false },
                    { key: "personalVehiclePlate", label: "Şahsi araç plakası", section: "İletişim Bilgileri", sensitive: false },
                    { key: "personalVehicleModel", label: "Şahsi araç modeli", section: "İletişim Bilgileri", sensitive: false },

                    // İş Bilgileri
                    { key: "officialStartDate", label: "Resmî işe giriş tarihi", section: "İş Bilgileri", sensitive: false },
                    { key: "leaveDate", label: "İşten ayrılış tarihi", section: "İş Bilgileri", sensitive: false },
                    { key: "leaveReason", label: "İşten ayrılış nedeni", section: "İş Bilgileri", sensitive: true },
                    { key: "workType", label: "Çalışma şekli", section: "İş Bilgileri", sensitive: false },
                    { key: "workLocation", label: "Çalışma modeli", section: "İş Bilgileri", sensitive: false },
                    { key: "hasBes", label: "BES", section: "İş Bilgileri", sensitive: false },
                    { key: "hasIep", label: "İEP", section: "İş Bilgileri", sensitive: false },
                    { key: "shiftName", label: "Mesai / vardiya adı", section: "İş Bilgileri", sensitive: false },
                    { key: "shiftStartTime", label: "Mesai başlama saati", section: "İş Bilgileri", sensitive: false },
                    { key: "shiftEndTime", label: "Mesai bitiş saati", section: "İş Bilgileri", sensitive: false },
                    { key: "shiftDailyMinutes", label: "Günlük çalışma süresi (dk)", section: "İş Bilgileri", sensitive: false },

                    // Özlük Bilgileri
                    { key: "address", label: "Adres", section: "Özlük Bilgileri", sensitive: true },
                ] as const;


                const formatValue = (value: unknown): string | null => {
                    if (value == null) return null;
                    if (Array.isArray(value)) return value.length ? value.join(", ") : null;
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
                    WORKING: "Çalışıyor",
                    LEFT: "İşten ayrıldı",
                    FULL_TIME: "Tam zamanlı",
                    PART_TIME: "Yarı zamanlı",
                    CONSULTANT: "Danışman",
                    OFFICE: "Ofis",
                    REMOTE: "Home office",
                    HYBRID: "Hibrit",
                    FIELD: "Saha",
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
            select: { id: true, email: true, kind: true },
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
        kind: AccountKind = "GMAIL",
    ): Promise<GmailAccountRow> {
        return prisma.$transaction(async (tx) => {
            const last = await tx.personnelGmailAccount.findFirst({
                where: { userId, kind },
                orderBy: [{ sortOrder: "desc" }, { id: "desc" }],
                select: { sortOrder: true },
            });

            const account = await tx.personnelGmailAccount.create({
                data: {
                    userId,
                    kind,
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
                        field: passwordFieldFor(kind),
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
                        field: passwordFieldFor(account.kind),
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
            const deleted = await tx.personnelGmailAccount.delete({
                where: { id: accountId, userId },
            });

            if (hadPassword) {
                await tx.sensitiveAccessLog.create({
                    data: {
                        viewerId: actorId,
                        targetUserId: userId,
                        gmailAccountId: accountId,
                        field: passwordFieldFor(deleted.kind),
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

    /** Unvanlar ve her birini kaç kişinin kullandığı (Mail İmzaları formu için) */
    async findJobTitlesWithUsage() {
        return prisma.jobTitle.findMany({
            where: { isActive: true },
            orderBy: { nameTr: "asc" },
            include: { _count: { select: { profiles: true } } },
        });
    }

    /**
     * Unvanın adını düzeltir. Unvanı kullanan her kişinin kayıt geçmişine
     * ne değiştiği yazılır. Unvan yoksa null döner.
     */
    async renameJobTitle(
        id: number,
        nameTr: string,
        nameEn: string | null,
        audit: { actorId: number; ipAddress?: string },
    ) {
        return prisma.$transaction(async (tx) => {
            const before = await tx.jobTitle.findUnique({ where: { id } });
            if (!before) return null;

            const row = await tx.jobTitle.update({
                where: { id },
                data: { nameTr, nameEn },
                include: { _count: { select: { profiles: true } } },
            });

            const changes: string[] = [];
            if (before.nameTr !== nameTr) {
                changes.push(`Unvan (${before.nameTr} → ${nameTr})`);
            }
            if ((before.nameEn ?? null) !== nameEn) {
                changes.push(`Title (EN) (${before.nameEn ?? "Boş"} → ${nameEn ?? "Boş"})`);
            }

            if (changes.length > 0) {
                const users = await tx.personnelProfile.findMany({
                    where: { jobTitleId: id },
                    select: { userId: true },
                });
                if (users.length > 0) {
                    await tx.auditLog.createMany({
                        data: users.map((u) => ({
                            userId: audit.actorId,
                            action: "UPDATE" as const,
                            module: "PERSONNEL" as const,
                            entityId: String(u.userId),
                            details:
                                `Kurum Bilgileri: ${changes.join(", ")} olarak güncellendi ` +
                                `(unvan listesinden düzeltildi; bu unvanı kullanan herkese yansıdı).`,
                            ipAddress: audit.ipAddress ?? null,
                        })),
                    });
                }
            }

            return row;
        });
    }

    /** Kişi, verilen kişinin üyesi olduğu bir ekibin yöneticisi mi? (Team.managerId) */
    async isTeamManagerOf(managerId: number, userId: number): Promise<boolean> {
        const count = await prisma.team.count({
            where: { managerId, members: { some: { userId } } },
        });
        return count > 0;
    }
}
