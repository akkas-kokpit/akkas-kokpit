export type VehicleUsageValue = "FIXED" | "POOL";

export type VehicleLocationValue =
  | "EUROPE"
  | "ANATOLIA"
  | "OTHER";

export type VehicleSummary = {
  id: number;
  plate: string;
  brandModel: string;
};

export type PersonSummary = {
  id: number;
  firstName: string;
  lastName: string;
};

export type CreateVehicleInput = {
  plate: string;
  brandModel: string;
  usageType?: VehicleUsageValue | null;
  location?: VehicleLocationValue | null;
  city?: string | null;
};

export type UpdateVehicleInput = {
  brandModel?: string;
  usageType?: VehicleUsageValue | null;
  location?: VehicleLocationValue | null;
  city?: string | null;
  isActive?: boolean;
};

export type VehicleListItem = VehicleSummary & {
  usageType: VehicleUsageValue | null;
  location: VehicleLocationValue | null;
  city: string | null;
  isActive: boolean;
  currentAssignment: {
    id: number;
    startedAt: string;
    endedAt: string | null;
    user: PersonSummary;
  } | null;
};