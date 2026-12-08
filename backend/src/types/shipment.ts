import type { PersonSummary } from "./vehicle.js";

export type ShipmentDirectionValue = "INCOMING" | "OUTGOING";

export type ShipmentStatusValue =
    | "WAITING"
    | "SHIPPED"
    | "DELIVERED"
    | "FORWARDED"
    | "RETURNED"
    | "CANCELLED";

export type ShipmentItem = {
    id: number;
    direction: ShipmentDirectionValue;
    status: ShipmentStatusValue;
    carrier: { id: number; name: string } | null;
    trackingNo: string | null;
    /** Kargo firmasının takip sayfası (takip numarası ve adres varsa) */
    trackingLink: string | null;
    packageType: { id: number; name: string; isOfficial: boolean };
    pieces: number;
    location: { id: number; name: string } | null;
    /** Gelen: alıcı çalışan. Giden: kimin adına gönderildi */
    employee: (PersonSummary & { team: string | null }) | null;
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
    createdBy: PersonSummary;
    closedBy: PersonSummary | null;
    /** Gelen ve bekliyor: resepsiyonda kaç iş günüdür duruyor */
    waitingWorkDays: number | null;
    /** Gelen ve bekliyor: hatırlatma süresini aştı */
    isOverdue: boolean;
    /** Gelen ve bekliyor: alıcı henüz görmedi */
    isUnseen: boolean;
    createdAt: string;
};

/** Gelen kargo kaydı (resepsiyon) */
export type CreateIncomingInput = {
    employeeId: number;
    senderName: string;
    carrierId?: number | null;
    trackingNo?: string | null;
    packageTypeId: number;
    pieces?: number;
    locationId?: number | null;
    note?: string | null;
};

/** Giden kargo kaydı (resepsiyon): kargoya verildiği an girilir */
export type CreateOutgoingInput = {
    recipientName: string;
    recipientCompany?: string | null;
    recipientAddress?: string | null;
    recipientPhone?: string | null;
    employeeId?: number | null;
    carrierId?: number | null;
    trackingNo?: string | null;
    packageTypeId: number;
    pieces?: number;
    locationId?: number | null;
    note?: string | null;
};

export type UpdateShipmentInput = Partial<
    Omit<CreateIncomingInput, "employeeId"> &
    Omit<CreateOutgoingInput, "carrierId" | "employeeId">
> & {
    employeeId?: number | null;
    carrierId?: number | null;
};

export type DeliverShipmentInput = {
    /** Gelen: teslim alan kişi alıcıdan başkasıysa adı */
    deliveredTo?: string | null;
};

export type CloseShipmentInput = { closeNote?: string | null };

export type ShipmentOptions = {
    carriers: { id: number; name: string; hasTracking: boolean }[];
    packageTypes: { id: number; name: string; isOfficial: boolean }[];
    locations: { id: number; name: string }[];
    reminderDays: number;
};

export type ShipmentEmployee = PersonSummary & { team: string | null };

/* ---------- Ayarlar ---------- */

export type ShipmentSettingItem = {
    id: number;
    name: string;
    isActive: boolean;
    sortOrder: number;
};

export type ShipmentSettingsView = {
    carriers: (ShipmentSettingItem & { trackingUrl: string | null })[];
    packageTypes: (ShipmentSettingItem & { isOfficial: boolean })[];
    reminderDays: number;
};

export type SaveCarrierInput = {
    name: string;
    trackingUrl?: string | null;
    isActive?: boolean;
    sortOrder?: number;
};

export type SavePackageTypeInput = {
    name: string;
    isOfficial?: boolean;
    isActive?: boolean;
    sortOrder?: number;
};