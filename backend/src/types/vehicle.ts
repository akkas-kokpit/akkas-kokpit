export type VehicleUsageValue = "FIXED" | "POOL";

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
  usageType?: VehicleUsageValue;
};

export type UpdateVehicleInput = {
  brandModel?: string;
  usageType?: VehicleUsageValue;
  isActive?: boolean;
};

export type VehicleListItem = VehicleSummary & {
  usageType: VehicleUsageValue | null;
  isActive: boolean;
  /** Şu an devam eden atama */
  currentAssignment: {
    id: number;
    startedAt: string;
    endedAt: string | null;
    user: PersonSummary;
  } | null;
};
