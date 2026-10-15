import type { PersonSummary, VehicleSummary } from "./vehicle.js";

export type OverviewPerson = PersonSummary & { phone: string | null };

export type OverviewEntry = {
  id: number;
  type: "DONE" | "PLANNED";
  description: string;
  createdAt: string;
  updatedAt: string;
  vehicle: VehicleSummary;
};

/** Bir kişinin o günkü kayıtları */
export type OverviewPersonDay = {
  user: OverviewPerson;
  /** O gün kullandığı araç(lar) */
  vehicles: VehicleSummary[];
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
