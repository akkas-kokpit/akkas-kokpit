import { apiFetch } from "@/lib/api";

/** QR'ın geçerli olduğu konum (Hesap Yönetimi > QR Lokasyonları). QR kodları sabittir. */
export type PdksLocation = {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PdksArea = { name: string; latitude: number; longitude: number; radiusMeters: number };

export type PdksLocationsResponse = {
  locations: PdksLocation[];
  /** PAGE: bu sayfadaki aktif lokasyonlar geçerli; ENV: hiç aktif lokasyon yok, sunucu ayarı geçerli */
  source: "PAGE" | "ENV";
  /** Sunucu ayarındaki (.env) ofis konumları; "listeye aktar" için */
  envOffices: PdksArea[];
};

export type PdksLocationInput = {
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  isActive?: boolean;
};

export async function fetchPdksLocations(): Promise<PdksLocationsResponse> {
  const result = await apiFetch<{ data: PdksLocationsResponse }>("/pdks/locations");
  return result.data;
}

export async function createPdksLocation(input: PdksLocationInput): Promise<PdksLocation> {
  const result = await apiFetch<{ data: PdksLocation }>("/pdks/locations", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return result.data;
}

/** Sunucu ayarındaki ofis konumlarını listeye ekler */
export async function importPdksEnvOffices(): Promise<{ added: number }> {
  const result = await apiFetch<{ data: { added: number } }>("/pdks/locations/import-env", { method: "POST" });
  return result.data;
}

export async function updatePdksLocation(id: number, input: Partial<PdksLocationInput>): Promise<PdksLocation> {
  const result = await apiFetch<{ data: PdksLocation }>(`/pdks/locations/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return result.data;
}

export async function deletePdksLocation(id: number): Promise<void> {
  await apiFetch(`/pdks/locations/${id}`, { method: "DELETE" });
}
