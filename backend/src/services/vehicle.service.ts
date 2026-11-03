import { AppError } from "../errors/app-error.js";
import type {
  VehicleRepository,
  VehicleWithCurrentAssignment,
} from "../repositories/vehicle.repository.js";
import type {
  CreateVehicleInput,
  UpdateVehicleInput,
  VehicleListItem,
} from "../types/vehicle.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { normalizePlate } from "../utils/normalize-plate.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";
import { serializeVehicle } from "../utils/serialize-vehicle.js";
import type { VehicleUsage } from "../generated/prisma/client.js";
import type { VehicleLocationValue } from "../types/vehicle.js";

// Değişken araçlar üstte, sabitler altta
// Türü belirlenmemişler en üstte, sonra değişkenler, sonra sabitler
function usageRank(usage: VehicleUsage | null): number {
  if (usage === null) return 0;
  return usage === "POOL" ? 1 : 2;
}

function resolveLocation(
  location: VehicleLocationValue | null,
  city: string | null | undefined,
) {
  const normalizedCity = city?.trim() || null;

  if (location === "OTHER" && !normalizedCity) {
    throw new AppError("Diğer konumu için şehir seçilmelidir.", {
      statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: "VEHICLE_CITY_REQUIRED",
      errors: [
        {
          field: "city",
          message: "Şehir seçimi zorunludur.",
        },
      ],
    });
  }

  if (location !== "OTHER") {
    return { location, city: null };
  }

  return { location, city: normalizedCity };
}

export class VehicleService {
  constructor(private readonly vehicleRepository: VehicleRepository) { }

  async list(): Promise<VehicleListItem[]> {
    const vehicles = await this.vehicleRepository.findAll();

    return vehicles
      .map(serializeVehicle)
      .sort(
        (a, b) =>
          Number(b.isActive) - Number(a.isActive) ||
          usageRank(a.usageType) - usageRank(b.usageType) ||
          a.plate.localeCompare(b.plate, "tr"),
      );
  }
  async create(payload: CreateVehicleInput): Promise<VehicleListItem> {
    const plate = normalizePlate(payload.plate);

    if (await this.vehicleRepository.findByPlate(plate)) {
      throw this.createPlateExistsError(plate);
    }

    try {
      const locationData = resolveLocation(
        payload.location ?? null,
        payload.city,
      );

      const vehicle = await this.vehicleRepository.create({
        plate,
        brandModel: payload.brandModel.trim(),
        usageType: payload.usageType ?? null,
        ...locationData,
      });

      return serializeVehicle(vehicle);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw this.createPlateExistsError(plate);
      }
      throw error;
    }
  }

  async update(
    vehicleId: number,
    payload: UpdateVehicleInput,
  ): Promise<VehicleListItem> {
    const vehicle = await this.findOrThrow(vehicleId);

    const locationChanged =
      payload.location !== undefined ||
      payload.city !== undefined;

    const locationData = locationChanged
      ? resolveLocation(
        payload.location !== undefined
          ? payload.location
          : vehicle.location,
        payload.city !== undefined
          ? payload.city
          : payload.location !== undefined
            ? null
            : vehicle.city,
      )
      : {};

    if (payload.usageType === null && vehicle.usageType !== null) {
      throw new AppError(
        "Türü belirlenmiş bir araç tekrar belirlenmemiş yapılamaz.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "VEHICLE_USAGE_REQUIRED",
          errors: [
            { field: "usageType", message: "Değişken ya da Sabit seçin." },
          ],
        },
      );
    }

    if (
      payload.usageType === "POOL" &&
      vehicle.usageType === "FIXED" &&
      (await this.vehicleRepository.hasOpenEndedAssignment(vehicleId))
    ) {
      throw new AppError(
        "Bu aracın süresiz bir ataması var. Değişken yapmadan önce atamayı bitirin.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "VEHICLE_HAS_OPEN_ASSIGNMENT",
        },
      );
    }

    if (
      payload.isActive === false &&
      vehicle.isActive &&
      (await this.vehicleRepository.hasActiveOrUpcomingAssignment(vehicleId))
    ) {
      throw new AppError(
        "Aracın devam eden ya da ileri tarihli ataması var. Pasife almadan önce atamaları kaldırın.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "VEHICLE_HAS_ASSIGNMENTS",
        },
      );
    }
    const updated = await this.vehicleRepository.update(vehicleId, {
      brandModel: payload.brandModel?.trim(),
      usageType: payload.usageType,
      isActive: payload.isActive,
      ...locationData,
    });

    return serializeVehicle(updated);
  }

  private async findOrThrow(id: number): Promise<VehicleWithCurrentAssignment> {
    const vehicle = await this.vehicleRepository.findById(id);

    if (!vehicle) {
      throw new AppError("Araç bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "VEHICLE_NOT_FOUND",
      });
    }

    return vehicle;
  }

  private createPlateExistsError(plate: string): AppError {
    return new AppError(`${plate} plakalı araç zaten kayıtlı.`, {
      statusCode: HTTP_STATUS.CONFLICT,
      code: "PLATE_ALREADY_EXISTS",
      errors: [{ field: "plate", message: "Bu plaka zaten kayıtlı." }],
    });
  }
}
