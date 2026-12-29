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
import { entryPhotoLink } from "../utils/entry-photo-storage.js";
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
    photos: record.photos.map(entryPhotoLink),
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
        unusedVehicle: null,
        entries: [],
      };
      entry.entries.push(toEntry(record));
      people.set(record.userId, entry);
    }

    for (const person of people.values()) {
      // Başlıktaki araç: en son atanan araç; o gün ataması yoksa kaydın aracı
      const assigned = latestVehicle.get(person.user.id) ?? null;
      const byTime = [...person.entries].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt),
      );

      // Gün içinde şirket aracıyla girdiği kayıt varsa araç kullanılmıştır
      const lastCompany = byTime
        .filter((e) => e.transportMode === "COMPANY_VEHICLE")
        .at(-1);
      if (lastCompany) {
        const vehicle = assigned ?? lastCompany.vehicle;
        person.vehicles = vehicle ? [vehicle] : [];
      } else {
        // Hiç şirket aracıyla girmemiş: araç atanmışsa "kullanılmadı"
        person.unusedVehicle = assigned;
      }

      // Şahsi araç / toplu taşımayla girdiği son kayıt (ikisi de kullanıldıysa
      // başlıkta şirket aracıyla yan yana görünür; satırlarda ayrı ayrı yazar)
      const lastOwn = byTime
        .filter((e) => e.transportMode !== "COMPANY_VEHICLE")
        .at(-1);
      if (lastOwn && lastOwn.transportMode !== "COMPANY_VEHICLE") {
        person.ownTransport = {
          mode: lastOwn.transportMode,
          personalPlate: lastOwn.personalPlate,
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