import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "./http-status.js";

/**
 * Telefon numarasının karşılaştırma anahtarı: yazım biçimi ne olursa olsun
 * ("0 532 123 45 67", "05321234567", "+90 532 123 45 67") son 10 hane.
 * 10 haneden kısa değerler (dahili vb.) karşılaştırılmaz.
 */
export function phoneKey(value: string | null | undefined): string | null {
    let digits = (value ?? "").replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("90")) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    return digits.length === 10 ? digits : null;
}

export type PhoneOwner = {
    userId: number;
    fullName: string;
    /** Numara o kişide hangi alanda kayıtlı */
    kind: "company" | "personal";
};

/**
 * Numara başka bir kişide (şirket cebi ya da şahsi cep olarak) kayıtlı mı?
 * Acil durum ve aile telefonları kontrol edilmez: eşler aynı numarayı yazabilir.
 */
export async function findPhoneOwner(
    value: string | null | undefined,
    exceptUserId?: number,
): Promise<PhoneOwner | null> {
    const key = phoneKey(value);
    if (!key) return null;

    const people = await prisma.user.findMany({
        where: {
            ...(exceptUserId !== undefined ? { id: { not: exceptUserId } } : {}),
            OR: [
                { phone: { not: null } },
                { profile: { is: { personalPhone: { not: null } } } },
            ],
        },
        select: {
            id: true,
            firstName: true,
            lastName: true,
            phone: true,
            profile: { select: { personalPhone: true } },
        },
    });

    // Önce şahsi cep aranır: şirket cebi birden çok kişide olabildiği için
    // (ortak hat) ilk bulunan şirket cebi, başkasının şahsi cebini gizlemesin.
    const fullNameOf = (p: (typeof people)[number]) => `${p.firstName} ${p.lastName}`.trim();
    const personal = people.find((p) => phoneKey(p.profile?.personalPhone) === key);
    if (personal) return { userId: personal.id, fullName: fullNameOf(personal), kind: "personal" };
    const company = people.find((p) => phoneKey(p.phone) === key);
    if (company) return { userId: company.id, fullName: fullNameOf(company), kind: "company" };
    return null;
}

/**
 * Numara başkasına aitse 409 hatası verir; hata, formdaki alanın altında görünür.
 * revealOwner: yetkili ekranlarda (kişi kartı, hesap bilgileri, mail imzaları)
 * kimde kayıtlı olduğu yazılır. Profilim'de kişi başkasının şahsi numarasını
 * öğrenmesin diye isim yalnızca şirket cebi için gösterilir.
 */
export async function assertPhoneAvailable(
    value: string | null | undefined,
    options: {
        exceptUserId?: number;
        field: string;
        revealOwner: boolean;
        /**
         * Ortak hat: numara başkasının şirket cebiyse izin ver. Şirket cebi alanında
         * hep açık (bir şirket cebi birden çok kişide olabilir).
         * Başkasının şahsi cebi hiçbir zaman ortak kullanılamaz.
         */
        allowSharedCompany?: boolean;
    },
): Promise<void> {
    const owner = await findPhoneOwner(value, options.exceptUserId);
    if (!owner) return;
    if (owner.kind === "company" && options.allowSharedCompany) return;

    const where = owner.kind === "company" ? "şirket cebi" : "şahsi cebi";
    const showName = options.revealOwner || owner.kind === "company";
    const message = showName
        ? `Bu numara ${owner.fullName} adlı kişiye ait (${where}).`
        : "Bu numara başka bir kişiye kayıtlı.";

    throw new AppError(message, {
        statusCode: HTTP_STATUS.CONFLICT,
        code: "PHONE_IN_USE",
        errors: [{ field: options.field, message }],
    });
}