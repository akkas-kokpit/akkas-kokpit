
import { apiFetch } from "@/lib/api";

export type VehicleUsage = "FIXED" | "POOL";

export type VehicleLocation = "EUROPE" | "ANATOLIA" | "OTHER";

export type VehicleSummary = {
  id: number;
  plate: string;
  brandModel: string;
};

export type Vehicle = VehicleSummary & {
  /** null = kullanım türü henüz belirlenmedi */
  usageType: VehicleUsage | null;

  /** Mevcut eski kayıtlarda geçici olarak null olabilir */
  location: VehicleLocation | null;
  city: string | null;

  isActive: boolean;
  currentAssignment: {
    id: number;
    startedAt: string;
    endedAt: string | null;
    user: { id: number; firstName: string; lastName: string };
  } | null;
};

export const USAGE_LABELS: Record<VehicleUsage, string> = {
  POOL: "Değişken",
  FIXED: "Sabit",
};

export const LOCATION_LABELS: Record<VehicleLocation, string> = {
  EUROPE: "Avrupa Yakası",
  ANATOLIA: "Anadolu Yakası",
  OTHER: "Şehir Dışı",
};

export const UNSET_USAGE_LABEL = "Belirlenmedi";

export function usageLabel(usage: VehicleUsage | null) {
  return usage ? USAGE_LABELS[usage] : UNSET_USAGE_LABEL;
}

export function locationLabel(
  location: VehicleLocation | null,
  city: string | null = null,
) {
  if (!location) return "Konum girilmedi";

  if (location === "OTHER") {
    return city ? `Şehir Dışı - ${city}` : "Şehir Dışı";
  }

  return LOCATION_LABELS[location];
}

export async function fetchVehicles(): Promise<Vehicle[]> {
  const result = await apiFetch<{ vehicles: Vehicle[] }>("/vehicles");
  return result.vehicles;
}

export async function createVehicle(input: {
  plate: string;
  brandModel: string;
  usageType: VehicleUsage | null;
  location: VehicleLocation;
  city: string | null;
}): Promise<Vehicle> {
  const result = await apiFetch<{ vehicle: Vehicle }>("/vehicles", {
    method: "POST",
    body: JSON.stringify(input),
  });

  return result.vehicle;
}

export async function updateVehicle(
  id: number,
  input: {
    brandModel?: string;
    usageType?: VehicleUsage | null;
    location?: VehicleLocation | null;
    city?: string | null;
    isActive?: boolean;
  },
): Promise<Vehicle> {
  const result = await apiFetch<{ vehicle: Vehicle }>(`/vehicles/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });

  return result.vehicle;
}

export function fullName(person: { firstName: string; lastName: string }) {
  return `${person.firstName} ${person.lastName}`;
}
