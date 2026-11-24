import { prisma } from "../config/env.js";

/*
 * Kişi kartı → zimmet eşlemesi.
 * Kişi kartında dahili ya da şirket cebi değişince, o kişide zimmetli
 * masa telefonu / cep telefonunun numarası da güncellenir.
 * (Ters yön, zimmet → kişi kartı, asset.service.ts içinde.)
 */

type LineKind = "DESK" | "MOBILE";

/** asset.service.ts'teki kuralın aynısı: kategori adına göre hat türü */
function phoneLineKind(name: string | null | undefined): LineKind | null {
    const n = (name ?? "").toLocaleLowerCase("tr");
    if (n.includes("dahili") || (n.includes("masa") && n.includes("telefon"))) return "DESK";
    if (n.includes("telefon")) return "MOBILE";
    return null;
}

/** Zimmette tutulan biçime çevirir; uymuyorsa null (ör. cep olmayan bir numara) */
function toAssetNumber(kind: LineKind, value: string | null | undefined): string | null {
    if (!value) return null;
    let digits = value.replace(/\D/g, "");
    if (kind === "DESK") return /^\d{2,6}$/.test(digits) ? digits : null;
    if (digits.length === 12 && digits.startsWith("90")) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    return /^5\d{9}$/.test(digits) ? digits : null;
}

/**
 * Kişi kartındaki hat değişti: kişide zimmetli aynı türdeki cihazın numarasını günceller.
 * - Kişide bu türde tek cihaz varsa o güncellenir.
 * - Birden fazlaysa sadece eski numarayı taşıyan güncellenir.
 * - Kartta numara silindiyse ya da yeni numara geçersizse zimmete dokunulmaz.
 * Hata olursa kişi kartı kaydı bozulmaz; hata sadece konsola yazılır.
 */
export async function syncPersonLineToAssets(
    userId: number,
    kind: LineKind,
    oldValue: string | null | undefined,
    newValue: string | null | undefined,
): Promise<void> {
    try {
        const next = toAssetNumber(kind, newValue);
        if (!next) return;
        const previous = toAssetNumber(kind, oldValue);
        if (previous === next) return;

        const assigned = await prisma.asset.findMany({
            where: { userId, status: "ASSIGNED" },
            select: { id: true, phoneNumber: true, category: { select: { name: true } } },
        });
        const candidates = assigned.filter((a) => phoneLineKind(a.category.name) === kind);
        if (candidates.length === 0) return;

        const target =
            candidates.find((a) => previous && a.phoneNumber === previous) ??
            (candidates.length === 1 ? candidates[0] : null);
        if (!target || target.phoneNumber === next) return;

        await prisma.asset.update({ where: { id: target.id }, data: { phoneNumber: next } });
    } catch (error) {
        console.error("Kişi kartındaki hat zimmete yazılamadı:", error);
    }
}