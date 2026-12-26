import type { EntryPhotoItem, TransportModeValue } from "./daily-entry.js";
import type { PersonSummary, VehicleSummary } from "./vehicle.js";

export type OverviewPerson = PersonSummary & { phone: string | null };

export type OverviewEntry = {
  id: number;
  type: "DONE" | "PLANNED";
  description: string;
  createdAt: string;
  updatedAt: string;
  transportMode: TransportModeValue;
  vehicle: VehicleSummary | null;
  personalPlate: string | null;
  photos: EntryPhotoItem[];
};

/** Şirket aracı yerine kişinin sahaya nasıl çıktığı */
export type OverviewOwnTransport = {
  mode: "PERSONAL_VEHICLE" | "PUBLIC_TRANSPORT";
  personalPlate: string | null;
};

/** Bir kişinin o günkü kayıtları */
export type OverviewPersonDay = {
  user: OverviewPerson;
  /** O gün kullandığı araç(lar) */
  vehicles: VehicleSummary[];
  /** Şahsi araç ya da toplu taşımayla çıktıysa (son kaydına göre) */
  ownTransport: OverviewOwnTransport | null;
  /** O gün araç atanmış ama kişi onu kullanmamış (şahsi araç / toplu taşıma seçmiş) */
  unusedVehicle: VehicleSummary | null;
  entries: OverviewEntry[];
};

export type DailyOverview = {
  date: string;
  today: string;
  /** Kayıt girenler, ada göre sıralı */
  people: OverviewPersonDay[];
  /** O gün aracı olduğu halde hiç kayıt girmeyenler */
  missing: { user: OverviewPerson; vehicles: VehicleSummary[] }[];
  totals: {
    people: number;
    entries: number;
    done: number;
    planned: number;
    missing: number;
  };
};