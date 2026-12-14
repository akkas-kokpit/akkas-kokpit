import { apiFetch } from "@/lib/api";
import type { JobTitle } from "@/lib/personnel";

/**
 * Mail İmzaları sayfasındaki bir kişi (backend: GET /personnel/signatures,
 * "signatures:view-all" izni). Yalnızca imzada görünen bilgiler gelir.
 */
export type SignaturePersonRow = {
  userId: number;
  fullName: string;
  /** İmzada tamamı büyük yazılır (iki kelimelik soyadları için) */
  lastName: string;
  /** Outlook e-postası */
  email: string;
  /** Şirket cebi (formda düzenlenen alan) */
  phone: string | null;
  /** İmzada yazan cep: şirket cebi, yoksa kişi kartındaki şahsi telefon */
  signaturePhone: string | null;
  signaturePhoneSource: SignaturePhoneSource;
  jobTitleId: number | null;
  titleTr: string | null;
  titleEn: string | null;
  company: string | null;
};

export type SignaturePhoneSource = "company" | "personal" | null;

/**
 * Kişi kartı yanıtındaki (fetchProfile, /personnel/me/profile) imza cebi.
 * Backend güncellenmemişse alan gelmez; o zaman şirket cebi kullanılır.
 */
export type ProfileSignaturePhone = {
  signaturePhone?: string | null;
  signaturePhoneSource?: SignaturePhoneSource;
};

/** İmzada yazacak cep: önce şirket cebi, yoksa şahsi telefon */
export function signaturePhoneOf(
  profile: object,
  companyPhone: string | null | undefined,
): { phone: string | null; source: SignaturePhoneSource } {
  const p = profile as ProfileSignaturePhone;
  if (p.signaturePhone !== undefined) {
    return { phone: p.signaturePhone, source: p.signaturePhoneSource ?? null };
  }
  return companyPhone
    ? { phone: companyPhone, source: "company" }
    : { phone: null, source: null };
}

export type SignatureList = {
  people: SignaturePersonRow[];
  /** Eksikleri bu sayfadan doldurabilir mi ("signatures:edit" izni) */
  canEdit: boolean;
};

export async function fetchAllSignatures(): Promise<SignatureList> {
  return apiFetch<SignatureList>("/personnel/signatures", { cache: "no-store" });
}

/** Unvan + kaç kişide kullanıldığı (eski backend sayı göndermezse boş) */
export type SignatureJobTitle = JobTitle & { userCount?: number };

/** Unvan listesi (kişi kartındaki listeyle aynı) */
export async function fetchSignatureJobTitles(): Promise<SignatureJobTitle[]> {
  const r = await apiFetch<{ jobTitles: SignatureJobTitle[] }>(
    "/personnel/signatures/job-titles",
  );
  return r.jobTitles;
}

/**
 * Yanlış yazılmış unvanı düzeltir (yeni unvan oluşturmaz). Unvanı kullanan
 * herkesin kişi kartına ve imzasına yansır. İngilizcesi boş bırakılabilir.
 */
export async function renameSignatureJobTitle(
  id: number,
  nameTr: string,
  nameEn: string | null,
): Promise<SignatureJobTitle> {
  const r = await apiFetch<{ jobTitle: SignatureJobTitle }>(
    `/personnel/signatures/job-titles/${id}`,
    { method: "PATCH", body: JSON.stringify({ nameTr, nameEn }) },
  );
  return r.jobTitle;
}

/**
 * Yeni unvan (Türkçe + İngilizce). "Mail imzası bilgilerini düzenle" izni
 * yeter; kişi kartındaki unvan listesine de eklenir. Backend her kelimenin
 * baş harfini büyütür ("iş güvenliği uzmanı" -> "İş Güvenliği Uzmanı").
 */
export async function createSignatureJobTitle(
  nameTr: string,
  nameEn: string | null,
): Promise<JobTitle> {
  const r = await apiFetch<{ jobTitle: JobTitle }>(
    "/personnel/signatures/job-titles",
    { method: "POST", body: JSON.stringify({ nameTr, nameEn }) },
  );
  return r.jobTitle;
}

export type SignatureInfoInput = {
  jobTitleId?: number;
  phone?: string;
  /** Numara başkasının şirket cebiyse de kaydet (ortak hat; kullanıcı onayladı) */
  allowSharedPhone?: boolean;
};

/**
 * Unvan ve şirket cebini kaydeder. Değerler kişi kartına yazılır;
 * kart ve imza birlikte güncellenir.
 */
export async function updateSignatureInfo(
  userId: number,
  input: SignatureInfoInput,
): Promise<SignaturePersonRow> {
  const r = await apiFetch<{ person: SignaturePersonRow }>(
    `/personnel/signatures/${userId}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return r.person;
}

/** İmza için eksik bilgiler (Mail imzam sayfasıyla aynı kural) */
export function signatureMissingFields(p: {
  titleTr: string | null;
  /** İmzadaki cep (şirket cebi ya da şahsi telefon) */
  signaturePhone: string | null;
}): string[] {
  const missing: string[] = [];
  if (!p.titleTr) missing.push("Unvan");
  if (!p.signaturePhone) missing.push("Telefon");
  return missing;
}

/**
 * Kişi kartı / Mail İmzam verisinden imza formu satırı
 * (Mail İmzaları listesindekiyle aynı biçim).
 */
export function toSignatureRow(
  user: { id: number; firstName: string; lastName: string; email: string; phone: string | null },
  profile: {
    jobTitle: { id: number; nameTr: string; nameEn: string | null } | null;
    company: { name: string } | null;
  },
): SignaturePersonRow {
  const { phone, source } = signaturePhoneOf(profile, user.phone);
  return {
    userId: user.id,
    fullName: `${user.firstName} ${user.lastName}`.trim(),
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    signaturePhone: phone,
    signaturePhoneSource: source,
    jobTitleId: profile.jobTitle?.id ?? null,
    titleTr: profile.jobTitle?.nameTr ?? null,
    titleEn: profile.jobTitle?.nameEn ?? null,
    company: profile.company?.name ?? null,
  };
}

/**
 * Telefon karşılaştırma anahtarı: son 10 hane ("0 532 123 45 67", "+90 532…"
 * aynı sayılır). Backend'deki phoneKey (utils/phone-owner.ts) ile aynı kural.
 */
export function phoneKey(value: string | null | undefined): string | null {
  let digits = (value ?? "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("90")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits.length === 10 ? digits : null;
}

/**
 * İmzasında başka biriyle aynı numara görünen kişiler: kişi -> diğer kişilerin adları.
 * Yeni girişleri backend zaten engelliyor; bu, eskiden girilmiş tekrarları bulmak için.
 */
export function duplicatePhones(people: SignaturePersonRow[]): Map<number, string[]> {
  const byKey = new Map<string, SignaturePersonRow[]>();
  for (const p of people) {
    const key = phoneKey(p.signaturePhone);
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), p]);
  }
  const result = new Map<number, string[]>();
  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    for (const p of group) {
      result.set(
        p.userId,
        group.filter((o) => o.userId !== p.userId).map((o) => o.fullName),
      );
    }
  }
  return result;
}
