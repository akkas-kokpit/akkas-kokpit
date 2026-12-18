import { normalizeSearch } from "./customer-search.js";

/** DİA cari kodu: boşluksuz, büyük harf ("120.01.00079") */
export const codeKeyOf = (code: string) => code.trim().toLocaleUpperCase("tr-TR").replace(/\s+/g, "");

/** Grup şirketi anahtarı (OSGB, Osgb → "osgb") */
export const unitKeyOf = (unit: string | null | undefined) => normalizeSearch(unit ?? "");

/** Cari kodu dizini anahtarı: aynı kod farklı grup şirketinde farklı firma olabilir */
export const codeIndexKey = (unit: string | null | undefined, code: string) => `${unitKeyOf(unit)}|${codeKeyOf(code)}`;

/**
 * Geçerli firma anahtarı (firmRef):
 *  - eski: c:<Kokpit firma no> · n:<vergi no özeti> · t:<ünvan özeti>
 *  - cari kodlu: k:<grup şirketi>:<cari kodu> (örn. k:osgb:120.01.00079)
 */
const FIRM_REF = /^(?:[cnt]:[\w-]{1,64}|k:[\p{L}\p{N} _-]{0,48}:[\p{L}\p{N}._\/-]{1,48})$/u;
export const isFirmRef = (ref: string) => FIRM_REF.test(ref);

/**
 * Tahsilat Takibi anahtarı: büyük/küçük harf, Türkçe harf, boşluk, tire, noktalama ve
 * parantez içi (DİA'daki kod) önemsiz.
 * "Tahsilat-6 (021)", "Tahsilat-6", "Tahsilat 6", "TAHSİLAT6", "tahsilat - 6" → "tahsilat6"
 * Parantezden başka bir şey kalmıyorsa parantez içi kullanılır.
 */
export const collectorKey = (value: string | null | undefined) => {
  const text = value ?? "";
  const outside = normalizeSearch(text.replace(/\([^)]*\)/g, " ")).replace(/ /g, "");
  return outside || normalizeSearch(text).replace(/ /g, "");
};
