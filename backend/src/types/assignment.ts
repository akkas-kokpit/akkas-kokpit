import type {
  PersonSummary,
  VehicleSummary,
  VehicleUsageValue,
  VehicleLocationValue,
} from "./vehicle.js";

export type AssignmentStatus = "UPCOMING" | "ACTIVE" | "ENDED";

export type AssignmentKindValue = "REGULAR" | "TEMPORARY";

export type AssignmentEndReasonValue =
  | "ENDED_EARLY"
  | "HANDED_OVER"
  | "LENT"
  | "TAKEN_FOR_DAY"
  | "TAKEN_BACK";

export type AssignmentItem = {
  id: number;
  kind: AssignmentKindValue;
  location: VehicleLocationValue | null;
  city: string | null;
  startedAt: string;
  endedAt: string | null;
  note: string | null;
  status: AssignmentStatus;
  endReason: AssignmentEndReasonValue | null;
  vehicle: VehicleSummary & { usageType: VehicleUsageValue | null };
  user: PersonSummary & { phone: string | null };
  assignedBy: PersonSummary;
  endedBy: PersonSummary | null;
  /** Geçici atamada aracın asıl sahibi (iade sonrası araç ona döner) */
  owner: PersonSummary | null;
  /** Ne için gidildiği: ekipler (OSGB, KVK, Satış…). Seçilmediyse boş liste */
  teams: { id: number; name: string }[];
  createdAt: string;
  updatedAt: string;
};

export type CreateAssignmentInput = {
  vehicleId: number;
  userId: number;
  kind?: AssignmentKindValue;
  startedAt: string;
  endedAt?: string | null;
  note?: string | null;
  location?: VehicleLocationValue | null;
  city?: string | null;
  teamIds?: number[];
};

export type UpdateAssignmentInput = {
  userId?: number;
  startedAt?: string;
  endedAt?: string | null;
  note?: string | null;
  noteDate?: string;
  location?: VehicleLocationValue | null;
  city?: string | null;
  /** Gönderilirse atamanın ekipleri bu listeyle değiştirilir ([] = hepsini kaldır) */
  teamIds?: number[];
};

export type CancelAssignmentInput = {
  reason?: string | null;
};

export type EndAssignmentMode = "now" | "for-day" | "permanent";

export type EndAssignmentInput = {
  mode?: EndAssignmentMode;
};