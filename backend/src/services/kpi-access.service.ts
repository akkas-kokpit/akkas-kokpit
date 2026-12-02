import type { Prisma } from "../generated/prisma/client.js";

import type { Permission } from "../constants/permissions.js";

import { AppError } from "../errors/app-error.js";

import {
  collectPermissions,
  PERMISSION_SOURCES,
} from "../utils/effective-permissions.js";

import { HTTP_STATUS } from "../utils/http-status.js";

export type KpiPermission =
  Extract<Permission, `kpi:${string}`>;

export class KpiAccessService {
  async assertPermission(
    tx: Prisma.TransactionClient,
    actorId: number,
    permission: KpiPermission,
    employeeId?: number,
  ) {
    if (
      !Number.isSafeInteger(actorId) ||
      actorId < 1
    ) {
      throw new AppError(
        "Gecersiz kullanici bilgisi.",
        {
          statusCode: HTTP_STATUS.UNAUTHORIZED,
          code: "KPI_INVALID_ACTOR",
        },
      );
    }

    const actor = await tx.user.findUnique({
      where: { id: actorId },
      select: {
        id: true,
        isActive: true,
        mustChangePassword: true,
        ...PERMISSION_SOURCES,
      },
    });

    if (!actor || !actor.isActive) {
      throw new AppError(
        "Aktif kullanici bulunamadi.",
        {
          statusCode: HTTP_STATUS.FORBIDDEN,
          code: "KPI_ACTOR_INACTIVE",
        },
      );
    }

    if (actor.mustChangePassword) {
      throw new AppError(
        "Once sifrenizi degistirmelisiniz.",
        {
          statusCode: HTTP_STATUS.FORBIDDEN,
          code: "PASSWORD_CHANGE_REQUIRED",
        },
      );
    }

    const permissions = collectPermissions(actor);

    if (
      !permissions.includes("kpi:view") ||
      !permissions.includes(permission)
    ) {
      throw new AppError(
        "Bu KPI islemi icin yetkiniz bulunmuyor.",
        {
          statusCode: HTTP_STATUS.FORBIDDEN,
          code: "KPI_PERMISSION_REQUIRED",
        },
      );
    }

    if (
      employeeId !== undefined &&
      employeeId === actorId &&
      (
        permission === "kpi:verify" ||
        permission === "kpi:finalize" ||
        permission === "kpi:adjust"
      )
    ) {
      throw new AppError(
        "Kendi performans kaydinizi onaylayamazsiniz.",
        {
          statusCode: HTTP_STATUS.FORBIDDEN,
          code: "KPI_SELF_APPROVAL_FORBIDDEN",
        },
      );
    }

    return {
      actorId: actor.id,
      permissions,
    };
  }
}

export const kpiAccessService =
  new KpiAccessService();