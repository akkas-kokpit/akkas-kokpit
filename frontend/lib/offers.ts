import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { clearSession, getAccessToken } from "@/lib/auth-storage";

/* =========================================================
 * Türler
 * ========================================================= */

export type OfferStatus = "PREPARED" | "SENT" | "CONTRACTED";
export type OfferPriceUnit = "MONTHLY" | "ONE_TIME";
export type OfferContractKind = "NEW_CUSTOMER" | "EXISTING_CUSTOMER";
export type OfferDocument = "offer" | "contract";
export type OfferTemplateKind = "OFFER" | "CONTRACT_NEW" | "CONTRACT_EXISTING" | "EXTRA";

/** Şablona göre sorulan ek bilgiler (ProKVK: ödeme dönemi, OSGB: kişi sayısı ve fiyatları) */
export type DetailField =
  | "odeme_donemi"
  | "tehlike_sinifi"
  | "calisan_sayisi"
  | "kisi_araligi"
  | "ilave_kisi_fiyati";
/** per_person: kişi aralığı + ilave kişi; unit: kişi başı; fixed: sabit (kapalı) */
export type PricingMode = "per_person" | "unit" | "fixed";

/** Formda seçilebilen fiyat şekilleri */
export const PRICING_MODE_LABELS: Record<"per_person" | "unit", string> = {
  per_person: "Kişi aralığı ve ilave kişi",
  unit: "Kişi başı",
};
export type OfferDetails = {
  pricing?: PricingMode;
  odeme_donemi?: string;
  tehlike_sinifi?: string;
  calisan_sayisi?: number;
  kisi_araligi?: string;
  ilave_kisi_fiyati?: number;
};
export const PAYMENT_PERIODS = ["Aylık", "Yıllık"] as const;
export const HAZARD_CLASSES = ["AZ TEHLİKELİ", "TEHLİKELİ", "ÇOK TEHLİKELİ"] as const;

/** "1-5" → üst sınır 5 */
export function rangeUpper(value: string): number | null {
  const match = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(value);
  return match && Number(match[1]) <= Number(match[2]) ? Number(match[2]) : null;
}

/**
 * Toplam (sunucudaki hesabın aynısı): kişi aralığında taban fiyat, kişi başında
 * kişi başı fiyat. Çalışan sayısı yalnızca eski şablonlarda sorulur; girilmişse
 * toplam ona göre hesaplanır.
 */
export function computeTotal(price: number, details: OfferDetails): number {
  const employees = details.calisan_sayisi ?? 0;
  if (details.pricing === "unit") return employees ? price * employees : price;
  if (details.pricing !== "per_person") return price;
  const upper = rangeUpper(details.kisi_araligi ?? "");
  if (upper === null || !employees) return price;
  return price + Math.max(0, employees - upper) * (details.ilave_kisi_fiyati ?? 0);
}
export type OfferEventType =
  | "CREATED"
  | "UPDATED"
  | "WORD_DOWNLOADED"
  | "PDF_DOWNLOADED"
  | "EMAILED"
  | "WHATSAPP_SHARED"
  | "CONTRACT_CREATED"
  | "CONTRACT_UPDATED"
  | "DEACTIVATED"
  | "REACTIVATED";

/** Pasife alma gerekçeleri (sunucudaki listeyle aynı) */
export const DEACTIVATION_REASONS = [
  "Hatalı oluşturuldu",
  "Deneme",
  "Müşteri vazgeçti",
  "Fiyat revize edildi (yeni teklif hazırlandı)",
  "Diğer",
] as const;
export type DeactivationReason = (typeof DEACTIVATION_REASONS)[number];

export type OfferListItem = {
  id: number;
  number: string;
  /** Teklif no belgede yazıyor mu (yazmıyorsa gösterilmez) */
  usesNumber: boolean;
  areaName: string;
  typeName: string;
  customerName: string;
    /** Firmada görüşülen kişi ve iletişim bilgileri (boş olabilir) */
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  price: number;
  totalPrice: number | null;
  priceUnit: OfferPriceUnit;
  /** ProKVK: teklifte seçilen dönem (Aylık / Yıllık) */
  paymentPeriod: string | null;
  offerDate: string;
  status: OfferStatus;
  contractKind: OfferContractKind | null;
  contractLabel: string | null;
  createdBy: { id: number; name: string };
  createdAt: string;
  /** Pasife alınan teklifler listede ayrı süzgeçle görünür */
  isActive: boolean;
  /** Bu kişi bu teklifi pasife alabilir / aktif yapabilir mi */
  canToggleActive: boolean;
};

export type OfferVisit = {
  id: number;
  date: string;
  firmName: string;
  address: string | null;
  contactName: string;
  email: string | null;
  phone: string | null;
};

export type OfferEvent = {
  id: number;
  type: OfferEventType;
  document: OfferDocument | null;
  detail: string | null;
  actor: string | null;
  createdAt: string;
};

export type OfferDetail = {
  id: number;
  number: string;
  area: { id: number; name: string; code: string };
  type: { id: number; name: string };
  templateFileName: string;
  customerId: number | null;
  customerName: string;
  customerAddress: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  offerDate: string;
  price: number;
  totalPrice: number | null;
  details: OfferDetails | null;
  fields: DetailField[];
  perPersonPricing: boolean;
  /** Teklif no belgede yazıyor mu (yazmıyorsa formda sorulmaz) */
  usesNumber: boolean;
  priceUnit: OfferPriceUnit;
  status: OfferStatus;
  createdBy: { id: number; name: string };
  createdAt: string;
  salesVisit: OfferVisit | null;
  contract: {
    kind: OfferContractKind;
    label: string;
    details: OfferDetails | null;
    customerName: string;
    customerAddress: string;
    price: number;
    contractDate: string;
    templateFileName: string;
    createdBy: string;
    updatedAt: string;
  } | null;
  contractOptions: { kind: OfferContractKind; label: string; fields: DetailField[] }[];
  extras: { templateId: number; label: string }[];
  canEdit: boolean;
  isActive: boolean;
  /** Pasifse: kim, ne zaman, hangi gerekçeyle */
  deactivation: { at: string; by: string | null; reason: string | null } | null;
  canDeactivate: boolean;
  canReactivate: boolean;
  events: OfferEvent[];
};

export type OfferOptions = {
  today: string;
  hazardClasses: string[];
  areas: {
    id: number;
    name: string;
    code: string;
    types: {
      id: number;
      name: string;
      priceUnit: OfferPriceUnit;
      hasContract: boolean;
      fields: DetailField[];
      perPersonPricing: boolean;
      usesNumber: boolean;
    }[];
  }[];
};

export type OfferInput = {
  customerId: number | null;
  customerName: string;
  customerAddress: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  /** Boş: sıradaki numara verilir */
  number: string | null;
  offerDate: string;
  price: number;
  salesVisitId: number | null;
  details?: OfferDetails;
};

export type OfferTemplateInfo = {
  kind: OfferTemplateKind;
  label: string | null;
  current: { id: number; fileName: string; uploadedAt: string; uploadedBy: string | null } | null;
  previousCount: number;
};

export type OfferAreaAdmin = {
  id: number;
  name: string;
  code: string;
  startNumber: number;
  nextNumber: string;
  isActive: boolean;
  offerCount: number;
  types: {
    id: number;
    name: string;
    priceUnit: OfferPriceUnit;
    isActive: boolean;
    offerCount: number;
    templates: OfferTemplateInfo[];
    extras: { id: number; label: string; fileName: string; uploadedAt: string; uploadedBy: string | null }[];
  }[];
};

export type OfferAreasResponse = {
  areas: OfferAreaAdmin[];
  tags: { tag: string; label: string; example: string; contractOnly?: boolean }[];
  uploadedTags?: string[];
};

/* =========================================================
 * Etiketler
 * ========================================================= */

export const OFFER_STATUS_LABELS: Record<OfferStatus, string> = {
  PREPARED: "Hazırlandı",
  SENT: "Gönderildi",
  CONTRACTED: "Sözleşme yapıldı",
};

export const OFFER_STATUS_STYLES: Record<OfferStatus, { badge: string; dot: string }> = {
  PREPARED: { badge: "bg-slate-500/10 text-slate-700 dark:text-slate-300", dot: "bg-slate-500" },
  SENT: { badge: "bg-sky-500/10 text-sky-700 dark:text-sky-300", dot: "bg-sky-500" },
  CONTRACTED: {
    badge: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
};

export const PRICE_UNIT_LABELS: Record<OfferPriceUnit, string> = {
  MONTHLY: "Aylık",
  ONE_TIME: "Tek seferlik",
};

export const CONTRACT_KIND_LABELS: Record<OfferContractKind, string> = {
  NEW_CUSTOMER: "Yeni firma",
  EXISTING_CUSTOMER: "Mevcut firma",
};

export const TEMPLATE_KIND_LABELS: Record<OfferTemplateKind, string> = {
  OFFER: "Teklif şablonu",
  CONTRACT_NEW: "Sözleşme · 1. seçenek",
  CONTRACT_EXISTING: "Sözleşme · 2. seçenek",
  EXTRA: "Ek belge",
};

export const OFFER_EVENT_LABELS: Record<OfferEventType, string> = {
  CREATED: "Teklif oluşturuldu",
  UPDATED: "Teklif güncellendi",
  WORD_DOWNLOADED: "Word indirildi",
  PDF_DOWNLOADED: "PDF indirildi",
  EMAILED: "E-posta hazırlandı (kendi hesabından gönderilir)",
  WHATSAPP_SHARED: "WhatsApp'ta paylaşıldı",
  CONTRACT_CREATED: "Sözleşme oluşturuldu",
  CONTRACT_UPDATED: "Sözleşme yeniden oluşturuldu",
  DEACTIVATED: "Pasife alındı",
  REACTIVATED: "Aktif yapıldı",
};

/** Ekranlar arası yenileme (liste ↔ ayrıntı) */
export const OFFERS_CHANGED_EVENT = "offers:changed";
export function notifyOffersChanged(): void {
  window.dispatchEvent(new Event(OFFERS_CHANGED_EVENT));
}

/* =========================================================
 * Biçimler
 * ========================================================= */

export function formatPrice(price: number): string {
  return `${new Intl.NumberFormat("tr-TR").format(price)} TL`;
}

/** "aylık · KDV hariç"; teklifte dönem seçildiyse (ProKVK) o yazılır */
export function priceUnitHint(unit: OfferPriceUnit, period?: string | null): string {
  const label = period ? period.toLocaleLowerCase("tr-TR") : unit === "MONTHLY" ? "aylık" : "tek seferlik";
  return `${label} · KDV hariç`;
}

/**
 * Listede tutarın altındaki kısa dönem yazısı: "Aylık", "Yıllık", "Tek seferlik".
 * KDV bilgisi tutarın yanında "+ KDV" olarak gösterilir (bütün fiyatlar KDV hariç).
 */
/**
 * Teklif türünün adı, seçilen ödeme dönemine göre: "ProKVK Aylık Üyelik"
 * türünde "Yıllık" seçildiyse "ProKVK Yıllık Üyelik" (backend'deki ile aynı).
 */
export function typeNameWithPeriod(name: string, period: string | null | undefined): string {
  if (!period) return name;
  if (/(^|\s)(Aylık|Yıllık)(\s|$)/.test(name)) return name.replace(/(^|\s)(Aylık|Yıllık)(?=\s|$)/, `$1${period}`);
  return `${name} (${period})`;
}

export function priceUnitLabel(unit: OfferPriceUnit, period?: string | null): string {
  return period || PRICE_UNIT_LABELS[unit];
}

/** "2026-11-18" → "18.11.2026" */
export function formatDay(value: string): string {
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

export function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Ekranda gösterilen yazıyla tutar (sözleşmedeki gibi): 5000 → "BEŞBİN" */
export function amountInWords(amount: number): string {
  const ones = ["", "BİR", "İKİ", "ÜÇ", "DÖRT", "BEŞ", "ALTI", "YEDİ", "SEKİZ", "DOKUZ"];
  const tens = ["", "ON", "YİRMİ", "OTUZ", "KIRK", "ELLİ", "ALTMIŞ", "YETMİŞ", "SEKSEN", "DOKSAN"];
  const groups = ["", "BİN", "MİLYON", "MİLYAR"];
  if (!Number.isInteger(amount) || amount <= 0) return "";

  const below = (n: number) => {
    const h = Math.floor(n / 100);
    return (h ? (h === 1 ? "" : ones[h]) + "YÜZ" : "") + tens[Math.floor((n % 100) / 10)] + ones[n % 10];
  };

  let rest = amount;
  let group = 0;
  let text = "";
  while (rest > 0 && group < groups.length) {
    const part = rest % 1000;
    if (part > 0) text = (group === 1 && part === 1 ? "" : below(part)) + groups[group] + text;
    rest = Math.floor(rest / 1000);
    group++;
  }
  return text;
}

/** "5.000", "5000 TL" gibi yazılanı tam sayıya çevirir (geçersizse null) */
export function parsePrice(value: string): number | null {
  const digits = value.replace(/[^\d]/g, "");
  if (!digits) return null;
  const amount = Number(digits);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

/** Türkiye telefonunu WhatsApp biçimine çevirir: "0 532 111 22 33" → "905321112233" */
export function whatsappNumber(phone: string): string | null {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = `90${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith("5")) digits = `90${digits}`;
  return digits.length >= 11 ? digits : null;
}

/* =========================================================
 * İstekler
 * ========================================================= */

export async function fetchOffers() {
  return apiFetch<{
    offers: OfferListItem[];
    canViewAll: boolean;
    canManageAreas: boolean;
    /** Listede seçip çoklu pasife alma / aktif yapma ("Teklifleri pasife al" izni) */
    canBulkToggle: boolean;
  }>("/offers");
}

export async function fetchOfferOptions() {
  return apiFetch<OfferOptions>("/offers/options");
}

export async function fetchOfferVisits() {
  return (await apiFetch<{ visits: OfferVisit[] }>("/offers/visits")).visits;
}

export async function fetchNextOfferNumber(areaId: number) {
  return (await apiFetch<{ number: string }>(`/offers/next-number?areaId=${areaId}`)).number;
}

export async function createOffer(input: OfferInput & { typeId: number }) {
  return (
    await apiFetch<{ offer: OfferDetail }>("/offers", {
      method: "POST",
      body: JSON.stringify(input),
    })
  ).offer;
}

export async function updateOffer(id: number, input: OfferInput) {
  return (
    await apiFetch<{ offer: OfferDetail }>(`/offers/${id}`, {
      method: "PUT",
      body: JSON.stringify(input),
    })
  ).offer;
}

export async function fetchOffer(id: number) {
  return (await apiFetch<{ offer: OfferDetail }>(`/offers/${id}`)).offer;
}

/** Teklifi pasife alır (silinmez; "Diğer"de açıklama zorunlu) */
export async function deactivateOffer(
  id: number,
  input: { reason: DeactivationReason; note: string | null },
) {
  return (
    await apiFetch<{ offer: OfferDetail }>(`/offers/${id}/deactivate`, {
      method: "POST",
      body: JSON.stringify(input),
    })
  ).offer;
}

/** Seçilen teklifleri aynı gerekçeyle pasife alır (en fazla 50; ya hepsi ya hiçbiri) */
export async function deactivateOffers(
  ids: number[],
  input: { reason: DeactivationReason; note: string | null },
): Promise<number> {
  return (
    await apiFetch<{ count: number }>("/offers/bulk-deactivate", {
      method: "POST",
      body: JSON.stringify({ ids, ...input }),
    })
  ).count;
}

/** Seçilen pasif teklifleri tekrar aktif yapar */
export async function reactivateOffers(ids: number[]): Promise<number> {
  return (
    await apiFetch<{ count: number }>("/offers/bulk-reactivate", {
      method: "POST",
      body: JSON.stringify({ ids }),
    })
  ).count;
}

/** Pasif teklifi tekrar aktif yapar */
export async function reactivateOffer(id: number) {
  return (
    await apiFetch<{ offer: OfferDetail }>(`/offers/${id}/reactivate`, { method: "POST" })
  ).offer;
}

/** E-posta gönderim kaydı (e-posta, kişinin kendi e-posta programından gider) */
export async function logOfferEmail(
  id: number,
  input: { document: OfferDocument; to: string[]; cc: string[] },
) {
  return (
    await apiFetch<{ offer: OfferDetail }>(`/offers/${id}/email`, {
      method: "POST",
      body: JSON.stringify(input),
    })
  ).offer;
}

export async function logWhatsappShare(id: number, document: OfferDocument, phone: string | null) {
  return (
    await apiFetch<{ offer: OfferDetail }>(`/offers/${id}/whatsapp`, {
      method: "POST",
      body: JSON.stringify({ document, phone }),
    })
  ).offer;
}

export async function saveOfferContract(
  id: number,
  input: {
    kind: OfferContractKind;
    customerName: string;
    customerAddress: string;
    price: number;
    contractDate: string;
    details?: OfferDetails;
  },
) {
  return (
    await apiFetch<{ offer: OfferDetail }>(`/offers/${id}/contract`, {
      method: "POST",
      body: JSON.stringify(input),
    })
  ).offer;
}

/* ---------- Dosyalar ---------- */

/**
 * Dosyayı giriş bilgisiyle alır. Düz link kullanılamaz: giriş,
 * Authorization başlığıyla yapılıyor.
 */
async function fetchFile(path: string, fallbackName: string): Promise<File> {
  let response: Response;
  try {
    const token = getAccessToken();
    response = await fetch(`${API_URL}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new ApiError("Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.", 0, "NETWORK_ERROR");
  }

  if (response.status === 401) {
    clearSession();
    window.location.replace("/login");
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(data?.message ?? "Dosya alınamadı.", response.status, data?.code);
  }

  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const fileName = match ? decodeURIComponent(match[1]) : fallbackName;
  const blob = await response.blob();
  return new File([blob], fileName, { type: blob.type });
}

export function saveFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function fetchOfferFile(id: number, document: OfferDocument, format: "docx" | "pdf") {
  return fetchFile(`/offers/${id}/files/${document}/${format}`, `teklif.${format}`);
}

export async function downloadOfferFile(id: number, document: OfferDocument, format: "docx" | "pdf") {
  saveFile(await fetchOfferFile(id, document, format));
}

/** Ek belge (ör. Mail Order formu): teklif bilgileriyle doldurulmuş olarak iner */
export async function downloadOfferExtra(id: number, templateId: number, format: "docx" | "pdf") {
  saveFile(await fetchFile(`/offers/${id}/extras/${templateId}/${format}`, `belge.${format}`));
}

/* ---------- Teklif alanları (yönetim) ---------- */

export async function fetchOfferAreas() {
  return apiFetch<OfferAreasResponse>("/offers/areas");
}

export async function createOfferArea(input: { name: string; code: string; startNumber: number }) {
  return apiFetch<OfferAreasResponse>("/offers/areas", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateOfferArea(
  id: number,
  input: { name?: string; code?: string; startNumber?: number; isActive?: boolean },
) {
  return apiFetch<OfferAreasResponse>(`/offers/areas/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function createOfferType(
  areaId: number,
  input: { name: string; priceUnit: OfferPriceUnit },
) {
  return apiFetch<OfferAreasResponse>(`/offers/areas/${areaId}/types`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateOfferType(
  id: number,
  input: { name?: string; priceUnit?: OfferPriceUnit; isActive?: boolean },
) {
  return apiFetch<OfferAreasResponse>(`/offers/types/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function uploadOfferTemplate(
  typeId: number,
  kind: OfferTemplateKind,
  file: File,
  label?: string,
) {
  const form = new FormData();
  if (label) form.append("label", label);
  form.append("file", file);
  return apiFetch<OfferAreasResponse>(`/offers/types/${typeId}/templates/${kind}`, {
    method: "POST",
    body: form,
  });
}

export async function downloadOfferTemplate(templateId: number) {
  saveFile(await fetchFile(`/offers/templates/${templateId}/file`, "sablon.docx"));
}
