import { apiFetch } from "@/lib/api";

/** Talep açılınca, iptal edilince, atanınca ya da reddedilince yayılır (menü rozeti yenilenir) */
export const VEHICLE_REQUESTS_CHANGED_EVENT = "vehicle-requests:changed";

export type VehicleRequestStatus = "PENDING" | "ASSIGNED" | "REJECTED" | "CANCELLED";

export type VehicleRequest = {
    id: number;
    startAt: string;
    endAt: string;
    destination: string;
    note: string | null;
    status: VehicleRequestStatus;
    /** Bekleyen talebin bitiş zamanı geçti, kimse işlem yapmadı */
    isExpired: boolean;
    requester: { id: number; firstName: string; lastName: string; phone: string | null };
    decidedBy: { id: number; firstName: string; lastName: string } | null;
    decidedAt: string | null;
    rejectReason: string | null;
    cancelledAt: string | null;
    assignment: {
        id: number;
        startedAt: string;
        endedAt: string | null;
        vehicle: { id: number; plate: string; brandModel: string };
    } | null;
    /** Çalışan sonucu henüz görmedi */
    isUnseen: boolean;
    createdAt: string;
};

export type VehicleRequestInput = {
    startAt: string;
    endAt: string;
    destination: string;
    note: string | null;
};

function notifyChanged() {
    window.dispatchEvent(new Event(VEHICLE_REQUESTS_CHANGED_EVENT));
}

/* ---------- Çalışan ---------- */

export async function fetchMyVehicleRequests(): Promise<{
    requests: VehicleRequest[];
    unseenCount: number;
}> {
    return apiFetch("/vehicle-requests/mine");
}

export async function fetchUnseenVehicleRequestCount(): Promise<number> {
    const result = await apiFetch<{ count: number }>("/vehicle-requests/mine/unseen-count");
    return result.count;
}

/** "Araç taleplerim" açılınca sonuçlar görüldü sayılır */
export async function markVehicleRequestsSeen(): Promise<void> {
    await apiFetch("/vehicle-requests/mine/seen", { method: "POST" });
    notifyChanged();
}

export async function createVehicleRequest(
    input: VehicleRequestInput,
): Promise<VehicleRequest> {
    const result = await apiFetch<{ request: VehicleRequest }>("/vehicle-requests", {
        method: "POST",
        body: JSON.stringify(input),
    });
    notifyChanged();
    return result.request;
}

export async function cancelVehicleRequest(id: number): Promise<VehicleRequest> {
    const result = await apiFetch<{ request: VehicleRequest }>(
        `/vehicle-requests/${id}/cancel`,
        { method: "POST" },
    );
    notifyChanged();
    return result.request;
}

/* ---------- Yönetici ---------- */

export async function fetchVehicleRequests(
    view: "pending" | "history",
): Promise<VehicleRequest[]> {
    const result = await apiFetch<{ requests: VehicleRequest[] }>(
        `/vehicle-requests?view=${view}`,
    );
    return result.requests;
}

export async function fetchPendingVehicleRequestCount(): Promise<number> {
    const result = await apiFetch<{ count: number }>("/vehicle-requests/pending-count");
    return result.count;
}

export async function rejectVehicleRequest(
    id: number,
    reason: string,
): Promise<VehicleRequest> {
    const result = await apiFetch<{ request: VehicleRequest }>(
        `/vehicle-requests/${id}/reject`,
        { method: "POST", body: JSON.stringify({ reason }) },
    );
    notifyChanged();
    return result.request;
}

/** Atama talebe bağlanınca çağrılır (atama formu kendi isteğini atar) */
export function notifyVehicleRequestsChanged() {
    notifyChanged();
}

/* ---------- Gösterim ---------- */

export const VEHICLE_REQUEST_STATUS_LABELS: Record<VehicleRequestStatus, string> = {
    PENDING: "Bekliyor",
    ASSIGNED: "Araç atandı",
    REJECTED: "Reddedildi",
    CANCELLED: "İptal edildi",
};

export const VEHICLE_REQUEST_STATUS_STYLES: Record<VehicleRequestStatus | "EXPIRED", string> = {
    PENDING: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
    ASSIGNED: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
    REJECTED: "bg-destructive/10 text-destructive",
    CANCELLED: "bg-secondary text-muted-foreground",
    EXPIRED: "bg-secondary text-muted-foreground",
};

export function vehicleRequestStatusKey(
    request: VehicleRequest,
): VehicleRequestStatus | "EXPIRED" {
    return request.isExpired ? "EXPIRED" : request.status;
}

export function vehicleRequestStatusLabel(request: VehicleRequest): string {
    return request.isExpired ? "Süresi geçti" : VEHICLE_REQUEST_STATUS_LABELS[request.status];
}

const dayFormatter = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "short",
    weekday: "short",
});

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
});

const dateKeyFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
});

/**
 * Aynı gün: "26 Kas Per · 10:00–15:00"
 * Farklı gün: "26 Kas Per 10:00 – 28 Kas Cmt 18:00"
 */
export function vehicleRequestRange(request: { startAt: string; endAt: string }): string {
    const start = new Date(request.startAt);
    const end = new Date(request.endAt);
    const sameDay = dateKeyFormatter.format(start) === dateKeyFormatter.format(end);

    if (sameDay) {
        return `${dayFormatter.format(start)} · ${timeFormatter.format(start)}–${timeFormatter.format(end)}`;
    }
    return `${dayFormatter.format(start)} ${timeFormatter.format(start)} – ${dayFormatter.format(end)} ${timeFormatter.format(end)}`;
}

export async function fetchVehicleRequest(id: number): Promise<VehicleRequest> {
    const result = await apiFetch<{ request: VehicleRequest }>(`/vehicle-requests/${id}`);
    return result.request;
}