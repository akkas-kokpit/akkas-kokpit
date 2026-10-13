import { AppError } from "../errors/app-error.js";
import type { UserRepository } from "../repositories/user.repository.js";
import type {
  VehicleRepository,
  VehicleWithCurrentAssignment,
} from "../repositories/vehicle.repository.js";
import type {
  AssignableUser,
  AssignVehicleResult,
  CreateVehicleInput,
  VehicleListItem,
} from "../types/vehicle.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { normalizePlate } from "../utils/normalize-plate.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";
import { serializeVehicle } from "../utils/serialize-vehicle.js";

export class VehicleService {
  constructor(
    private readonly vehicleRepository: VehicleRepository,
    private readonly userRepository: UserRepository,
  ) {}

  async list(): Promise<VehicleListItem[]> {
    const vehicles = await this.vehicleRepository.findAll();

    return vehicles.map(serializeVehicle);
  }

  async create(payload: CreateVehicleInput): Promise<VehicleListItem> {
    const plate = normalizePlate(payload.plate);

    if (await this.vehicleRepository.findByPlate(plate)) {
      throw this.createPlateExistsError(plate);
    }

    try {
      const vehicle = await this.vehicleRepository.create({
        plate,
        brandModel: payload.brandModel.trim(),
      });

      return serializeVehicle(vehicle);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw this.createPlateExistsError(plate);
      }

      throw error;
    }
  }

  async listAssignableUsers(): Promise<AssignableUser[]> {
    const users = await this.vehicleRepository.findAssignableUsers();

    return users.map((user) => ({
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      currentVehicle: user.assignments[0]?.vehicle ?? null,
    }));
  }

  async assign(
    vehicleId: number,
    userId: number,
    actorId: number,
  ): Promise<AssignVehicleResult> {
    const vehicle = await this.findVehicleOrThrow(vehicleId);

    if (!vehicle.isActive) {
      throw new AppError("Pasif bir araç atanamaz.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "VEHICLE_INACTIVE",
      });
    }

    const user = await this.userRepository.findById(userId);

    if (!user) {
      throw new AppError("Çalışan bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "USER_NOT_FOUND",
      });
    }

    if (!user.isActive) {
      throw new AppError("Pasif bir çalışana araç atanamaz.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "USER_INACTIVE",
      });
    }

    // Araç zaten bu kişideyse yapılacak bir şey yok.
    if (vehicle.assignments[0]?.user.id === userId) {
      return { vehicle: serializeVehicle(vehicle), releasedVehicle: null };
    }

    try {
      const { releasedVehicle } = await this.vehicleRepository.assign(
        vehicleId,
        userId,
        actorId,
      );

      const updatedVehicle = await this.findVehicleOrThrow(vehicleId);

      return {
        vehicle: serializeVehicle(updatedVehicle),
        releasedVehicle,
      };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError(
          "Bu araç veya çalışan için aynı anda başka bir atama yapıldı. Listeyi yenileyip tekrar deneyin.",
          {
            statusCode: HTTP_STATUS.CONFLICT,
            code: "ASSIGNMENT_CONFLICT",
          },
        );
      }

      throw error;
    }
  }

  async unassign(vehicleId: number): Promise<VehicleListItem> {
    await this.findVehicleOrThrow(vehicleId);
    await this.vehicleRepository.endCurrentAssignment(vehicleId);

    const vehicle = await this.findVehicleOrThrow(vehicleId);

    return serializeVehicle(vehicle);
  }

  private async findVehicleOrThrow(
    id: number,
  ): Promise<VehicleWithCurrentAssignment> {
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
