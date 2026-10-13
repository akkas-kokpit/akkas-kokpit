import type { VehicleUsage } from "../generated/prisma/client.js";

import { AppError } from "../errors/app-error.js";
import {
  AssignmentConflictError,
  type AssignmentRepository,
  type AssignmentWithRelations,
} from "../repositories/assignment.repository.js";
import type { UserRepository } from "../repositories/user.repository.js";
import type { VehicleRepository } from "../repositories/vehicle.repository.js";
import type {
  AssignmentItem,
  AssignmentStatus,
  CreateAssignmentInput,
  UpdateAssignmentInput,
} from "../types/assignment.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  formatIstanbulDateTime,
  istanbulDayStart,
  todayInIstanbul,
} from "../utils/istanbul-date.js";
import { isOverlapConstraintError } from "../utils/prisma-errors.js";

function normalizeNote(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function statusOf(
  assignment: { startedAt: Date; endedAt: Date | null },
  now: Date,
): AssignmentStatus {
  if (assignment.startedAt > now) return "UPCOMING";
  if (assignment.endedAt && assignment.endedAt <= now) return "ENDED";
  return "ACTIVE";
}

function unprocessable(message: string, code: string): AppError {
  return new AppError(message, {
    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
    code,
  });
}

export class AssignmentService {
  constructor(
    private readonly assignmentRepository: AssignmentRepository,
    private readonly vehicleRepository: VehicleRepository,
    private readonly userRepository: UserRepository,
  ) {}

  async list(from: string, to: string): Promise<AssignmentItem[]> {
    const now = new Date();
    const assignments = await this.assignmentRepository.findInRange(
      new Date(from),
      new Date(to),
    );
    return assignments.map((item) => this.serialize(item, now));
  }

  async create(
    actorId: number,
    payload: CreateAssignmentInput,
  ): Promise<{ assignment: AssignmentItem; released: AssignmentItem[] }> {
    const vehicle = await this.vehicleRepository.findById(payload.vehicleId);

    if (!vehicle) {
      throw new AppError("Araç bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "VEHICLE_NOT_FOUND",
      });
    }

    if (!vehicle.isActive) {
      throw unprocessable("Pasif bir araç atanamaz.", "VEHICLE_INACTIVE");
    }

    await this.assertActiveUser(payload.userId);

    const startedAt = new Date(payload.startedAt);
    const endedAt = payload.endedAt ? new Date(payload.endedAt) : null;

    this.validateWindow(vehicle.usageType, startedAt, endedAt, true);

    try {
      const { assignment, released } = await this.assignmentRepository.create(
        {
          vehicleId: vehicle.id,
          userId: payload.userId,
          assignedById: actorId,
          startedAt,
          endedAt,
          note: normalizeNote(payload.note),
        },
        // Sabit araca süresiz atama = "aracı bu kişiye devret"
        { releaseOpenEnded: vehicle.usageType === "FIXED" && endedAt === null },
      );

      const now = new Date();

      return {
        assignment: this.serialize(assignment, now),
        released: released.map((item) => this.serialize(item, now)),
      };
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async update(
    assignmentId: number,
    payload: UpdateAssignmentInput,
  ): Promise<AssignmentItem> {
    const existing = await this.findOrThrow(assignmentId);
    const now = new Date();
    const status = statusOf(existing, now);

    if (status === "ENDED") {
      throw unprocessable(
        "Bitmiş bir atama değiştirilemez.",
        "ASSIGNMENT_ENDED",
      );
    }

    const changesUser =
      payload.userId !== undefined && payload.userId !== existing.userId;
    const changesStart =
      payload.startedAt !== undefined &&
      new Date(payload.startedAt).getTime() !== existing.startedAt.getTime();

    if (status === "ACTIVE" && (changesUser || changesStart)) {
      throw unprocessable(
        "Başlamış bir atamada kişi ve teslim zamanı değiştirilemez. Sadece iade zamanı ve not değiştirilebilir.",
        "ASSIGNMENT_STARTED",
      );
    }

    if (changesUser && payload.userId) {
      await this.assertActiveUser(payload.userId);
    }

    const next = {
      vehicleId: existing.vehicleId,
      userId: payload.userId ?? existing.userId,
      startedAt: payload.startedAt
        ? new Date(payload.startedAt)
        : existing.startedAt,
      endedAt:
        payload.endedAt === undefined
          ? existing.endedAt
          : payload.endedAt
            ? new Date(payload.endedAt)
            : null,
      note:
        payload.note === undefined
          ? existing.note
          : normalizeNote(payload.note),
    };

    this.validateWindow(
      existing.vehicle.usageType,
      next.startedAt,
      next.endedAt,
      status === "UPCOMING",
    );

    try {
      const updated = await this.assignmentRepository.update(
        assignmentId,
        next,
      );
      return this.serialize(updated, new Date());
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /** Başlamamışsa siler, devam ediyorsa şu an bitirir. */
  async remove(
    assignmentId: number,
  ): Promise<{
    result: "deleted" | "ended";
    assignment: AssignmentItem | null;
  }> {
    const existing = await this.findOrThrow(assignmentId);
    const now = new Date();
    const status = statusOf(existing, now);

    if (status === "ENDED") {
      throw unprocessable(
        "Bitmiş atamalar silinemez, geçmiş kayıt olarak saklanır.",
        "ASSIGNMENT_ENDED",
      );
    }

    if (status === "UPCOMING") {
      await this.assignmentRepository.delete(assignmentId);
      return { result: "deleted", assignment: null };
    }

    const ended = await this.assignmentRepository.endAt(assignmentId, now);
    return { result: "ended", assignment: this.serialize(ended, now) };
  }

  private validateWindow(
    usageType: VehicleUsage,
    startedAt: Date,
    endedAt: Date | null,
    checkStart: boolean,
  ): void {
    const now = new Date();

    if (endedAt && endedAt <= startedAt) {
      throw unprocessable(
        "İade zamanı teslim zamanından sonra olmalıdır.",
        "INVALID_RANGE",
      );
    }

    if (usageType === "POOL" && !endedAt) {
      throw unprocessable(
        "Değişken araçlarda iade zamanı zorunludur.",
        "END_REQUIRED",
      );
    }

    if (endedAt && endedAt <= now) {
      throw unprocessable("İade zamanı geçmişte olamaz.", "END_IN_PAST");
    }

    if (checkStart && startedAt < istanbulDayStart(todayInIstanbul())) {
      throw unprocessable(
        "Teslim zamanı bugünden önce olamaz.",
        "START_IN_PAST",
      );
    }
  }

  private async assertActiveUser(userId: number): Promise<void> {
    const user = await this.userRepository.findById(userId);

    if (!user) {
      throw new AppError("Kişi bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "USER_NOT_FOUND",
      });
    }

    if (!user.isActive) {
      throw unprocessable("Pasif bir kişiye araç atanamaz.", "USER_INACTIVE");
    }
  }

  private async findOrThrow(id: number): Promise<AssignmentWithRelations> {
    const assignment = await this.assignmentRepository.findById(id);

    if (!assignment) {
      throw new AppError("Atama bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ASSIGNMENT_NOT_FOUND",
      });
    }

    return assignment;
  }

  private mapError(error: unknown): unknown {
    if (error instanceof AssignmentConflictError) {
      const other = error.assignment;
      const person = `${other.user.firstName} ${other.user.lastName}`;
      const range = `${formatIstanbulDateTime(other.startedAt)} – ${
        other.endedAt ? formatIstanbulDateTime(other.endedAt) : "süresiz"
      }`;

      const message =
        error.kind === "vehicle"
          ? `${other.vehicle.plate} bu zaman aralığında ${person} adına atanmış (${range}).`
          : `${person} bu zaman aralığında ${other.vehicle.plate} plakalı aracı kullanıyor (${range}).`;

      return new AppError(message, {
        statusCode: HTTP_STATUS.CONFLICT,
        code:
          error.kind === "vehicle"
            ? "VEHICLE_TIME_CONFLICT"
            : "USER_TIME_CONFLICT",
      });
    }

    if (isOverlapConstraintError(error)) {
      return new AppError(
        "Bu araç ya da kişi için aynı anda başka bir atama yapıldı. Listeyi yenileyip tekrar deneyin.",
        { statusCode: HTTP_STATUS.CONFLICT, code: "ASSIGNMENT_CONFLICT" },
      );
    }

    return error;
  }

  private serialize(item: AssignmentWithRelations, now: Date): AssignmentItem {
    return {
      id: item.id,
      startedAt: item.startedAt.toISOString(),
      endedAt: item.endedAt?.toISOString() ?? null,
      note: item.note,
      status: statusOf(item, now),
      vehicle: item.vehicle,
      user: item.user,
      assignedBy: item.assignedBy,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  }
}
