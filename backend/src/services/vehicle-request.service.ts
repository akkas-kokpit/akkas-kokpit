import { AppError } from "../errors/app-error.js";
import type {
    VehicleRequestRepository,
    VehicleRequestWithRelations,
} from "../repositories/vehicle-request.repository.js";
import type {
    CreateVehicleRequestInput,
    VehicleRequestItem,
    VehicleRequestView,
} from "../types/vehicle-request.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
    formatIstanbulDateTime,
    istanbulDayStart,
    todayInIstanbul,
} from "../utils/istanbul-date.js";
import { auditLogService } from "./audit-log.service.js";

function unprocessable(message: string, code: string): AppError {
    return new AppError(message, {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code,
    });
}

function notFound(): AppError {
    return new AppError("Araç talebi bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "VEHICLE_REQUEST_NOT_FOUND",
    });
}

/** Talep bu arada başka biri tarafından sonuçlandırıldıysa verilen mesaj */
function alreadyDecided(request: VehicleRequestWithRelations): AppError {
    const messages = {
        ASSIGNED: "Bu talebe az önce araç atandı.",
        REJECTED: "Bu talep az önce reddedildi.",
        CANCELLED: "Bu talep talep eden tarafından iptal edildi.",
        PENDING: "Talep güncellenemedi, listeyi yenileyip tekrar deneyin.",
    } as const;

    return new AppError(messages[request.status], {
        statusCode: HTTP_STATUS.CONFLICT,
        code: "VEHICLE_REQUEST_NOT_PENDING",
    });
}

function normalizeText(value: string | null | undefined): string | null {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
}

export class VehicleRequestService {
    constructor(private readonly repository: VehicleRequestRepository) { }

    /* ---------- Çalışan ---------- */

    async create(
        requesterId: number,
        payload: CreateVehicleRequestInput,
    ): Promise<VehicleRequestItem> {
        const startAt = new Date(payload.startAt);
        const endAt = new Date(payload.endAt);
        const now = new Date();

        if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime())) {
            throw unprocessable("Geçersiz tarih veya saat.", "INVALID_DATE");
        }

        if (endAt <= startAt) {
            throw unprocessable(
                "Bitiş zamanı başlangıçtan sonra olmalıdır.",
                "INVALID_RANGE",
            );
        }

        // Atama kurallarıyla aynı: bugünden önce başlayamaz, bitişi geçmiş olamaz
        if (startAt < istanbulDayStart(todayInIstanbul())) {
            throw unprocessable(
                "Geçmiş bir tarih için araç talep edilemez.",
                "START_IN_PAST",
            );
        }

        if (endAt <= now) {
            throw unprocessable("Bitiş zamanı geçmiş olamaz.", "END_IN_PAST");
        }

        const overlap = await this.repository.findOverlappingOpen(
            requesterId,
            startAt,
            endAt,
        );

        if (overlap) {
            const range = `${formatIstanbulDateTime(overlap.startAt)} – ${formatIstanbulDateTime(overlap.endAt)}`;
            throw new AppError(
                overlap.status === "PENDING"
                    ? `Bu aralıkta zaten bekleyen bir talebin var (${range}).`
                    : `Bu aralık için zaten araç atanmış bir talebin var (${range}).`,
                { statusCode: HTTP_STATUS.CONFLICT, code: "VEHICLE_REQUEST_OVERLAP" },
            );
        }

        const created = await this.repository.create({
            requesterId,
            startAt,
            endAt,
            destination: payload.destination.trim(),
            note: normalizeText(payload.note),
        });

        await auditLogService.create({
            userId: requesterId,
            action: "CREATE",
            module: "VEHICLE_REQUEST",
            entityId: created.id,
            details: `${formatIstanbulDateTime(startAt)} – ${formatIstanbulDateTime(endAt)}, ${created.destination}`,
        });

        return this.serialize(created, now);
    }

    async listMine(
        requesterId: number,
    ): Promise<{ requests: VehicleRequestItem[]; unseenCount: number }> {
        const now = new Date();
        const [list, unseenCount] = await Promise.all([
            this.repository.listMine(requesterId),
            this.repository.countUnseen(requesterId),
        ]);

        return {
            requests: list.map((item) => this.serialize(item, now)),
            unseenCount,
        };
    }

    /** "Araç taleplerim" açılınca sonuçlar görüldü sayılır, rozet söner */
    markSeen(requesterId: number): Promise<void> {
        return this.repository.markSeen(requesterId);
    }

    countUnseen(requesterId: number): Promise<number> {
        return this.repository.countUnseen(requesterId);
    }

    async cancel(requesterId: number, id: number): Promise<VehicleRequestItem> {
        const existing = await this.repository.findById(id);

        // Başkasının talebi de "bulunamadı" döner
        if (!existing || existing.requesterId !== requesterId) {
            throw notFound();
        }

        if (existing.status !== "PENDING") {
            throw unprocessable(
                existing.status === "ASSIGNED"
                    ? "Araç atanmış talep iptal edilemez. Aracı istemiyorsan yöneticine haber ver."
                    : "Sadece bekleyen talepler iptal edilebilir.",
                "VEHICLE_REQUEST_NOT_PENDING",
            );
        }

        if (!(await this.repository.cancel(id, requesterId))) {
            const fresh = await this.repository.findById(id);
            throw fresh ? alreadyDecided(fresh) : notFound();
        }

        await auditLogService.create({
            userId: requesterId,
            action: "CANCEL",
            module: "VEHICLE_REQUEST",
            entityId: id,
        });

        return this.serialize((await this.repository.findById(id))!, new Date());
    }

    /* ---------- Yönetici ---------- */

    async list(view: VehicleRequestView): Promise<VehicleRequestItem[]> {
        const now = new Date();
        const list =
            view === "pending"
                ? await this.repository.listPending()
                : await this.repository.listHistory();

        return list.map((item) => this.serialize(item, now));
    }

    countPending(): Promise<number> {
        return this.repository.countPending(new Date());
    }

    async getById(id: number): Promise<VehicleRequestItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();
        return this.serialize(existing, new Date());
    }

    async reject(
        actorId: number,
        id: number,
        reason: string,
    ): Promise<VehicleRequestItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();

        if (existing.status !== "PENDING") {
            throw alreadyDecided(existing);
        }

        const text = reason.trim();

        if (!(await this.repository.reject(id, actorId, text))) {
            const fresh = await this.repository.findById(id);
            throw fresh ? alreadyDecided(fresh) : notFound();
        }

        await auditLogService.create({
            userId: actorId,
            action: "UPDATE",
            module: "VEHICLE_REQUEST",
            entityId: id,
            details: `Reddedildi: ${text}`,
        });

        return this.serialize((await this.repository.findById(id))!, new Date());
    }

    private serialize(
        item: VehicleRequestWithRelations,
        now: Date,
    ): VehicleRequestItem {
        return {
            id: item.id,
            startAt: item.startAt.toISOString(),
            endAt: item.endAt.toISOString(),
            destination: item.destination,
            note: item.note,
            status: item.status,
            isExpired: item.status === "PENDING" && item.endAt <= now,
            requester: item.requester,
            decidedBy: item.decidedBy,
            decidedAt: item.decidedAt?.toISOString() ?? null,
            rejectReason: item.rejectReason,
            cancelledAt: item.cancelledAt?.toISOString() ?? null,
            assignment: item.assignment
                ? {
                    id: item.assignment.id,
                    startedAt: item.assignment.startedAt.toISOString(),
                    endedAt: item.assignment.endedAt?.toISOString() ?? null,
                    vehicle: item.assignment.vehicle,
                }
                : null,
            isUnseen:
                (item.status === "ASSIGNED" || item.status === "REJECTED") &&
                !item.requesterSeenAt,
            createdAt: item.createdAt.toISOString(),
        };
    }
}