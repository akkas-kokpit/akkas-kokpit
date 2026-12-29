import type { VehicleSummary } from "./vehicle.js";

export type EntryTypeValue = "DONE" | "PLANNED";


export type TransportModeValue =
  | "COMPANY_VEHICLE"
  | "PERSONAL_VEHICLE"
  | "PUBLIC_TRANSPORT";

/** Kişi profilindeki şahsi araç */
export type PersonalVehicle = {
  plate: string;
  model: string | null;
};

export type CreateDailyEntryInput = {
  entryDate: string;
  type: EntryTypeValue;
  description: string;
  /** O gün şirket aracı atanmışsa yok sayılır */
  transportMode?: TransportModeValue;
  /** Şahsi araçta plaka; boşsa profildeki plaka kullanılır */
  personalPlate?: string | null;
};

export type UpdateDailyEntryInput = {
  type?: EntryTypeValue;
  description?: string;
};

/** Araç fotoğrafı: path süreli bağlantı, API adresine eklenir */
export type EntryPhotoItem = { id: number; path: string };

export type DailyEntryItem = {
  id: number;
  entryDate: string;
  type: EntryTypeValue;
  description: string;
  isLocked: boolean;
  createdAt: string;
  updatedAt: string;
  transportMode: TransportModeValue;
  /** Şirket aracıyla girilen kayıtta araç; diğerlerinde null */
  vehicle: VehicleSummary | null;
  /** Şahsi araçla girilen kayıtta plaka */
  personalPlate: string | null;
  photos: EntryPhotoItem[];
};

export type MyDayResponse = {
  date: string;
  today: string;
  isLocked: boolean;
  currentVehicle: VehicleSummary | null;
  /** Kişi profilindeki şahsi araç: "Şahsi araç" seçiminde plaka buradan önerilir */
  personalVehicle: PersonalVehicle | null;
  entries: DailyEntryItem[];
};
