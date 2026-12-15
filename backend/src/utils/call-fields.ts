/**
 * Gelen arama formunun alan kuralları. Telefon ve firma kuralları ziyaretçi
 * formuyla aynıdır (utils/visitor-validation.ts); ad soyad burada isteğe bağlıdır.
 * Her fonksiyon { value } ya da { error } döner. Boş değer hata değildir.
 */

import { parsePhone, validateCompany } from "./visitor-validation.js";

export type FieldResult = { value: string | null; error?: undefined } | { value?: undefined; error: string };

function clean(value: string | null | undefined): string {
    return (value ?? "").trim().replace(/\s+/g, " ");
}

/** Kim aradı: ziyaretçi adıyla aynı kural (harfle başlar; harf, boşluk, nokta, kesme, tire) */
export function checkCallerName(input: string | null | undefined): FieldResult {
    const value = clean(input);
    if (!value) return { value: null };
    if (value.length > 120) return { error: "Ad soyad en fazla 120 karakter olabilir." };
    if (!/^\p{L}[\p{L}\p{M}\s.'’-]*$/u.test(value)) {
        return { error: "Ad soyad yalnızca harf, boşluk, nokta, kesme ve tire içerebilir." };
    }
    if ((value.match(/\p{L}/gu) ?? []).length < 2) return { error: "Ad soyad en az 2 harf olmalı." };
    return { value };
}

/** Nereden aradı: ziyaretçi formundaki firma kuralı */
export function checkCompanyName(input: string | null | undefined): FieldResult {
    const value = clean(input);
    if (!value) return { value: null };
    const error = validateCompany(value);
    return error ? { error } : { value };
}

/** Telefon: ziyaretçi formundaki kural; okunur biçimde saklanır ("0 532 123 45 67") */
export function checkPhone(input: string | null | undefined): FieldResult {
    const value = clean(input);
    if (!value) return { value: null };
    const result = parsePhone(value);
    return result.ok ? { value: result.display } : { error: result.error };
}