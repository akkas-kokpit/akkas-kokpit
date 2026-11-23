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

/** Unvan listesi (kişi kartındaki listeyle aynı) */
export async function fetchSignatureJobTitles(): Promise<JobTitle[]> {
  const r = await apiFetch<{ jobTitles: JobTitle[] }>(
    "/personnel/signatures/job-titles",
  );
  return r.jobTitles;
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
