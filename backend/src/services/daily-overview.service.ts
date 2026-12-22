import type {
  DailyOverviewRepository,
  OverviewEntryRecord,
} from "../repositories/daily-overview.repository.js";
import type {
  DailyOverview,
  OverviewEntry,
  OverviewPerson,
  OverviewPersonDay,
} from "../types/daily-overview.js";
import type { VehicleSummary } from "../types/vehicle.js";
import {
  istanbulDayStart,
  toDateOnly,
  todayInIstanbul,
} from "../utils/istanbul-date.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Önce yapılanlar, sonra planlananlar; her grup girildiği sırayla */
const TYPE_ORDER = { DONE: 0, PLANNED: 1 } as const;

function byName(a: { user: OverviewPerson }, b: { user: OverviewPerson }) {
  return `${a.user.firstName} ${a.user.lastName}`.localeCompare(
    `${b.user.firstName} ${b.user.lastName}`,
    "tr",
  );
}

function toEntry(record: OverviewEntryRecord): OverviewEntry {
  return {
    id: record.id,
    type: record.type,
    description: record.description,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    transportMode: record.transportMode,
    vehicle: record.vehicle,
    personalPlate: record.personalPlate,
  };
}

export class DailyOverviewService {
  constructor(private readonly repository: DailyOverviewRepository) { }

  async getDay(date?: string): Promise<DailyOverview> {
    const today = todayInIstanbul();
    const day = date ?? today;
    const dayStart = istanbulDayStart(day);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS);

    const [records, assignments] = await Promise.all([
      this.repository.findEntries(toDateOnly(day)),
      this.repository.findAssignmentsForDay(dayStart, dayEnd),
    ]);

    // O gün aracı olan çalışanlar ve en son atanan araçları.
    // Atamalar başlangıç saatine göre sıralı geldiği için sonuncusu en güncel olanıdır.
    const latestVehicle = new Map<number, VehicleSummary>();
    const assignedUsers = new Map<number, OverviewPerson>();

    for (const assignment of assignments) {
      const { role, isActive, ...user } = assignment.user;
      latestVehicle.set(user.id, assignment.vehicle);

      // Kayıt girmesi beklenenler: aktif çalışanlar
      if (role === "USER" && isActive) assignedUsers.set(user.id, user);
    }

    // Kayıtları kişi bazında topla
    const people = new Map<number, OverviewPersonDay>();

    for (const record of records) {
      const entry = people.get(record.userId) ?? {
        user: record.user,
        vehicles: [],
        ownTransport: null,
        entries: [],
      };
      entry.entries.push(toEntry(record));
      people.set(record.userId, entry);
    }

    for (const person of people.values()) {
      // Sadece en son atanan araç; o gün ataması yoksa son girdiği kaydın aracı
      const lastEntry = person.entries.reduce((a, b) =>
        b.createdAt > a.createdAt ? b : a,
      );
      const vehicle = latestVehicle.get(person.user.id) ?? lastEntry.vehicle;
      person.vehicles = vehicle ? [vehicle] : [];

      // Şirket aracı yoksa son kaydındaki ulaşım: şahsi araç ya da toplu taşıma
      if (!vehicle && lastEntry.transportMode !== "COMPANY_VEHICLE") {
        person.ownTransport = {
          mode: lastEntry.transportMode,
          personalPlate: lastEntry.personalPlate,
        };
      }

      person.entries.sort(
        (a, b) =>
          TYPE_ORDER[a.type] - TYPE_ORDER[b.type] ||
          a.createdAt.localeCompare(b.createdAt),
      );
    }

    const missing = [...assignedUsers.values()]
      .filter((user) => !people.has(user.id))
      .map((user) => {
        const vehicle = latestVehicle.get(user.id);
        return { user, vehicles: vehicle ? [vehicle] : [] };
      })
      .sort(byName);

    const done = records.filter((r) => r.type === "DONE").length;

    return {
      date: day,
      today,
      people: [...people.values()].sort(byName),
      missing,
      totals: {
        people: people.size,
        entries: records.length,
        done,
        planned: records.length - done,
        missing: missing.length,
      },
    };
  }
}