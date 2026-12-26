import { API_URL, apiFetch } from "@/lib/api";

/** Kaydın fotoğrafı; path süreli bağlantıdır, API adresine eklenir */
export type EntryPhoto = { id: number; path: string };

export const ENTRY_PHOTO_MAX_COUNT = 5;

const MAX_EDGE = 1920;

export function entryPhotoUrl(photo: EntryPhoto): string {
    return `${API_URL}${photo.path}`;
}

/**
 * Telefon fotoğrafı 5-10 MB olabiliyor: uzun kenarı 1920 piksele küçültüp
 * JPEG yapar. Yeniden çizildiği için fotoğraftaki konum bilgisi de silinir.
 */
export async function shrinkPhoto(file: File): Promise<File> {
    const url = URL.createObjectURL(file);

    try {
        const image = new Image();
        image.src = url;
        await image.decode();

        const scale = Math.min(
            1,
            MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight),
        );
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));

        const context = canvas.getContext("2d");
        if (!context) throw new Error("canvas");
        // Saydam PNG'de zemin siyah çıkmasın
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);

        const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/jpeg", 0.82),
        );
        if (!blob) throw new Error("blob");

        return new File([blob], "arac.jpg", { type: "image/jpeg" });
    } catch {
        throw new Error(
            "Bu dosya fotoğraf olarak açılamadı. JPG ya da PNG bir fotoğraf seç.",
        );
    } finally {
        URL.revokeObjectURL(url);
    }
}

export async function uploadEntryPhoto(
    entryId: number,
    file: File,
): Promise<void> {
    const body = new FormData();
    body.append("file", file);
    await apiFetch(`/daily-entries/${entryId}/photos`, { method: "POST", body });
}

export async function deleteEntryPhoto(
    entryId: number,
    photoId: number,
): Promise<void> {
    await apiFetch<null>(`/daily-entries/${entryId}/photos/${photoId}`, {
        method: "DELETE",
    });
}