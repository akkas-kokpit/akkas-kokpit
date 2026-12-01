import sanitizeHtml from "sanitize-html";

/** Rapor editörünün üretebildiği etiketler (mark: vurgu). */
const ALLOWED_TAGS = ["p", "br", "strong", "em", "u", "mark", "ul", "ol", "li"];

/**
 * Rapor metnini yalnızca editörün ürettiği biçimlere indirger.
 * Bağlantı, betik, stil ve diğer her şey silinir.
 */
export function sanitizeReportHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {},
  }).trim();
}

/** Biçimsiz düz metin. Karakter sınırı ve boşluk kontrolü için. */
export function reportPlainText(html: string): string {
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, " ")
    .trim();
}