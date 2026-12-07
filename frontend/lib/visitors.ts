import { apiFetch } from "@/lib/api";

/** Kayıt, giriş, çıkış ya da iptal olunca yayılır (menü rozetleri yenilenir) */
export const VISITORS_CHANGED_EVENT = "visitors:changed";

export type VisitStatus = "EXPECTED" | "CHECKED_IN" | "CHECKED_OUT" | "CANCELLED";

export type Person = { id: number; firstName: string; lastName: string };

export type Visit = {
    id: number;
    visitorName: string;
    company: string | null;
    phone: string | null;
    guestCount: number;
    /** Ziyaretçiyle birlikte gelenlerin adları */
    companions: string[];
    status: VisitStatus;
    host: Person & { team: string | null };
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
    createdBy: Person;
    /** Bugünden önce giriş yapmış, çıkışı işaretlenmemiş */
    isStale: boolean;
    /** Ziyaret edilen kişi gelişi henüz görmedi */
    isUnseen: boolean;
    createdAt: string;
};

export type VisitOptions = {
    locations: {
        id: number;
        name: string;
        rooms: { id: number; name: string; capacity: number | null }[];
    }[];
    purposes: { id: number; name: string }[];
};

export type VisitHost = Person & { team: string | null };

export type OccupiedRoom = {
    roomId: number;
    visitId: number;
    visitorName: string;
    since: string | null;
};

export type VisitInput = {
    visitorName: string;
    company: string | null;
    phone: string | null;
    companions: string[];
    purposeId: number;
    locationId: number;
    roomId: number | null;
    expectedEndAt: string | null;
    note: string | null;
};

export type ReceptionVisitInput = VisitInput & {
    hostId: number;
    expectedAt: string | null;
    badgeNo: string | null;
    noticeShown: boolean;
    checkInNow: boolean;
};

/** Toplantı yerinin bir gündeki dolu aralığı */
export type RoomBooking = {
    roomId: number;
    visitId: number;
    start: string;
    end: string;
    /** Bitiş saati girilmemiş eski kayıt: varsayılan süre kullanıldı */
    assumedEnd: boolean;
    /** Yalnızca resepsiyona gelir */
    visitorName: string | null;
};

/** Seçilen günün dolu toplantı yerleri (YYYY-MM-DD). Çalışana ziyaretçi adları gelmez. */
export async function fetchRoomBookings(
    date: string,
    locationId: number | undefined,
    mode: "reception" | "employee",
): Promise<RoomBooking[]> {
    const query = new URLSearchParams({ date });
    if (locationId) query.set("locationId", String(locationId));
    const path = mode === "reception" ? "/visitors/room-bookings" : "/visitors/mine/room-bookings";
    const result = await apiFetch<{ bookings: RoomBooking[] }>(`${path}?${query}`);
    return result.bookings;
}

function notifyChanged() {
    window.dispatchEvent(new Event(VISITORS_CHANGED_EVENT));
}

/* ---------- Seçenekler ---------- */

export function fetchVisitOptions(): Promise<VisitOptions> {
    return apiFetch("/visitors/options");
}

export async function fetchVisitHosts(): Promise<VisitHost[]> {
    const result = await apiFetch<{ hosts: VisitHost[] }>("/visitors/hosts");
    return result.hosts;
}

/* ---------- Resepsiyon ---------- */

/**
 * Seçilen günün listesi (YYYY-MM-DD): o gün beklenenler, o gün çıkış yapanlar
 * ve günden bağımsız olarak şu an binada olanlar.
 */
export function fetchDayVisits(date: string, locationId?: number): Promise<{
    visits: Visit[];
    occupiedRooms: OccupiedRoom[];
}> {
    const query = new URLSearchParams({ date });
    if (locationId) query.set("locationId", String(locationId));
    return apiFetch(`/visitors/today?${query}`);
}

/** "Bugün", "Yarın", "Dün" ya da "3 Aralık Perşembe" */
export function dayLabel(date: string, today: string): string {
    const diff = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
    if (diff === 0) return "Bugün";
    if (diff === 1) return "Yarın";
    if (diff === -1) return "Dün";
    return new Intl.DateTimeFormat("tr-TR", {
        day: "numeric",
        month: "long",
        weekday: "long",
        timeZone: "UTC",
    }).format(new Date(`${date}T00:00:00Z`));
}

/** Bir zamanın İstanbul'a göre günü (YYYY-MM-DD) */
export function istanbulDate(value: string): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(value));
}

export async function fetchVisitHistory(filter: {
    from: string;
    to: string;
    q?: string;
}): Promise<Visit[]> {
    const params = new URLSearchParams({ from: filter.from, to: filter.to });
    if (filter.q?.trim()) params.set("q", filter.q.trim());
    const result = await apiFetch<{ visits: Visit[] }>(`/visitors/history?${params}`);
    return result.visits;
}

export async function fetchExpectedVisitCount(): Promise<number> {
    const result = await apiFetch<{ count: number }>("/visitors/expected-count");
    return result.count;
}

export async function createVisit(input: ReceptionVisitInput): Promise<Visit> {
    const result = await apiFetch<{ visit: Visit }>("/visitors", {
        method: "POST",
        body: JSON.stringify(input),
    });
    notifyChanged();
    return result.visit;
}

export async function updateVisit(
    id: number,
    input: Partial<ReceptionVisitInput>,
): Promise<Visit> {
    // Kayıt türü düzenlemede değişmez
    const { checkInNow: _ignored, ...body } = input;
    void _ignored;
    const result = await apiFetch<{ visit: Visit }>(`/visitors/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
    });
    notifyChanged();
    return result.visit;
}

export async function checkInVisit(
    id: number,
    input: { roomId?: number | null; badgeNo?: string | null; noticeShown?: boolean } = {},
): Promise<Visit> {
    const result = await apiFetch<{ visit: Visit }>(`/visitors/${id}/check-in`, {
        method: "POST",
        body: JSON.stringify(input),
    });
    notifyChanged();
    return result.visit;
}

export async function checkOutVisit(id: number): Promise<Visit> {
    const result = await apiFetch<{ visit: Visit }>(`/visitors/${id}/check-out`, {
        method: "POST",
    });
    notifyChanged();
    return result.visit;
}

export async function cancelVisit(id: number): Promise<Visit> {
    const result = await apiFetch<{ visit: Visit }>(`/visitors/${id}/cancel`, {
        method: "POST",
    });
    notifyChanged();
    return result.visit;
}

/* ---------- Çalışan ---------- */

export function fetchMyVisits(): Promise<{ visits: Visit[]; unseenCount: number }> {
    return apiFetch("/visitors/mine");
}

export async function fetchUnseenArrivalCount(): Promise<number> {
    const result = await apiFetch<{ count: number }>("/visitors/mine/unseen-count");
    return result.count;
}

/**
 * "Ziyaretçilerim" bu kişide görünsün mü? İzni olanlarda ve adına
 * (ziyaret edilen kişi olarak) en az bir ziyaret kaydı olanlarda true döner.
 */
export async function fetchMyVisitorsAccess(): Promise<boolean> {
    const result = await apiFetch<{ canView: boolean }>("/visitors/mine/access");
    return result.canView;
}

/** "Ziyaretçilerim" açılınca gelen ziyaretçiler görüldü sayılır */
export async function markArrivalsSeen(): Promise<void> {
    await apiFetch("/visitors/mine/seen", { method: "POST" });
    notifyChanged();
}

export async function createMyVisit(input: VisitInput & { expectedAt: string }): Promise<Visit> {
    const result = await apiFetch<{ visit: Visit }>("/visitors/mine", {
        method: "POST",
        body: JSON.stringify(input),
    });
    notifyChanged();
    return result.visit;
}

export async function cancelMyVisit(id: number): Promise<Visit> {
    const result = await apiFetch<{ visit: Visit }>(`/visitors/mine/${id}/cancel`, {
        method: "POST",
    });
    notifyChanged();
    return result.visit;
}

/* ---------- Ayarlar ---------- */

export type SettingItem = { id: number; name: string; isActive: boolean; sortOrder: number };

export type VisitSettings = {
    locations: (SettingItem & {
        /** "18:00"; null: otomatik çıkış kapalı */
        autoCheckoutTime: string | null;
        rooms: (SettingItem & { capacity: number | null })[];
    })[];
    purposes: SettingItem[];
};

export function fetchVisitSettings(): Promise<VisitSettings> {
    return apiFetch("/visitors/settings");
}

export function createLocation(name: string): Promise<unknown> {
    return apiFetch("/visitors/settings/locations", {
        method: "POST",
        body: JSON.stringify({ name }),
    });
}

export function updateLocation(
    id: number,
    input: { name?: string; isActive?: boolean; autoCheckoutTime?: string | null },
): Promise<unknown> {
    return apiFetch(`/visitors/settings/locations/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
    });
}

export function createRoom(input: {
    locationId: number;
    name: string;
    capacity: number | null;
}): Promise<unknown> {
    return apiFetch("/visitors/settings/rooms", {
        method: "POST",
        body: JSON.stringify(input),
    });
}

export function updateRoom(
    id: number,
    input: { name?: string; capacity?: number | null; isActive?: boolean },
): Promise<unknown> {
    return apiFetch(`/visitors/settings/rooms/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
    });
}

export function createPurpose(name: string): Promise<unknown> {
    return apiFetch("/visitors/settings/purposes", {
        method: "POST",
        body: JSON.stringify({ name }),
    });
}

export function updatePurpose(
    id: number,
    input: { name?: string; isActive?: boolean },
): Promise<unknown> {
    return apiFetch(`/visitors/settings/purposes/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
    });
}

/* ---------- Gösterim ---------- */

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
});

const dayFormatter = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "short",
    weekday: "short",
});

const dateKeyFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" });

export function visitTime(value: string): string {
    return timeFormatter.format(new Date(value));
}

/** Bugünse "14:00", değilse "1 Ara Sal 14:00" */
export function visitDateTime(value: string): string {
    const date = new Date(value);
    const today = dateKeyFormatter.format(new Date());
    return dateKeyFormatter.format(date) === today
        ? timeFormatter.format(date)
        : `${dayFormatter.format(date)} ${timeFormatter.format(date)}`;
}

/** "45 dk", "1 sa 10 dk", "2 gün" */
export function visitDuration(from: string, to: string | Date = new Date()): string {
    const end = typeof to === "string" ? Date.parse(to) : to.getTime();
    const minutes = Math.max(0, Math.round((end - Date.parse(from)) / 60_000));
    if (minutes < 60) return `${minutes} dk`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return minutes % 60 ? `${hours} sa ${minutes % 60} dk` : `${hours} sa`;
    return `${Math.floor(hours / 24)} gün`;
}

export const VISIT_STATUS_LABELS: Record<VisitStatus, string> = {
    EXPECTED: "Bekleniyor",
    CHECKED_IN: "Binada",
    CHECKED_OUT: "Çıkış yaptı",
    CANCELLED: "İptal edildi",
};

export const VISIT_STATUS_STYLES: Record<VisitStatus, string> = {
    EXPECTED: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
    CHECKED_IN: "bg-teal-500/15 text-teal-800 dark:text-teal-200",
    CHECKED_OUT: "bg-secondary text-muted-foreground",
    CANCELLED: "bg-secondary text-muted-foreground",
};

export function personName(person: { firstName: string; lastName: string }): string {
    return `${person.firstName} ${person.lastName}`;
}


export function formatPersonName(value: string): string {
    return value
        .trim()
        .replace(/\s+/g, " ")
        .toLocaleLowerCase("tr-TR")
        .replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toLocaleUpperCase("tr-TR"));
}