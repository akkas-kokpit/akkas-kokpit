import { prisma } from "../config/env.js";
import {
    auditLogService,
    type CreateAuditLogInput,
} from "../services/audit-log.service.js";

/**
 * İşlem kaydı (audit log) yazar. Kayıt yazılamazsa yalnızca konsola düşer;
 * kullanıcının yaptığı asıl işlem hiçbir zaman bu yüzden başarısız olmaz.
 */
export async function writeAudit(input: CreateAuditLogInput): Promise<void> {
    try {
        await auditLogService.create(input);
    } catch (error) {
        console.error(
            `İşlem kaydı yazılamadı (${input.module} ${input.action}):`,
            error,
        );
    }
}

/** Date ya da "YYYY-AA-GG" → "gg.aa.yyyy" */
export function auditDate(value: Date | string | null | undefined): string {
    if (!value) return "-";
    const iso = value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
    const [y, m, d] = iso.split("-");
    return y && m && d ? `${d}.${m}.${y}` : String(value);
}

/** Kaydın kime ait olduğunu yazmak için ad soyad */
export async function auditUserName(userId: number | null | undefined): Promise<string> {
    if (!userId) return "-";
    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { firstName: true, lastName: true },
        });
        return user ? `${user.firstName} ${user.lastName}` : `#${userId}`;
    } catch {
        return `#${userId}`;
    }
}

/**
 * "İzin #12: Ahmet Yılmaz, 03.12.2026 – 05.12.2026"
 * KVKK: izin türü yazılmaz (hastalık izni sağlık verisidir); gerekirse izin kaydından bakılır.
 */
export async function auditLeaveSummary(leaveId: number): Promise<string> {
    try {
        const leave = await prisma.userLeave.findUnique({
            where: { id: leaveId },
            select: {
                startDate: true,
                endDate: true,
                user: { select: { firstName: true, lastName: true } },
            },
        });
        if (!leave) return `İzin #${leaveId}`;
        const range =
            auditDate(leave.startDate) === auditDate(leave.endDate)
                ? auditDate(leave.startDate)
                : `${auditDate(leave.startDate)} – ${auditDate(leave.endDate)}`;
        return `İzin #${leaveId}: ${leave.user.firstName} ${leave.user.lastName}, ${range}`;
    } catch {
        return `İzin #${leaveId}`;
    }
}

/** İki listenin farkı: "eklenen: a, b; çıkarılan: c" (değişiklik yoksa boş) */
export function auditListDiff(
    before: readonly string[],
    after: readonly string[],
    labels: { added: string; removed: string } = { added: "eklenen", removed: "çıkarılan" },
): string {
    const added = after.filter((item) => !before.includes(item));
    const removed = before.filter((item) => !after.includes(item));
    const parts: string[] = [];
    if (added.length) parts.push(`${labels.added}: ${added.join(", ")}`);
    if (removed.length) parts.push(`${labels.removed}: ${removed.join(", ")}`);
    return parts.join("; ");
}

/** "Ad (eski → yeni)" ya da değişmediyse boş */
export function auditChange(label: string, before: unknown, after: unknown): string {
    const show = (value: unknown) =>
        value === null || value === undefined || value === "" ? "Boş" : String(value);
    return show(before) === show(after) ? "" : `${label} (${show(before)} → ${show(after)})`;
}

/** Boş parçaları atıp birleştirir */
export function auditJoin(parts: Array<string | null | undefined | false>, separator = "; "): string {
    return parts.filter(Boolean).join(separator);
}

function auditValue(value: unknown): string {
    if (value === null || value === undefined || value === "") return "Boş";
    if (value instanceof Date) return auditDate(value);
    if (Array.isArray(value)) return value.length ? value.join(", ") : "Boş";
    if (typeof value === "boolean") return value ? "Evet" : "Hayır";
    const text = String(value);
    return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}

/**
 * İki kayıt arasında değişen alanlar: "Firma (A → B), Telefon değişti".
 * Sadece labels'ta adı verilen alanlara bakılır. Uzun metinler kısaltılır.
 * KVKK: hidden'daki alanların (telefon, e-posta, kişi adı, serbest not)
 * değeri yazılmaz, yalnızca değiştiği yazılır.
 */
export function auditFieldChanges<T extends Record<string, unknown>>(
    before: T | null | undefined,
    after: T | null | undefined,
    labels: Partial<Record<keyof T, string>>,
    hidden: ReadonlyArray<keyof T> = [],
): string {
    if (!before || !after) return "";
    const changes: string[] = [];
    for (const [key, label] of Object.entries(labels) as Array<[keyof T, string]>) {
        const from = auditValue(before[key]);
        const to = auditValue(after[key]);
        if (from === to) continue;
        changes.push(hidden.includes(key) ? `${label} değişti` : `${label} (${from} → ${to})`);
    }
    return changes.join(", ");
}
