import { apiFetch } from "@/lib/api";
import type { CheckupData } from "@/lib/checkups";

/** Müşteriye gönderilen tek kullanımlık form linki */
export type CheckupFormLink = {
  id: number;
  companyName: string | null;
  createdAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  checkupId: number | null;
};

/** Sonuna #kod gelince müşteriye girişsiz ve menüsüz açılır: app/musteri-arayuzu */
const PUBLIC_FORM_PATH = "/musteri-arayuzu";

// --- Personel (giriş gerekir) ---

export async function fetchFormLinks(): Promise<CheckupFormLink[]> {
  const data = await apiFetch<{ links: CheckupFormLink[] }>("/checkup-links");
  return data.links;
}

/** Yeni link oluşturur ve tam adresini döner (adres sadece bu an görülebilir) */
export async function createFormLink(companyName: string): Promise<string> {
  const data = await apiFetch<{ link: { token: string } }>("/checkup-links", {
    method: "POST",
    body: JSON.stringify({ companyName }),
  });
  // Kod # işaretinden sonra: tarayıcı bu kısmı sunucuya göndermez, loglara düşmez
  return `${window.location.origin}${PUBLIC_FORM_PATH}#${data.link.token}`;
}

export async function revokeFormLink(id: number): Promise<void> {
  await apiFetch(`/checkup-links/${id}`, { method: "DELETE" });
}

// --- Müşteri (giriş yok) ---

export async function openPublicForm(token: string) {
  return apiFetch<{ companyName: string | null }>("/public/checkup-form", {
    headers: { "X-Form-Token": token },
    skipAuthRedirect: true,
  });
}

export async function submitPublicForm(
  token: string,
  payload: CheckupData,
): Promise<void> {
  await apiFetch("/public/checkup-form", {
    method: "POST",
    headers: { "X-Form-Token": token },
    body: JSON.stringify(payload),
    skipAuthRedirect: true,
  });
}
