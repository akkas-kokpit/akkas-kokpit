import type { VehicleWithCurrentAssignment } from "../repositories/vehicle.repository.js";
import type { VehicleListItem } from "../types/vehicle.js";

export const serializeVehicle = (
  vehicle: VehicleWithCurrentAssignment,
): VehicleListItem => {
  const assignment = vehicle.assignments[0];

  return {
    id: vehicle.id,
    plate: vehicle.plate,
    brandModel: vehicle.brandModel,
    isActive: vehicle.isActive,
    currentAssignment: assignment
      ? {
          id: assignment.id,
          startedAt: assignment.startedAt.toISOString(),
          user: assignment.user,
        }
      : null,
  };
};
