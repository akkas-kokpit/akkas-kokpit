import { apiFetch } from "@/lib/api";
import type { UserRole } from "@/lib/auth-storage";

export type VehicleSummary = {
  id: number;
  plate: string;
  brandModel: string;
};

export type Vehicle = VehicleSummary & {
  isActive: boolean;
  currentAssignment: {
    id: number;
    startedAt: string;
    user: {
      id: number;
      firstName: string;
      lastName: string;
    };
  } | null;
};

export type AssignableUser = {
  id: number;
  firstName: string;
  lastName: string;
  role: UserRole;
  currentVehicle: VehicleSummary | null;
};

export type AssignResult = {
  vehicle: Vehicle;
  releasedVehicle: VehicleSummary | null;
};

export async function fetchVehicles(): Promise<Vehicle[]> {
  const result = await apiFetch<{ vehicles: Vehicle[] }>("/vehicles");
  return result.vehicles;
}

export async function fetchAssignableUsers(): Promise<AssignableUser[]> {
  const result = await apiFetch<{ users: AssignableUser[] }>(
    "/vehicles/assignable-users",
  );
  return result.users;
}

export async function createVehicle(
  plate: string,
  brandModel: string,
): Promise<Vehicle> {
  const result = await apiFetch<{ vehicle: Vehicle }>("/vehicles", {
    method: "POST",
    body: JSON.stringify({ plate, brandModel }),
  });
  return result.vehicle;
}

export async function assignVehicle(
  vehicleId: number,
  userId: number,
): Promise<AssignResult> {
  return apiFetch<AssignResult>(`/vehicles/${vehicleId}/assignment`, {
    method: "PUT",
    body: JSON.stringify({ userId }),
  });
}

export async function unassignVehicle(vehicleId: number): Promise<Vehicle> {
  const result = await apiFetch<{ vehicle: Vehicle }>(
    `/vehicles/${vehicleId}/assignment`,
    { method: "DELETE" },
  );
  return result.vehicle;
}

export function fullName(person: { firstName: string; lastName: string }) {
  return `${person.firstName} ${person.lastName}`;
}
