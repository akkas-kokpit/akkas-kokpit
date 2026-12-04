import type { PersonSummary } from "./vehicle.js";

export type VisitStatusValue =
    | "EXPECTED"
    | "CHECKED_IN"
    | "CHECKED_OUT"
    | "CANCELLED";

export type VisitItem = {
    id: number;
    visitorName: string;
    company: string | null;
    phone: string | null;
    guestCount: number;
    companions: string[];
    status: VisitStatusValue;
    host: PersonSummary & { team: string | null };
    purpose: { id: number; name: string };
    location: { id: number; name: string };
    room: { id: number; name: string } | null;
    expectedAt: string | null;
    expectedEndAt: string | null;
    checkedInAt: string | null;
    checkedOutAt: string | null;
    /** Çıkışı sistem otomatik çıkış saatinde verdi (çıkış saati tahmini) */
    checkedOutAutomatically: boolean;
    cancelledAt: string | null;
    badgeNo: string | null;
    note: string | null;
    noticeShown: boolean;
    createdBy: PersonSummary;
    /** Bugünden önce giriş yapmış ve çıkışı işaretlenmemiş */
    isStale: boolean;
    /** Ziyaret edilen kişi gelişi henüz görmedi */
    isUnseen: boolean;
    createdAt: string;
};

/** Resepsiyon kaydı: ön kayıt (checkInNow: false) ya da doğrudan giriş */
export type CreateVisitInput = {
    visitorName: string;
    company?: string | null;
    phone?: string | null;
    companions?: string[];
    hostId: number;
    purposeId: number;
    locationId: number;
    roomId?: number | null;
    expectedAt?: string | null;
    expectedEndAt?: string | null;
    badgeNo?: string | null;
    note?: string | null;
    noticeShown?: boolean;
    checkInNow: boolean;
};

/** Çalışanın ön kaydı: ziyaret edilen kişi her zaman kendisi */
export type CreateMyVisitInput = {
    visitorName: string;
    company?: string | null;
    phone?: string | null;
    companions?: string[];
    purposeId: number;
    locationId: number;
    roomId?: number | null;
    expectedAt: string;
    expectedEndAt?: string | null;
    note?: string | null;
};

export type UpdateVisitInput = Partial<
    Omit<CreateVisitInput, "checkInNow" | "expectedAt">
> & { expectedAt?: string | null };

export type CheckInVisitInput = {
    roomId?: number | null;
    badgeNo?: string | null;
    noticeShown?: boolean;
};

export type VisitOptions = {
    locations: {
        id: number;
        name: string;
        rooms: { id: number; name: string; capacity: number | null }[];
    }[];
    purposes: { id: number; name: string }[];
};

export type VisitHost = PersonSummary & { team: string | null };


/** Toplantı yerinin bir gündeki dolu aralığı (formda dolu salonları göstermek için) */
export type RoomBooking = {
    roomId: number;
    visitId: number;
    start: string;
    end: string;
    /** Bitiş saati girilmemiş eski kayıt: varsayılan süre kullanıldı */
    assumedEnd: boolean;
    /** Resepsiyona ziyaretçi adı; çalışana boş */
    visitorName: string | null;
};

/* ---------- Ayarlar ---------- */

export type SettingsListItem = {
    id: number;
    name: string;
    isActive: boolean;
    sortOrder: number;
};

export type VisitSettings = {
    locations: (SettingsListItem & {
        /** "18:00"; null: otomatik çıkış kapalı */
        autoCheckoutTime: string | null;
        rooms: (SettingsListItem & { capacity: number | null })[];
    })[];
    purposes: SettingsListItem[];
};

export type SaveLocationInput = {
    name: string;
    isActive?: boolean;
    sortOrder?: number;
    /** "18:00"; null: otomatik çıkış kapalı */
    autoCheckoutTime?: string | null;
};
export type SaveRoomInput = {
    locationId: number;
    name: string;
    capacity?: number | null;
    isActive?: boolean;
    sortOrder?: number;
};
export type SavePurposeInput = { name: string; isActive?: boolean; sortOrder?: number };