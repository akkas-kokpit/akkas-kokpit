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
  /** Şirket cebi */
  phone: string | null;
  jobTitleId: number | null;
  titleTr: string | null;
  titleEn: string | null;
  company: string | null;
};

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
  phone: string | null;
}): string[] {
  const missing: string[] = [];
  if (!p.titleTr) missing.push("Unvan");
  if (!p.phone) missing.push("Şirket cep");
  return missing;
}
