import type {
  AssignmentEndReasonValue,
  AssignmentKindValue,
} from "./assignment.js";
import type {
  PersonSummary,
  VehicleSummary,
  VehicleUsageValue,
} from "./vehicle.js";

export type ReportVehicle = VehicleSummary & {
  usageType: VehicleUsageValue | null;
  isActive: boolean;
};

/** Bir aracın rapor aralığındaki tek bir kullanım dönemi */
export type UsageSegment = {
  assignmentId: number;
  kind: AssignmentKindValue;
  user: PersonSummary;
  /** Atamanın kendi teslim / iade zamanı */
  startedAt: string;
  endedAt: string | null;
  /** Rapor aralığına kırpılmış hali */
  from: string;
  to: string;
  /** Şu ana kadar kullanılan süre (dakika, aralık içinde) */
  usedMinutes: number;
  isOngoing: boolean;
  isPlanned: boolean;
  endReason: AssignmentEndReasonValue | null;
  endedBy: PersonSummary | null;
  /** Geçici atamada aracın asıl sahibi */
  owner: PersonSummary | null;
  /**
   * Araçla birlikte giden ilave kişiler. Günlük raporda ve haftalık raporun
   * günlerinde sabit araçta o güne ait ilave kişiler de eklenir.
   */
  passengers: (PersonSummary & {
    /** Doluysa kişi bu ana kadar araçtaydı, sonra çıkarıldı */
    until?: string | null;
  })[];
  note: string | null;
  description: string | null;
};

export type CancelledItem = {
  assignmentId: number;
  kind: AssignmentKindValue;
  vehicle: VehicleSummary;
  user: PersonSummary;
  startedAt: string;
  endedAt: string | null;
  cancelledAt: string;
  cancelledBy: PersonSummary | null;
  reason: string | null;
};

export type ActivityItem = {
  id: number;
  at: string;
  actor: PersonSummary;
  type: "CREATED" | "UPDATED" | "ENDED" | "CANCELLED";
  vehicle: VehicleSummary;
  user: PersonSummary;
  description: string;
};

export type VehicleUsageRow = {
  vehicle: ReportVehicle;
  segments: UsageSegment[];
  /** Aralıktaki toplam kullanım (dakika, şu ana kadar) */
  usedMinutes: number;
  /** Mesai saatleri (08:00–18:00) içindeki kullanım */
  workMinutes: number;
  /** Değişken araçta mesai doluluk oranı (0–1). Sabit araçta null */
  utilization: number | null;
};

/**
 * Kişinin bir gün şahsi araçla ya da toplu taşımayla girdiği kayıtlar.
 * Aynı gün aynı ulaşımla birden çok kayıt varsa açıklamalar birleştirilir.
 */
export type OwnTransportItem = {
  date: string;
  user: PersonSummary;
  mode: "PERSONAL_VEHICLE" | "PUBLIC_TRANSPORT";
  /** Şahsi aracın plakası (toplu taşımada boş) */
  plate: string | null;
  description: string | null;
  /** O gün atanmış ama kullanılmamış şirket aracının plakası */
  unusedPlate: string | null;
};

export type DailyVehicleReport = {
  date: string;
  generatedAt: string;
  vehicles: VehicleUsageRow[];
  unusedVehicles: ReportVehicle[];
  /** Şahsi araç ve toplu taşımayla girilen kayıtlar */
  ownTransport: OwnTransportItem[];
  cancellations: CancelledItem[];
  activity: ActivityItem[];
  totals: {
    vehicles: number;
    used: number;
    unused: number;
    cancellations: number;
    changes: number;
  };
};

export type WeeklyVehicleRow = VehicleUsageRow & {
  days: { date: string; segments: UsageSegment[]; usedMinutes: number }[];
};

export type WeeklyPersonRow = {
  user: PersonSummary;
  /** Değişken araçlardaki toplam kullanım (dakika) */
  poolMinutes: number;
  vehicles: string[];
};

export type WeeklyVehicleReport = {
  start: string;
  end: string;
  days: string[];
  generatedAt: string;
  vehicles: WeeklyVehicleRow[];
  people: WeeklyPersonRow[];
  /** Şahsi araç ve toplu taşımayla girilen kayıtlar */
  ownTransport: OwnTransportItem[];
  cancellations: CancelledItem[];
  activity: ActivityItem[];
  totals: {
    vehicles: number;
    used: number;
    cancellations: number;
    changes: number;
  };
};