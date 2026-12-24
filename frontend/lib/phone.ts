/**
 * Telefon numaralarının ekranda ve formlarda tek biçimi: "0 555 555 55 55".
 * Bütün ekranlar, Excel ve PDF çıktıları buradaki fonksiyonları kullanır.
 */

/** "05551234567" → "0 555 123 45 67" (11 rakam, 0 ile başlar) */
function group(d: string): string {
    return [d.slice(0, 1), d.slice(1, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)]
        .filter(Boolean)
        .join(" ");
}

/** Türkiye numarasını 0 ile başlayan 11 rakama çevirir; olmuyorsa null */
function toNational(raw: string): string | null {
    const trimmed = raw.trim();
    let d = trimmed.replace(/\D/g, "");
    if (trimmed.startsWith("00")) d = d.slice(2);
    // "+" ile başlayıp +90 olmayan numara yabancıdır
    if ((trimmed.startsWith("+") || trimmed.startsWith("00")) && !d.startsWith("90")) return null;
    if (d.length === 12 && d.startsWith("90")) d = d.slice(2);
    if (d.length === 10 && !d.startsWith("0")) d = `0${d}`;
    return /^0\d{10}$/.test(d) ? d : null;
}

/**
 * Gösterim için: "05551234567", "0555 123 45 67", "+90 555 123 4567",
 * "5551234567" → "0 555 123 45 67". "/" ya da "," ile ayrılmış birden fazla
 * numara tek tek biçimlenir. Tanınmayan (yabancı, dahili vb.) numaralar
 * olduğu gibi kalır.
 */
export function formatPhone(raw: string | null | undefined): string {
    if (!raw) return "";
    const value = raw.trim();
    if (!value) return "";
    if (/[\/,]/.test(value)) {
        return value
            .split(/\s*([\/,])\s*/)
            .map((part) => (part === "/" ? " / " : part === "," ? ", " : formatPhone(part)))
            .join("");
    }
    const national = toNational(value);
    return national ? group(national) : value;
}

/**
 * Yazarken biçimlendirir: en fazla 11 rakam, "0 555 555 55 55".
 * Başta 0 yoksa eklenir; "+90" / "0090" ile yapıştırılan numarada ülke kodu atılır.
 * `allowForeign` verilirse "+" ya da "00" ile başlayan yabancı numaraya dokunulmaz.
 */
export function formatPhoneInput(raw: string, options?: { allowForeign?: boolean }): string {
    const trimmed = raw.trimStart();
    const international = trimmed.startsWith("+") || trimmed.startsWith("00");
    let d = trimmed.replace(/\D/g, "");
    if (international) {
        const body = trimmed.startsWith("00") ? d.slice(2) : d;
        if (body.startsWith("90")) d = body.slice(2);
        else if (options?.allowForeign) return raw.replace(/[^\d+\s()-]/g, "").replace(/(?!^)\+/g, "");
        else d = body;
    } else if (d.length > 11 && d.startsWith("90")) {
        d = d.slice(2);
    }
    if (!d) return "";
    if (!d.startsWith("0")) d = `0${d}`;
    return group(d.slice(0, 11));
}


/**
 * WhatsApp için cep numarası kontrolü (yazarken): Türkiye cep numarası 0 5xx xxx xx xx.
 * - empty: boş · partial: yazılıyor (eksik rakam) · valid: gönderilebilir
 * - not_mobile: 05 ile başlamıyor (sabit hat ya da yanlış) · too_long: fazla rakam
 */
export type MobileCheck = "empty" | "partial" | "valid" | "not_mobile" | "too_long" | "foreign";

/**
 * Yabancı numara: "+" ya da "00" ve 90 dışında ülke kodu ("+49 176 1234 5678"). Uluslararası
 * biçim 8–15 rakam. Artısız yazılan numara her zaman Türkiye numarası sayılır.
 */
function foreignCheck(raw: string): "partial" | "too_long" | "foreign" | null {
    const t = raw.trim();
    if (!t.startsWith("+") && !t.startsWith("00")) return null;
    const body = t.replace(/\D/g, "").slice(t.startsWith("00") ? 2 : 0);
    if (!body || "90".startsWith(body) || body.startsWith("90")) return null;
    if (body.startsWith("0")) return null;
    if (body.length < 8) return "partial";
    if (body.length > 15) return "too_long";
    return "foreign";
}

export function checkMobile(raw: string): MobileCheck {
    const trimmed = raw.trim();
    if (!trimmed) return "empty";
    const foreign = foreignCheck(trimmed);
    if (foreign) return foreign;
    let d = trimmed.replace(/\D/g, "");
    if (trimmed.startsWith("+") || trimmed.startsWith("00")) {
        d = trimmed.startsWith("00") ? d.slice(2) : d;
        // "+", "+9", "00", "009": ülke kodu yazılıyor
        if ("90".startsWith(d)) return "partial";
        if (!d.startsWith("90")) return "not_mobile";
        d = d.slice(2);
    } else if (d.startsWith("90")) {
        // 90 5xx…: ülke kodu artı olmadan
        d = d.slice(2);
    } else if (d === "9") {
        return "partial";
    }
    if (!d) return "partial";
    if (!d.startsWith("0")) d = `0${d}`;
    if (d.length >= 2 && d[1] !== "5") return "not_mobile";
    if (d.length < 11) return "partial";
    if (d.length > 11) return "too_long";
    return "valid";
}

/**
 * İletişim kişisi numarası: cep ya da sabit hat. Sabit hat (0 2xx / 3xx / 4xx, 0 850) kayıt olur
 * ama WhatsApp gitmez.
 */
export type PhoneCheck = MobileCheck | "landline";

export function checkPhone(raw: string): PhoneCheck {
    const mobile = checkMobile(raw);
    if (mobile !== "not_mobile") return mobile;
    let d = raw.trim().replace(/\D/g, "");
    if (raw.trim().startsWith("+") || raw.trim().startsWith("00")) {
        d = raw.trim().startsWith("00") ? d.slice(2) : d;
        if (!d.startsWith("90")) return "not_mobile";
        d = d.slice(2);
    } else if (d.startsWith("90") && d.length > 11) {
        d = d.slice(2);
    }
    if (!d.startsWith("0")) d = `0${d}`;
    if (!/^0([234]|85)/.test(d.slice(0, 3))) return "not_mobile";
    if (d.length < 11) return "partial";
    if (d.length > 11) return "too_long";
    return /^0([234]\d{9}|850\d{7})$/.test(d) ? "landline" : "not_mobile";
}

/** Kayıtlı yabancı numara mı (90 ile başlamayan 8–15 rakam; "+4917612345678" ya da "4917612345678") */
export const isForeignNumber = (value: string) => {
    const d = value.replace(/\D/g, "");
    return !d.startsWith("90") && !d.startsWith("0") && /^[1-9]\d{7,14}$/.test(d) && !/^5\d{9}$/.test(d);
};

/** 90XXXXXXXXXX ya da 0XXXXXXXXXX cep mi, ya da yabancı numara mı (WhatsApp gider) */
export const isMobileNumber = (value: string) => /^(90|0)?5\d{9}$/.test(value.replace(/\D/g, "")) || isForeignNumber(value);
