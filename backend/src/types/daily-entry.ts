import type { VehicleSummary } from "./vehicle.js";

export type EntryTypeValue = "DONE" | "PLANNED";

export type CreateDailyEntryInput = {
  entryDate: string;
  type: EntryTypeValue;
  description: string;
};

export type UpdateDailyEntryInput = {
  type?: EntryTypeValue;
  description?: string;
};

export type DailyEntryItem = {
  id: number;
  entryDate: string;
  type: EntryTypeValue;
  description: string;
  isLocked: boolean;
  createdAt: string;
  updatedAt: string;
  vehicle: VehicleSummary;
};

export type MyDayResponse = {
  date: string;
  today: string;
  isLocked: boolean;
  currentVehicle: VehicleSummary | null;
  entries: DailyEntryItem[];
};
