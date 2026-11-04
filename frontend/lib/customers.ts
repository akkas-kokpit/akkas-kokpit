import { apiFetch } from "@/lib/api";

/** GET /customers/search yanıtındaki bir firma (TC Kimlik No dönmez) */
export type CustomerOption = {
  id: number;
  name: string;
  title: string | null;
  address1: string | null;
  address2: string | null;
  district: string | null;
  city: string | null;
  taxOffice: string | null;
  taxNumber: string | null;
  /** Adres 1 + Adres 2 + İlçe / Şehir */
  fullAddress: string;
};

/** Firma listesinde arama. En az 2 harf gerekir. */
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