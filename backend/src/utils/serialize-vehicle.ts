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
    usageType: vehicle.usageType,
    location: vehicle.location,
    city: vehicle.city,
    isActive: vehicle.isActive,
    currentAssignment: assignment
      ? {
        id: assignment.id,
        startedAt: assignment.startedAt.toISOString(),
        endedAt: assignment.endedAt?.toISOString() ?? null,
        user: assignment.user,
      }
      : null,
  };
};
