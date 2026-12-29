/**
 * Günlük rapora otomatik eklenen içerik: Araç Planı kayıtları, müşteri
 * görüşmeleri ve teklifler. Teşvik Akkaş notları gibi editöre girmez;
 * rapor gönderilirken sunucu tarafından raporun sonuna eklenir, bu yüzden
 * çalışan değiştiremez. Biçim tesvik-report-html.ts ile aynıdır:
 * kalın başlık ve altında madde listesi.
 */

import { formatPhoneDisplay } from "./phone.js";

type AutoVisit = {
  firmName: string;
  meetingType: "IN_PERSON" | "ONLINE" | "PHONE" | null;
  contactName: string;
  contactTitle: string | null;
  /** Görüşülen kişinin telefonu ("0 532 123 45 67") */
  phone?: string | null;
  services: string[];
  otherService: string | null;
  notes: string | null;
  potentialJobs: string | null;
};

type AutoOffer = {
  customerName: string;
  typeName: string;
  amount: number;
  priceUnit: "MONTHLY" | "ONE_TIME";
  paymentPeriod: string | null;
  number?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
};

export type AutoReportContent = {
  /** Araç Planı "Günün işi" açıklamaları (çok satırlıysa her satır ayrı madde olur) */
  entries: string[];
  visits: AutoVisit[];
  offers: AutoOffer[];
};

/** Frontend'deki SERVICE_LABELS ile aynı (frontend/lib/sales-visits.ts) */
const SERVICE_LABELS: Record<string, string> = {
  YTB: "YTB",
  STS: "STS",
  OSGB: "OSGB",
  MARKA: "Marka",
  YURT_DISI_MARKA: "Yurt dışı marka",
  ISO: "ISO",
  CE_TSE: "CE-TSE",
  KVKK: "KVKK",
  KOSGEB: "KOSGEB",
  KARBON: "Karbon",
  PROJE: "Proje",
  PATENT: "Patent / faydalı model",
  DIGER: "Diğer",
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** "nazlı yılmaz" → "Nazlı Yılmaz"; içinde büyük harf olan kelimelere dokunmaz */
function capitalizeWords(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .map((word) =>
      word === word.toLocaleLowerCase("tr-TR")
        ? word.charAt(0).toLocaleUpperCase("tr-TR") + word.slice(1)
        : word,
    )
    .join(" ");
}

/** Tamamen küçük harfle yazılmışsa yalnızca ilk harfi büyütür */
function capitalizeFirst(text: string): string {
  const value = text.trim();
  if (value !== value.toLocaleLowerCase("tr-TR")) return value;
  return value.charAt(0).toLocaleUpperCase("tr-TR") + value.slice(1);
}

/** ["a", "b", "c"] → "a, b ve c" */
function joinTr(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ve ${items[items.length - 1]}`;
}

function section(title: string, items: string[]): string {
  if (items.length === 0) return "";
  return (
    `<p><strong>${escapeHtml(title)}</strong></p>` +
    `<ul>${items.map((item) => `<li><p>${item}</p></li>`).join("")}</ul>`
  );
}

function visitSentence(visit: AutoVisit): string {
  const name = capitalizeWords(visit.contactName);
  const who = visit.contactTitle
    ? `${name} (${capitalizeFirst(visit.contactTitle)})`
    : name;

  const how =
    visit.meetingType === "IN_PERSON"
      ? "yüz yüze görüşüldü"
      : visit.meetingType === "ONLINE"
        ? "online görüşüldü"
        : visit.meetingType === "PHONE"
          ? "telefonda görüşüldü"
          : "görüşüldü";

  const sentences = [`${who} ile ${how}.`];

  const phone = visit.phone?.trim();
  if (phone) sentences.push(`Tel: ${phone}.`);

  const services = visit.services.map((service) =>
    service === "DIGER"
      ? visit.otherService?.trim() || "diğer"
      : (SERVICE_LABELS[service] ?? service),
  );
  if (services.length > 0) {
    sentences.push(
      `${joinTr(services)} ${services.length > 1 ? "hizmetleriyle" : "hizmetiyle"} ilgileniyorlar.`,
    );
  }

  const jobs = visit.potentialJobs?.replace(/\s+/g, " ").trim();
  if (jobs) {
    sentences.push(`Çıkabilecek işler: ${jobs}${/[.!?]$/.test(jobs) ? "" : "."}`);
  }

  return sentences.join(" ");
}

/** Ziyaret notu: görüşme cümlesinin altında ayrı paragraf, satırlar korunur */
function visitNoteHtml(notes: string | null): string {
  const lines = (notes ?? "")
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(escapeHtml);
  if (lines.length === 0) return "";
  return ` “${lines.join(" ")}” notu düşüldü.`;
}

function offerSentence(offer: AutoOffer): string {
  const period = offer.paymentPeriod
    ? offer.paymentPeriod.toLocaleLowerCase("tr-TR")
    : offer.priceUnit === "MONTHLY"
      ? "aylık"
      : "";
  const amount = `${new Intl.NumberFormat("tr-TR").format(offer.amount)} TL + KDV`;
  const price = offer.amount > 0 ? ` (${period ? `${period} ` : ""}${amount})` : "";
  return `${offer.typeName} teklifi hazırlandı${price}.${offerDetails(offer)}`;
}

/** Teklif no, ilgili kişi ve telefon: " Teklif no: … İlgili kişi: … Tel: …" */
function offerDetails(offer: AutoOffer): string {
  const parts: string[] = [];
  const number = offer.number?.trim();
  const contact = offer.contactName?.trim();
  const phone = formatPhoneDisplay(offer.contactPhone);
  if (number) parts.push(`Teklif no: ${number}.`);
  if (contact) parts.push(`İlgili kişi: ${capitalizeWords(contact)}.`);
  if (phone) parts.push(`Tel: ${phone}.`);
  return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

export function buildAutoReportHtml(content: AutoReportContent): string {
  const entries = content.entries
    .flatMap((description) => description.split(/\r\n|\r|\n/))
    .map((line) => capitalizeFirst(line))
    .filter(Boolean)
    .map(escapeHtml);

  const visits = content.visits.map(
    (visit) =>
      `<strong>${escapeHtml(capitalizeWords(visit.firmName))}</strong>` +
      ` firması: ${escapeHtml(visitSentence(visit))}` +
      visitNoteHtml(visit.notes),
  );

  const offers = content.offers.map(
    (offer) =>
      `<strong>${escapeHtml(capitalizeWords(offer.customerName))}</strong>` +
      ` firmasına ${escapeHtml(offerSentence(offer))}`,
  );

  return (
    section("Günün İşleri", entries) +
    section("Müşteri Görüşmeleri", visits) +
    section("Hazırlanan Teklifler", offers)
  );
}
