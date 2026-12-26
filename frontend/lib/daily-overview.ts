import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { clearSession, getAccessToken } from "@/lib/auth-storage";
import type { EntryPhoto } from "@/lib/entry-photos";

type Person = {
  id: number;
  firstName: string;
  lastName: string;
  phone: string | null;
};
type VehicleSummary = { id: number; plate: string; brandModel: string };

export type OverviewEntry = {
  id: number;
  type: "DONE" | "PLANNED";
  description: string;
  createdAt: string;
  updatedAt: string;
  transportMode: "COMPANY_VEHICLE" | "PERSONAL_VEHICLE" | "PUBLIC_TRANSPORT";
  vehicle: VehicleSummary | null;
  personalPlate: string | null;
  photos: EntryPhoto[];
};

/** Şirket aracı yerine kişinin sahaya nasıl çıktığı */
export type OverviewOwnTransport = {
  mode: "PERSONAL_VEHICLE" | "PUBLIC_TRANSPORT";
  personalPlate: string | null;
};

export type OverviewPersonDay = {
  user: Person;
  vehicles: VehicleSummary[];
  ownTransport: OverviewOwnTransport | null;
  /** O gün araç atanmış ama kişi onu kullanmamış */
  unusedVehicle: VehicleSummary | null;
  entries: OverviewEntry[];
};

export type DailyOverview = {
  date: string;
  today: string;
  people: OverviewPersonDay[];
  missing: { user: Person; vehicles: VehicleSummary[] }[];
  totals: {
    people: number;
    entries: number;
    done: number;
    planned: number;
    missing: number;
  };
};

export async function fetchDailyOverview(date: string): Promise<DailyOverview> {
  const result = await apiFetch<{ overview: DailyOverview }>(
    `/daily-overview?${new URLSearchParams({ date })}`,
  );
  return result.overview;
}

/** Günün kayıtlarını Excel olarak indirir */
export async function downloadDailyOverview(date: string): Promise<void> {
  const token = getAccessToken();

  let response: Response;
  try {
    response = await fetch(
      `${API_URL}/daily-overview/export?${new URLSearchParams({ date })}`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
  } catch {
    throw new ApiError(
      "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.",
      0,
      "NETWORK_ERROR",
    );
  }

  if (response.status === 401) {
    clearSession();
    window.location.replace("/login");
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(
      data?.message ?? "Dosya indirilemedi.",
      response.status,
      data?.code,
    );
  }

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `gunluk-kayitlar-${date}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
