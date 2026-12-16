/**
 * Ziyaretçi formu doğrulama kuralları. Hem formda (istemci) hem API'de
 * (sunucu) aynı kurallar kullanılsın diye ayrı dosyada; tarayıcıya özgü
 * hiçbir şey içermez. Öneri: src/lib/visitor-validation.ts
 */

export const VISIT_LIMITS = {
    visitorName: { min: 2, max: 120 },
    company: { max: 150 },
    phoneInput: 20, // boşluk/parantezli yazım dahil
    badgeNo: { max: 10 },
    note: { max: 500 },
} as const;

/* ---------- Ad soyad ---------- */

// Harfle başlar; harf, boşluk, nokta, kesme ve tire içerebilir (Ö. Çelik, O'Neil, Ayşe-Nur)
const NAME_RE = /^\p{L}[\p{L}\p{M}\s.'’-]*$/u;

export function validatePersonName(raw: string): string | null {
    const value = raw.trim().replace(/\s+/g, " ");
    if (value.length < VISIT_LIMITS.visitorName.min) return "Ziyaretçinin adını yazın.";
    if (value.length > VISIT_LIMITS.visitorName.max)
        return `Ad soyad en fazla ${VISIT_LIMITS.visitorName.max} karakter olabilir.`;
    if (!NAME_RE.test(value)) return "Ad soyad yalnızca harf, boşluk, nokta, kesme ve tire içerebilir.";
    if ((value.match(/\p{L}/gu) ?? []).length < 2) return "Ziyaretçinin adını yazın.";
    return null;
}

/* ---------- Firma ---------- */

export function validateCompany(raw: string): string | null {
    const value = raw.trim();
    if (!value) return null;
    if (value.length > VISIT_LIMITS.company.max)
        return `Firma adı en fazla ${VISIT_LIMITS.company.max} karakter olabilir.`;
    if (!/[\p{L}\p{N}]/u.test(value)) return "Geçerli bir firma adı yazın.";
    return null;
}

/* ---------- Telefon ---------- */

/** Yazarken izin verilen karakterler: rakam, boşluk, + ( ) - */
export function sanitizePhoneInput(raw: string): string {
    let value = raw.replace(/[^\d+\s()-]/g, "");
    // "+" yalnızca başta olabilir
    value = value.replace(/(?!^)\+/g, "");
    return value.slice(0, VISIT_LIMITS.phoneInput);
}

/**
 * Yazarken Türkiye numarasını biçimlendirir: "05455454545" → "0 545 545 45 45".
 * Başında 0 yoksa eklenir ("545..." → "0545 ..."), en fazla 11 hane yazılabilir.
 * "+" ya da "00" ile başlayan yabancı numaralara dokunulmaz.
 */
export function formatPhoneAsYouType(raw: string): string {
    const trimmed = raw.trimStart();
    if (trimmed.startsWith("+") || trimmed.startsWith("00")) return sanitizePhoneInput(raw);
    let digits = trimmed.replace(/\D/g, "");
    if (!digits) return "";
    if (!digits.startsWith("0")) digits = `0${digits}`;
    digits = digits.slice(0, 11);
    const groups = [digits.slice(0, 1), digits.slice(1, 4), digits.slice(4, 7), digits.slice(7, 9), digits.slice(9, 11)];
    return groups.filter(Boolean).join(" ");
}

type PhoneResult = { ok: true; e164: string; display: string } | { ok: false; error: string };

/**
 * Türkiye numaraları: 05XX..., 5XX..., 905XX..., +905XX..., sabit hat 0212... vb.
 * Yabancı numara: "+" ile başlayan 8–15 haneli E.164.
 */
export function parsePhone(raw: string): PhoneResult {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: false, error: "Telefon boş." };

    const plus = trimmed.startsWith("+");
    let digits = trimmed.replace(/\D/g, "");
    if (trimmed.startsWith("00")) digits = digits.slice(2); // 0049... gibi uluslararası yazım

    const isTurkish = (plus || trimmed.startsWith("00")) ? digits.startsWith("90") : true;

    if (isTurkish) {
        let national = digits;
        if (national.startsWith("90") && national.length === 12) national = national.slice(2);
        else if (national.startsWith("0") && national.length === 11) national = national.slice(1);

        if (national.length !== 10) {
            return { ok: false, error: "Telefon 10 haneli olmalı (örn. 0 532 123 45 67)." };
        }
        // 5xx cep, 2xx/3xx/4xx sabit hat, 850 vb. özel numaralar
        if (!/^[2-58]/.test(national)) {
            return { ok: false, error: "Geçerli bir telefon numarası yazın (örn. 0 532 123 45 67)." };
        }
        const display = `0 ${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6, 8)} ${national.slice(8)}`;
        return { ok: true, e164: `+90${national}`, display };
    }

    // Yabancı numara
    if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) {
        return { ok: false, error: "Yabancı numarayı ülke koduyla yazın (örn. +49 30 1234567)." };
    }
    return { ok: true, e164: `+${digits}`, display: `+${digits}` };
}

export function validatePhone(raw: string): string | null {
    if (!raw.trim()) return "Telefon numarasını yazın."; // gelen her ziyaretçiden telefon alınır
    const result = parsePhone(raw);
    return result.ok ? null : result.error;
}

/** Alan bırakıldığında okunur biçime çevirir; geçersizse dokunmaz */
export function formatPhone(raw: string): string {
    const result = parsePhone(raw);
    return result.ok ? result.display : raw.trim();
}

/* ---------- Ziyaretçi kartı ---------- */

/** Kart no: harf, rakam ve tire; büyük harfe çevrilir */
export function sanitizeBadgeInput(raw: string): string {
    return raw
        .toLocaleUpperCase("tr-TR")
        .replace(/[^A-Z0-9ÇĞİÖŞÜ-]/g, "")
        .slice(0, VISIT_LIMITS.badgeNo.max);
}

export function validateBadgeNo(raw: string): string | null {
    const value = raw.trim();
    if (!value) return null;
    if (!/^[A-Z0-9ÇĞİÖŞÜ-]+$/.test(value)) return "Kart numarası yalnızca harf, rakam ve tire içerebilir.";
    if (value.length > VISIT_LIMITS.badgeNo.max)
        return `Kart numarası en fazla ${VISIT_LIMITS.badgeNo.max} karakter olabilir.`;
    return null;
}

/* ---------- Not ---------- */

export function validateNote(raw: string): string | null {
    return raw.trim().length > VISIT_LIMITS.note.max
        ? `Not en fazla ${VISIT_LIMITS.note.max} karakter olabilir.`
        : null;
}

/* ---------- Beklenen geliş ---------- */

/**
 * date: "YYYY-MM-DD", time: "HH:mm", today/nowTime İstanbul saatine göre.
 * Bugün için 15 dakikalık tolerans: resepsiyon birkaç dakika önceki saati de girebilsin.
 */
export function validateExpected(
    date: string,
    time: string,
    today: string,
    nowTime: string,
    maxDaysAhead = 90,
    maxDate?: string,
): string | null {
    if (!date || !time) return "Beklenen tarihi ve saati seçin.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return "Geçerli bir tarih ve saat seçin.";
    if (date < today) return "Geçmiş bir gün seçilemez.";
    if (date === today && minutes(time) < minutes(nowTime) - 15) return "Geçmiş bir saat seçilemez.";
    if (maxDate && date > maxDate) return `En fazla ${maxDaysAhead} gün sonrası için ön kayıt yapılabilir.`;
    return null;
}

function minutes(hhmm: string): number {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
}