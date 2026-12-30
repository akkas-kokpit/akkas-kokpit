import { apiFetch } from "@/lib/api";

/**
 * Firma önerisi (GET /customers/search). Ne döneceğine sunucu karar verir:
 * - Firma önerisi yetkisi olan: firma kaydı (CARI: muhasebe carisi, USER: kullanıcıların eklediği)
 * - Yetkisi olmayan: sadece kendi önceki ziyaret / Check-Up'larındaki firmalar (OWN)
 * TC Kimlik No hiçbir zaman dönmez.
 */
export type CustomerOption = {
  /** Firma kaydındaki numara. OWN firmalarda eksi sayıdır, kaydedilirken gönderilmez. */
  id: number;
  source: "CARI" | "USER" | "OWN";
  name: string;
  title: string | null;
  /** Carinin bizdeki birimleri (AKER, OSGB…) */
  units: string[];
  address1: string | null;
  address2: string | null;
  district: string | null;
  city: string | null;
  taxOffice: string | null;
  taxNumber: string | null;
  /** Adres 1 + Adres 2 + İlçe / Şehir */
  fullAddress: string;
  /** Kullanıcı firmasını ekleyen kişi */
  createdByName: string | null;
  createdAt: string | null;
  /** Firmayla en son ne zaman görüşüldü (kişi bilgisi varsa) */
  lastSeenAt: string | null;
};

/** Görüşülen kişi */
export type FirmPerson = {
  fullName: string;
  role: string | null;
  phone: string | null;
  email: string | null;
  /** DİA cari kartından aktarılan kişi: telefon / e-posta birden çok olabilir ("0532… / 0212…") */
  fromCari?: boolean;
};

/**
 * Forma doldurulacak kişi: DİA kişisinde birden çok numara / e-posta olabilir, forma ilki yazılır.
 * (Bütün numaralar kişi kaydında ve Cari Borçlar → İletişim'de durur.)
 */
export function formPerson<T extends FirmPerson>(person: T): T {
  return {
    ...person,
    phone: person.phone?.split(/\s*[/;,]\s*/)[0]?.trim() || null,
    email: person.email?.split(/[\s;,]+/)[0]?.trim() || null,
  };
}

/** Check-Up gibi birden çok kişi dolan formlar: ziyaret / Check-Up kişileri; yoksa DİA'dan en fazla 3 kişi */
export function formPersons(persons: FirmPerson[]): FirmPerson[] {
  const known = persons.filter((p) => !p.fromCari);
  if (known.length) return known.map(formPerson);
  return persons
    .filter((p) => p.fullName !== "Firma (genel)")
    .slice(0, 3)
    .map(formPerson);
}

/** GET /customers/firm-contact: seçilen firmanın bilinen bilgileri */
export type FirmContact = {
  date: string | null;
  /** Tek satır adres (ziyaret formu, teklif) */
  fullAddress: string | null;
  /** Ayrı alanlar (Check-Up) */
  street: string | null;
  city: string | null;
  district: string | null;
  employeeCount: number | null;
  /** En yeni görüşülen önce */
  persons: FirmPerson[];
  /** Kişilerin geldiği kayıt */
  /** cari: DİA cari kartından aktarılan kişiler (tarih anlamlı değil) */
  personsFrom: { source: "visit" | "checkup" | "cari"; date: string } | null;
};

/** Kaydederken gönderilecek firma numarası (kendi kayıtlarından gelen firmada yok) */
export function registryIdOf(customer: CustomerOption): number | null {
  return customer.source === "OWN" ? null : customer.id;
}

/** Firma önerisi. En az 2 harf gerekir. */
export async function searchCustomers(
  query: string,
  options: { limit?: number; signal?: AbortSignal } = {},
) {
  const params = new URLSearchParams({
    q: query,
    limit: String(options.limit ?? 10),
  });
  const data = await apiFetch<{ customers: CustomerOption[] }>(
    `/customers/search?${params}`,
    { signal: options.signal },
  );
  return data.customers;
}

/** Seçilen firmanın adresi, çalışan sayısı ve görüşülen kişileri; bilgi yoksa null */
export async function getFirmContact(customer: CustomerOption) {
  const id = registryIdOf(customer);
  const params = new URLSearchParams(
    id ? { customerId: String(id) } : { name: customer.name },
  );
  const data = await apiFetch<{ contact: FirmContact | null }>(
    `/customers/firm-contact?${params}`,
  );
  return data.contact;
}

/** "12.11.2026 tarihli müşteri ziyaretinden" gibi açıklama */
export function describeSource(from: { source: "visit" | "checkup" | "cari"; date: string }) {
  if (from.source === "cari") return "DİA cari kartından";
  const day = new Date(from.date).toLocaleDateString("tr-TR");
  return `${day} tarihli ${from.source === "visit" ? "müşteri ziyaretinden" : "Check-Up formundan"}`;
}

/**
 * Listeden seçilmeden yazılan firma kaydedilmeden önce: benzer adlı kayıtlı firmalar
 * (harf hataları dahil). Yetkisi olmayan için her zaman boş liste döner.
 */
export async function findSimilarFirms(name: string) {
  const params = new URLSearchParams({ name });
  const data = await apiFetch<{ customers: CustomerOption[] }>(
    `/customers/similar?${params}`,
  );
  return data.customers;
}
