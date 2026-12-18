import { apiFetch } from "@/lib/api";

/** Kayıt, teslim ya da kapanış olunca yayılır (menü rozetleri yenilenir) */
export const SHIPMENTS_CHANGED_EVENT = "shipments:changed";

export type ShipmentDirection = "INCOMING" | "OUTGOING";

export type ShipmentStatus =
    | "WAITING"
    | "SHIPPED"
    | "DELIVERED"
    | "FORWARDED"
    | "RETURNED"
    | "CANCELLED";

export type Person = { id: number; firstName: string; lastName: string };

export type Shipment = {
    id: number;
    direction: ShipmentDirection;
    status: ShipmentStatus;
    carrier: { id: number; name: string } | null;
    trackingNo: string | null;
    /** Kargo firmasının takip sayfası (takip numarası ve adres varsa) */
    trackingLink: string | null;
    packageType: { id: number; name: string; isOfficial: boolean };
    pieces: number;
    location: { id: number; name: string } | null;
    /** Gelen: alıcı çalışan. Giden: kimin adına gönderildi */
    employee: (Person & { team: string | null }) | null;
    senderName: string | null;
    recipientName: string | null;
    recipientCompany: string | null;
    recipientAddress: string | null;
    recipientPhone: string | null;
    note: string | null;
    registeredAt: string;
    closedAt: string | null;
    deliveredTo: string | null;
    closeNote: string | null;
    createdBy: Person;
    closedBy: Person | null;
    /** Gelen ve bekliyor: resepsiyonda kaç iş günüdür duruyor */
    waitingWorkDays: number | null;
    /** Gelen ve bekliyor: hatırlatma süresini aştı */
    isOverdue: boolean;
    /** Gelen ve bekliyor: alıcı henüz görmedi */
    isUnseen: boolean;
    createdAt: string;
};

export type ShipmentOptions = {
    carriers: { id: number; name: string; hasTracking: boolean }[];
    packageTypes: { id: number; name: string; isOfficial: boolean }[];
    locations: { id: number; name: string }[];
    reminderDays: number;
};

export type ShipmentEmployee = Person & { team: string | null };

export type IncomingInput = {
    employeeId: number;
    senderName: string;
    carrierId: number | null;
    trackingNo: string | null;
    packageTypeId: number;
    pieces: number;
    locationId: number | null;
    note: string | null;
};

export type OutgoingInput = {
    recipientName: string;
    recipientCompany: string | null;
    recipientAddress: string | null;
    recipientPhone: string | null;
    employeeId: number | null;
    carrierId: number | null;
    trackingNo: string | null;
    packageTypeId: number;
    pieces: number;
    locationId: number | null;
    note: string | null;
};

function notifyChanged() {
    window.dispatchEvent(new Event(SHIPMENTS_CHANGED_EVENT));
}

async function post(path: string, body?: unknown): Promise<Shipment> {
    const result = await apiFetch<{ shipment: Shipment }>(path, {
        method: "POST",
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    notifyChanged();
    return result.shipment;
}

/* ---------- Seçenekler ---------- */

export function fetchShipmentOptions(): Promise<ShipmentOptions> {
    return apiFetch("/shipments/options");
}

export async function fetchShipmentEmployees(): Promise<ShipmentEmployee[]> {
    const result = await apiFetch<{ employees: ShipmentEmployee[] }>("/shipments/employees");
    return result.employees;
}

/* ---------- Resepsiyon ---------- */

/**
 * Açık kargolar (resepsiyonda bekleyen gelenler, yoldaki gidenler; tarihten
 * bağımsız) ve seçilen günde kapananlar. Gün verilmezse bugün.
 */
export async function fetchOpenShipments(locationId?: number, date?: string): Promise<Shipment[]> {
    const params = new URLSearchParams();
    if (locationId) params.set("locationId", String(locationId));
    if (date) params.set("date", date);
    const query = params.toString() ? `?${params}` : "";
    const result = await apiFetch<{ shipments: Shipment[] }>(`/shipments/open${query}`);
    return result.shipments;
}

/** Hafta şeridi: aralıktaki her günde kaydedilen (gelen ve giden) kargo sayısı ("2026-12-07" → 3) */
export async function fetchShipmentDayCounts(filter: {
    from: string;
    to: string;
    locationId?: number;
}): Promise<Record<string, number>> {
    const params = new URLSearchParams({ from: filter.from, to: filter.to });
    if (filter.locationId) params.set("locationId", String(filter.locationId));
    const result = await apiFetch<{ counts: Record<string, number> }>(`/shipments/day-counts?${params}`);
    return result.counts;
}

export async function fetchShipmentHistory(filter: {
    from: string;
    to: string;
    q?: string;
    direction?: ShipmentDirection;
}): Promise<Shipment[]> {
    const params = new URLSearchParams({ from: filter.from, to: filter.to });
    if (filter.q?.trim()) params.set("q", filter.q.trim());
    if (filter.direction) params.set("direction", filter.direction);
    const result = await apiFetch<{ shipments: Shipment[] }>(`/shipments/history?${params}`);
    return result.shipments;
}

export async function fetchWaitingShipmentCount(): Promise<number> {
    const result = await apiFetch<{ count: number }>("/shipments/waiting-count");
    return result.count;
}

export function createIncoming(input: IncomingInput): Promise<Shipment> {
    return post("/shipments/incoming", input);
}

export function createOutgoing(input: OutgoingInput): Promise<Shipment> {
    return post("/shipments/outgoing", input);
}

export async function updateShipment(
    id: number,
    input: Partial<IncomingInput> | Partial<OutgoingInput>,
): Promise<Shipment> {
    const result = await apiFetch<{ shipment: Shipment }>(`/shipments/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
    });
    notifyChanged();
    return result.shipment;
}

/** Yanlış girilen kaydı siler; yalnızca açık kayıt (bekleyen gelen, yoldaki giden) silinebilir */
export async function deleteShipment(id: number): Promise<void> {
    await apiFetch(`/shipments/${id}`, { method: "DELETE" });
    notifyChanged();
}

/** Gelen: alıcı (ya da onun yerine biri) teslim aldı. Giden: alıcısına ulaştı */
export function deliverShipment(id: number, deliveredTo?: string | null): Promise<Shipment> {
    return post(`/shipments/${id}/deliver`, deliveredTo ? { deliveredTo } : {});
}

export function forwardShipment(id: number, closeNote: string): Promise<Shipment> {
    return post(`/shipments/${id}/forward`, { closeNote });
}

export function returnShipment(id: number, closeNote?: string | null): Promise<Shipment> {
    return post(`/shipments/${id}/return`, closeNote ? { closeNote } : {});
}

export function cancelShipment(id: number, closeNote?: string | null): Promise<Shipment> {
    return post(`/shipments/${id}/cancel`, closeNote ? { closeNote } : {});
}

/* ---------- Çalışan ---------- */

export function fetchMyShipments(): Promise<{ shipments: Shipment[]; unseenCount: number }> {
    return apiFetch("/shipments/mine");
}

export async function fetchUnseenShipmentCount(): Promise<number> {
    const result = await apiFetch<{ count: number }>("/shipments/mine/unseen-count");
    return result.count;
}

/**
 * "Kargolarım" bu kişide görünsün mü? İzni olanlarda ve adına en az bir
 * kargo kaydı olanlarda (gelen kargonun alıcısı ya da giden kargonun sahibi) true döner.
 */
export async function fetchMyShipmentsAccess(): Promise<boolean> {
    const result = await apiFetch<{ canView: boolean }>("/shipments/mine/access");
    return result.canView;
}

/** Çalışan kendi adına giden kargo girer; resepsiyonun Giden listesine düşer */
export function createMyOutgoing(input: Omit<OutgoingInput, "employeeId">): Promise<Shipment> {
    return post("/shipments/mine/outgoing", input);
}

/** "Kargolarım" açılınca gelen kargolar görüldü sayılır */
export async function markShipmentsSeen(): Promise<void> {
    await apiFetch("/shipments/mine/seen", { method: "POST" });
    notifyChanged();
}

/* ---------- Ayarlar ---------- */

export type ShipmentSettingItem = { id: number; name: string; isActive: boolean; sortOrder: number };

export type ShipmentSettings = {
    carriers: (ShipmentSettingItem & { trackingUrl: string | null })[];
    packageTypes: (ShipmentSettingItem & { isOfficial: boolean })[];
    reminderDays: number;
};

export function fetchShipmentSettings(): Promise<ShipmentSettings> {
    return apiFetch("/shipments/settings");
}

export function updateReminderDays(reminderDays: number): Promise<unknown> {
    return apiFetch("/shipments/settings/general", {
        method: "PATCH",
        body: JSON.stringify({ reminderDays }),
    });
}

export function createCarrier(input: { name: string; trackingUrl: string | null }): Promise<unknown> {
    return apiFetch("/shipments/settings/carriers", {
        method: "POST",
        body: JSON.stringify(input),
    });
}

export function updateCarrier(
    id: number,
    input: { name?: string; trackingUrl?: string | null; isActive?: boolean },
): Promise<unknown> {
    return apiFetch(`/shipments/settings/carriers/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
    });
}

export function createPackageType(input: { name: string; isOfficial: boolean }): Promise<unknown> {
    return apiFetch("/shipments/settings/package-types", {
        method: "POST",
        body: JSON.stringify(input),
    });
}

export function updatePackageType(
    id: number,
    input: { name?: string; isOfficial?: boolean; isActive?: boolean },
): Promise<unknown> {
    return apiFetch(`/shipments/settings/package-types/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
    });
}

/* ---------- Gösterim ---------- */

export const SHIPMENT_STATUS_LABELS: Record<ShipmentStatus, string> = {
    WAITING: "Resepsiyonda",
    SHIPPED: "Yolda",
    DELIVERED: "Teslim edildi",
    FORWARDED: "Yönlendirildi",
    RETURNED: "İade",
    CANCELLED: "İptal",
};

/** Giden kargoda "Teslim edildi" yerine "Ulaştı" daha açık */
export function shipmentStatusLabel(shipment: Pick<Shipment, "direction" | "status">): string {
    if (shipment.direction === "OUTGOING" && shipment.status === "DELIVERED") return "Ulaştı";
    return SHIPMENT_STATUS_LABELS[shipment.status];
}

export const SHIPMENT_STATUS_STYLES: Record<ShipmentStatus, string> = {
    WAITING: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
    SHIPPED: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
    DELIVERED: "bg-teal-500/15 text-teal-800 dark:text-teal-200",
    FORWARDED: "bg-secondary text-muted-foreground",
    RETURNED: "bg-secondary text-muted-foreground",
    CANCELLED: "bg-secondary text-muted-foreground",
};

export function personName(person: { firstName: string; lastName: string }): string {
    return `${person.firstName} ${person.lastName}`;
}

/** Giden kargonun alıcısı: "Ali Veli · ABC A.Ş." */
export function recipientLabel(shipment: Shipment): string {
    return [shipment.recipientName, shipment.recipientCompany].filter(Boolean).join(" · ");
}

/** "Bugün geldi", "4 iş günüdür bekliyor" */
export function waitingLabel(days: number | null): string {
    if (days === null) return "";
    return days === 0 ? "Bugün geldi" : `${days} iş günüdür bekliyor`;
}