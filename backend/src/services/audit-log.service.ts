
import {
    AuditAction,
    AuditModule,
    type PrismaClient,
} from "../generated/prisma/client.js";

import { prisma } from "../config/env.js";

export type CreateAuditLogInput = {
    userId?: number | null;
    action: AuditAction;
    module: AuditModule;
    entityId?: string | number | null;
    details?: string | null;
    ipAddress?: string | null;
};

export class AuditLogService {
    constructor(private readonly prisma: PrismaClient) { }

    async create(input: CreateAuditLogInput) {
        return this.prisma.auditLog.create({
            data: {
                userId: input.userId ?? null,
                action: input.action,
                module: input.module,
                entityId: input.entityId == null
                    ? null
                    : String(input.entityId),
                details: input.details ?? null,
                ipAddress: input.ipAddress ?? null,
            },
        });
    }

}
export const auditLogService = new AuditLogService(prisma);