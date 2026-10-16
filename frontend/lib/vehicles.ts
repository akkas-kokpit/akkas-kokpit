import { apiFetch } from "@/lib/api";

export type VehicleUsage = "FIXED" | "POOL";

export type VehicleSummary = {
  id: number;
  plate: string;
  brandModel: string;
};

export type Vehicle = VehicleSummary & {
  /** null = tür henüz belirlenmedi */
  usageType: VehicleUsage | null;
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

export const UNSET_USAGE_LABEL = "Belirlenmedi";

export function usageLabel(usage: VehicleUsage | null) {
  return usage ? USAGE_LABELS[usage] : UNSET_USAGE_LABEL;
}

export async function fetchVehicles(): Promise<Vehicle[]> {
  const result = await apiFetch<{ vehicles: Vehicle[] }>("/vehicles");
  return result.vehicles;
}

export async function createVehicle(input: {
  plate: string;
  brandModel: string;
  usageType: VehicleUsage | null;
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
