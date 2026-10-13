import type { UserRoleValue } from "../utils/user-role.js";

export type CreateVehicleInput = {
  plate: string;
  brandModel: string;
};

export type AssignVehicleInput = {
  userId: number;
};

export type VehicleSummary = {
  id: number;
  plate: string;
  brandModel: string;
};

export type VehicleListItem = VehicleSummary & {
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
  role: UserRoleValue;
  currentVehicle: VehicleSummary | null;
};

export type AssignVehicleResult = {
  vehicle: VehicleListItem;
  /** Atanan kişinin önceki aracı varsa, o araç artık boşta. */
  releasedVehicle: VehicleSummary | null;
};
