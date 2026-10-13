import type {
  PersonSummary,
  VehicleSummary,
  VehicleUsageValue,
} from "./vehicle.js";

export type AssignmentStatus = "UPCOMING" | "ACTIVE" | "ENDED";

export type AssignmentItem = {
  id: number;
  startedAt: string;
  endedAt: string | null;
  note: string | null;
  status: AssignmentStatus;
  vehicle: VehicleSummary & { usageType: VehicleUsageValue };
  user: PersonSummary & { phone: string | null };
  assignedBy: PersonSummary;
  createdAt: string;
  updatedAt: string;
};

export type CreateAssignmentInput = {
  vehicleId: number;
  userId: number;
  startedAt: string;
  endedAt?: string | null;
  note?: string | null;
};

export type UpdateAssignmentInput = {
  userId?: number;
  startedAt?: string;
  endedAt?: string | null;
  note?: string | null;
};
