import { AppError } from "../errors/app-error.js";
import type {
  DailyEntryRepository,
  DailyEntryWithVehicle,
} from "../repositories/daily-entry.repository.js";
import type {
  CreateDailyEntryInput,
  DailyEntryItem,
  MyDayResponse,
  PersonalVehicle,
  UpdateDailyEntryInput,
} from "../types/daily-entry.js";
import {
  detectPhotoMime,
  ENTRY_PHOTO_MAX_COUNT,
  entryPhotoLink,
  entryPhotoPath,
  removeEntryPhoto,
  saveEntryPhoto,
  verifyEntryPhotoToken,
} from "../utils/entry-photo-storage.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { isValidPlate, normalizePlate } from "../utils/normalize-plate.js";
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

    const [entries, dayAssignments, personal] = await Promise.all([
      this.dailyEntryRepository.findByUserAndDate(userId, toDateOnly(day)),
      this.dailyEntryRepository.findAssignmentsForDay(userId, day),
      this.dailyEntryRepository.findPersonalVehicle(userId),
    ]);

    return {
      date: day,
      today,
      isLocked: day < today,
      currentVehicle: this.pickVehicle(dayAssignments, day === today),
      personalVehicle: this.toPersonalVehicle(personal),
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

    // Atanmış araç varsa varsayılan şirket aracıdır; araç arızalı / serviste
    // olabileceği için çalışan şahsi araç ya da toplu taşıma da seçebilir.
    // O zaman kayda araç bağlanmaz (araç raporunda o gün kullanılmamış görünür).
    const mode = payload.transportMode;
    const transport =
      vehicle && (!mode || mode === "COMPANY_VEHICLE")
        ? {
          transportMode: "COMPANY_VEHICLE" as const,
          vehicleId: vehicle.id,
          personalPlate: null,
        }
        : await this.resolveOwnTransport(userId, payload);

    const entry = await this.dailyEntryRepository.create({
      userId,
      ...transport,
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
    await Promise.all(
      entry.photos.map((photo) => removeEntryPhoto(photo.storedName)),
    );
  }

  /** Kaydın sahibi, gün kilitlenmeden araç fotoğrafı ekler */
  async addPhoto(
    userId: number,
    entryId: number,
    data: Buffer,
  ): Promise<DailyEntryItem> {
    const today = todayInIstanbul();
    const entry = await this.findOwnedOrThrow(userId, entryId);
    this.assertNotLocked(fromDateOnly(entry.entryDate), today);

    const reject = (message: string, code: string) =>
      new AppError(message, {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code,
      });

    if (entry.transportMode !== "COMPANY_VEHICLE") {
      throw reject(
        "Fotoğraf yalnız şirket aracıyla girilen kayda eklenebilir.",
        "PHOTO_NOT_ALLOWED",
      );
    }

    if (entry.photos.length >= ENTRY_PHOTO_MAX_COUNT) {
      throw reject(
        `Bir kayda en fazla ${ENTRY_PHOTO_MAX_COUNT} fotoğraf eklenebilir.`,
        "PHOTO_LIMIT",
      );
    }

    const mimeType = detectPhotoMime(data);

    if (!mimeType) {
      throw reject(
        "Yalnız JPG, PNG ya da WebP fotoğraf eklenebilir.",
        "INVALID_FILE_TYPE",
      );
    }

    const storedName = await saveEntryPhoto(data, mimeType);

    try {
      await this.dailyEntryRepository.addPhoto({
        entryId,
        storedName,
        mimeType,
        size: data.length,
      });
    } catch (error) {
      // Kayıt bu arada silindiyse dosya sahipsiz kalmasın
      await removeEntryPhoto(storedName);
      throw error;
    }

    return this.serialize(await this.findOwnedOrThrow(userId, entryId), today);
  }

  async removePhoto(
    userId: number,
    entryId: number,
    photoId: number,
  ): Promise<void> {
    const entry = await this.findOwnedOrThrow(userId, entryId);
    this.assertNotLocked(fromDateOnly(entry.entryDate), todayInIstanbul());

    const photo = entry.photos.find((item) => item.id === photoId);
    if (!photo) throw this.photoNotFound();

    await this.dailyEntryRepository.deletePhoto(photo.id);
    await removeEntryPhoto(photo.storedName);
  }

  /** Süreli bağlantıdaki fotoğraf; bağlantı yalnız kaydı görebilene verilir */
  async getPhotoFile(token: string): Promise<{ path: string; mimeType: string }> {
    const photoId = verifyEntryPhotoToken(token);
    const photo = photoId
      ? await this.dailyEntryRepository.findPhoto(photoId)
      : null;

    if (!photo) throw this.photoNotFound();

    return { path: entryPhotoPath(photo.storedName), mimeType: photo.mimeType };
  }

  private photoNotFound(): AppError {
    return new AppError("Fotoğraf bulunamadı.", {
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: "PHOTO_NOT_FOUND",
    });
  }

  /**
   * Şirket aracı dışındaki ulaşım: şahsi araç ya da toplu taşıma. Atanmış
   * aracı olmayan günde bu ikisinden biri zorunludur. Şahsi araçta plaka girilmemişse profildeki plaka kullanılır;
   * profilde plaka yoksa girilen plaka profile de kaydedilir.
   */
  private async resolveOwnTransport(
    userId: number,
    payload: CreateDailyEntryInput,
  ) {
    const mode = payload.transportMode;

    if (mode !== "PERSONAL_VEHICLE" && mode !== "PUBLIC_TRANSPORT") {
      throw new AppError(
        "Bu gün sana atanmış şirket aracı yok. Sahaya nasıl çıktığını seç: şahsi araç ya da toplu taşıma.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "TRANSPORT_REQUIRED",
          errors: [{ field: "transportMode", message: "Ulaşım şeklini seç." }],
        },
      );
    }

    if (mode === "PUBLIC_TRANSPORT") {
      return { transportMode: mode, vehicleId: null, personalPlate: null };
    }

    const profile = await this.dailyEntryRepository.findPersonalVehicle(userId);
    const raw = payload.personalPlate?.trim() || profile?.personalVehiclePlate;

    if (!raw) {
      throw new AppError("Şahsi aracının plakasını gir.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "PERSONAL_PLATE_REQUIRED",
        errors: [{ field: "personalPlate", message: "Plaka zorunludur." }],
      });
    }

    const plate = normalizePlate(raw);

    if (!isValidPlate(plate)) {
      throw new AppError("Plaka 34 ABC 123 biçiminde olmalı.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "INVALID_PLATE",
        errors: [{ field: "personalPlate", message: "Geçersiz plaka." }],
      });
    }

    if (!profile?.personalVehiclePlate) {
      await this.dailyEntryRepository.savePersonalPlate(userId, plate);
    }

    return { transportMode: mode, vehicleId: null, personalPlate: plate };
  }

  private toPersonalVehicle(
    profile: {
      personalVehiclePlate: string | null;
      personalVehicleModel: string | null;
    } | null,
  ): PersonalVehicle | null {
    if (!profile?.personalVehiclePlate) return null;

    return {
      plate: profile.personalVehiclePlate,
      model: profile.personalVehicleModel,
    };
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
      transportMode: entry.transportMode,
      vehicle: entry.vehicle,
      personalPlate: entry.personalPlate,
      photos: entry.photos.map(entryPhotoLink),
    };
  }
}