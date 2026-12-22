import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { env } from "../config/env.js";

/**
 * Hassas alanlar (TC, IBAN, Gmail şifresi) için AES-256-GCM.
 *
 * Saklanan biçim: "v1:<iv>:<tag>:<şifreli metin>" (hepsi base64)
 * Anahtar .env'deki PERSONNEL_ENCRYPTION_KEY'den gelir (32 bayt, base64).
 * Anahtar kaybolursa şifreli veriler geri açılamaz — yedeğini güvenli bir yerde tutun.
 */

const VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

let cachedKey: Buffer | null = null;

function getKey(): Buffer {
    if (cachedKey) return cachedKey;

    const raw = env.personnelEncryptionKey;
    if (!raw) {
        throw new Error("PERSONNEL_ENCRYPTION_KEY tanımlı değil.");
    }

    const key = Buffer.from(raw, "base64");
    if (key.length !== 32) {
        throw new Error(
            "PERSONNEL_ENCRYPTION_KEY 32 baytlık base64 bir değer olmalı.",
        );
    }

    cachedKey = key;
    return key;
}

export function encrypt(plain: string): string {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, getKey(), iv);
    const encrypted = Buffer.concat([
        cipher.update(plain, "utf8"),
        cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    return [
        VERSION,
        iv.toString("base64"),
        tag.toString("base64"),
        encrypted.toString("base64"),
    ].join(":");
}

export function decrypt(stored: string): string {
    const [version, iv, tag, data] = stored.split(":");

    if (version !== VERSION || !iv || !tag || !data) {
        throw new Error("Şifreli alan biçimi tanınmadı.");
    }

    const decipher = createDecipheriv(
        ALGORITHM,
        getKey(),
        Buffer.from(iv, "base64"),
    );
    decipher.setAuthTag(Buffer.from(tag, "base64"));

    return Buffer.concat([
        decipher.update(Buffer.from(data, "base64")),
        decipher.final(),
    ]).toString("utf8");
}

/** null/undefined geçişini korur: undefined = dokunma, null = sil */
export function encryptOptional(
    value: string | null | undefined,
): string | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    return encrypt(value);
}

export function decryptOptional(value: string | null): string | null {
    return value === null ? null : decrypt(value);
}
/**
 * Çözülemeyen kayıt (başka anahtarla şifrelenmiş, bozuk) hata fırlatmaz:
 * null döner. Tek bir kişinin bozuk kaydı kartı ya da listeyi düşürmesin.
 * Değerin kendisi asla loglanmaz.
 */
export function decryptOrNull(value: string | null | undefined): string | null {
    if (!value) return null;
    try {
        return decrypt(value);
    } catch {
        console.warn("Şifreli alan çözülemedi (anahtar uyuşmuyor ya da kayıt bozuk).");
        return null;
    }
}

/** Kayıt var ama bu anahtarla açılamıyor mu? */
export function isUnreadable(value: string | null | undefined): boolean {
    return Boolean(value) && decryptOrNull(value) === null;
}
