import { AppError } from "../errors/app-error.js";
import type {
  DailyEntryRepository,
  DailyEntryWithVehicle,
} from "../repositories/daily-entry.repository.js";
import type {
  CreateDailyEntryInput,
  DailyEntryItem,
  MyDayResponse,
  UpdateDailyEntryInput,
} from "../types/daily-entry.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  fromDateOnly,
  toDateOnly,
  todayInIstanbul,
} from "../utils/istanbul-date.js";

const UPCOMING_LIMIT = 10;

type DayAssignments = Awaited<
  ReturnType<DailyEntryRepository["findAssignmentsForDay"]>
>;

export class DailyEntryService {
  constructor(private readonly dailyEntryRepository: DailyEntryRepository) { }

  async getMyDay(userId: number, date?: string): Promise<MyDayResponse> {
    const today = todayInIstanbul();
    const day = date ?? today;

    const [entries, dayAssignments] = await Promise.all([
      this.dailyEntryRepository.findByUserAndDate(userId, toDateOnly(day)),
      this.dailyEntryRepository.findAssignmentsForDay(userId, day),
    ]);

    return {
      date: day,
      today,
      isLocked: day < today,
      currentVehicle: this.pickVehicle(dayAssignments, day === today),
      entries: entries.map((entry) => this.serialize(entry, today)),
    };
  }

  async getUpcoming(userId: number): Promise<DailyEntryItem[]> {
    const today = todayInIstanbul();
    const entries = await this.dailyEntryRepository.findUpcoming(
      userId,
      toDateOnly(today),
      UPCOMING_LIMIT,
    );

    return entries.map((entry) => this.serialize(entry, today));
  }

  async create(
    userId: number,
    payload: CreateDailyEntryInput,
  ): Promise<DailyEntryItem> {
    const today = todayInIstanbul();
    this.assertNotLocked(payload.entryDate, today);

    const dayAssignments =
      await this.dailyEntryRepository.findAssignmentsForDay(
        userId,
        payload.entryDate,
      );
    const vehicle = this.pickVehicle(
      dayAssignments,
      payload.entryDate === today,
    );

    if (!vehicle) {
      throw new AppError(
        "Bu gün için sana atanmış araç yok. Kayıt girebilmek için araç yöneticisiyle görüş.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "NO_ASSIGNED_VEHICLE",
        },
      );
    }

    const entry = await this.dailyEntryRepository.create({
      userId,
      vehicleId: vehicle.id,
      entryDate: toDateOnly(payload.entryDate),
      type: "PLANNED",
      description: payload.description.trim(),
    });

    return this.serialize(entry, today);
  }

  async update(
    userId: number,
    entryId: number,
    payload: UpdateDailyEntryInput,
  ): Promise<DailyEntryItem> {
    const today = todayInIstanbul();
    const entry = await this.findOwnedOrThrow(userId, entryId);
    this.assertNotLocked(fromDateOnly(entry.entryDate), today);

    const updated = await this.dailyEntryRepository.update(entryId, {
      description: payload.description?.trim(),
    });

    return this.serialize(updated, today);
  }

  async remove(userId: number, entryId: number): Promise<void> {
    const entry = await this.findOwnedOrThrow(userId, entryId);
    this.assertNotLocked(fromDateOnly(entry.entryDate), todayInIstanbul());

    await this.dailyEntryRepository.delete(entryId);
  }

  /**
   * Gün içinde birden fazla araç varsa kaydın bağlanacağı araç:
   * - Bugün: şu an elinde olan araç; yoksa en son bıraktığı araç
   *   (12:30'da yazılan not sabah kullandığı araca); hiç kullanmadıysa sıradaki.
   * - Diğer günler (önceden yazılan plan): günün ilk aracı.
   */
  private pickVehicle(assignments: DayAssignments, isToday: boolean) {
    if (assignments.length === 0) {
      return null;
    }

    if (isToday) {
      const now = new Date();
      const active = assignments.find(
        (item) =>
          item.startedAt <= now && (!item.endedAt || item.endedAt > now),
      );

      if (active) {
        return active.vehicle;
      }

      // Elinde araç yok: en son bıraktığı araç
      const lastReturned = assignments
        .filter((item) => item.endedAt && item.endedAt <= now)
        .sort((a, b) => b.endedAt!.getTime() - a.endedAt!.getTime())[0];

      if (lastReturned) {
        return lastReturned.vehicle;
      }
    }

    return assignments[0].vehicle;
  }

  private async findOwnedOrThrow(
    userId: number,
    entryId: number,
  ): Promise<DailyEntryWithVehicle> {
    const entry = await this.dailyEntryRepository.findById(entryId);

    // Başkasının kaydı da "bulunamadı" döner; varlığı bile belli edilmez.
    if (!entry || entry.userId !== userId) {
      throw new AppError("Kayıt bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ENTRY_NOT_FOUND",
      });
    }

    return entry;
  }

  private assertNotLocked(date: string, today: string): void {
    if (date < today) {
      throw new AppError(
        "Geçmiş günlerin kayıtları kilitlidir, değişiklik yapılamaz.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "DATE_LOCKED",
        },
      );
    }
  }

  private serialize(
    entry: DailyEntryWithVehicle,
    today: string,
  ): DailyEntryItem {
    const entryDate = fromDateOnly(entry.entryDate);

    return {
      id: entry.id,
      entryDate,
      type: entry.type,
      description: entry.description,
      isLocked: entryDate < today,
      createdAt: entry.createdAt.toISOString(),
      updatedAt: entry.updatedAt.toISOString(),
      vehicle: entry.vehicle,
    };
  }
}