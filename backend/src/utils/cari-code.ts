import { normalizeSearch } from "./customer-search.js";

/** DİA cari kodu: boşluksuz, büyük harf ("120.01.00079") */
export const codeKeyOf = (code: string) => code.trim().toLocaleUpperCase("tr-TR").replace(/\s+/g, "");

/** Grup şirketi anahtarı (OSGB, Osgb → "osgb") */
export const unitKeyOf = (unit: string | null | undefined) => normalizeSearch(unit ?? "");

/** Cari kodu dizini anahtarı: aynı kod farklı grup şirketinde farklı firma olabilir */
export const codeIndexKey = (unit: string | null | undefined, code: string) => `${unitKeyOf(unit)}|${codeKeyOf(code)}`;
