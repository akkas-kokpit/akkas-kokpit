import type { PersonSummary } from "./vehicle.js";

export type VehicleRequestStatusValue =
    | "PENDING"
    | "ASSIGNED"
    | "REJECTED"
    | "CANCELLED";

export type VehicleRequestItem = {
    id: number;
    startAt: string;
    endAt: string;
    destination: string;
    note: string | null;
    status: VehicleRequestStatusValue;
    /** Bekleyen talebin süresi geçti (bitiş zamanı geldi, kimse işlem yapmadı) */
    isExpired: boolean;
    requester: PersonSummary & { phone: string | null };
    decidedBy: PersonSummary | null;
    decidedAt: string | null;
    rejectReason: string | null;
    cancelledAt: string | null;
    /** Talebe yapılan atama (status = ASSIGNED ise dolu) */
    assignment: {
        id: number;
        startedAt: string;
        endedAt: string | null;
        vehicle: { id: number; plate: string; brandModel: string };
    } | null;
    /** Çalışan sonucu henüz görmedi (atandı / reddedildi) */
    isUnseen: boolean;
    createdAt: string;
};

export type CreateVehicleRequestInput = {
    startAt: string;
    endAt: string;
    destination: string;
    note?: string | null;
};

export type RejectVehicleRequestInput = {
    reason: string;
};

/** Yönetici listesi: bekleyenler ya da sonuçlananlar */
export type VehicleRequestView = "pending" | "history";