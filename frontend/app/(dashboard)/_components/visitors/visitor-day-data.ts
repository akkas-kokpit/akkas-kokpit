import { fetchVisitHistory, visitTime, type Visit } from "@/lib/visitors";

// ---------------------------------------------------------------
// Günlük ziyaretçi listesinin verisi. PDF ve Excel çıktısı aynı
// listeyi kullanır: o gün giriş yapanlar (giriş saatine göre) ve
// o gün beklenip giriş yapmamış ön kayıtlar (beklenen saate göre)
// ve o gün için iptal edilen ön kayıtlar.
// ---------------------------------------------------------------

export type VisitorDayOptions = {
    day: string;
    today: string;
    locationId?: number;
    locationName?: string | null;
};

export type VisitorDayData = {
    day: string;
    isPastDay: boolean;
    locationName: string | null;
    arrived: Visit[];
    missed: Visit[];
    cancelled: Visit[];
};

export async function loadVisitorDay(options: VisitorDayOptions): Promise<VisitorDayData> {
    const all = await fetchVisitHistory({ from: options.day, to: options.day });
    const list = options.locationId ? all.filter((v) => v.location.id === options.locationId) : all;

    const arrived = list
        .filter((v) => v.checkedInAt)
        .sort((a, b) => (a.checkedInAt ?? "").localeCompare(b.checkedInAt ?? ""));
    const missed = list
        .filter((v) => !v.checkedInAt && v.status === "EXPECTED")
        .sort((a, b) => (a.expectedAt ?? "").localeCompare(b.expectedAt ?? ""));
    const cancelled = list
        .filter((v) => !v.checkedInAt && v.status === "CANCELLED")
        .sort((a, b) => (a.expectedAt ?? "").localeCompare(b.expectedAt ?? ""));

    return {
        day: options.day,
        isPastDay: options.day < options.today,
        locationName: options.locationName ?? null,
        arrived,
        missed,
        cancelled,
    };
}

export const dash = (value: string | null | undefined) => (value && value.trim() ? value : "-");

export function place(v: Visit) {
    return v.room ? v.room.name : v.location.name;
}

export function checkOutText(v: Visit) {
    if (v.checkedOutAt) return `${visitTime(v.checkedOutAt)}${v.checkedOutAutomatically ? " (oto)" : ""}`;
    return v.status === "CHECKED_IN" ? "Binada" : "-";
}

/** Ziyaretçinin yanındakiler; adları girilmemişse tek satırlık "+N kişi" */
export function companionsOf(v: Visit): string[] {
    if (v.companions.length > 0) return v.companions;
    return v.guestCount > 1 ? [`+${v.guestCount - 1} kişi (adları girilmemiş)`] : [];
}

/** Toplam kişi: ziyaretçi + yanındakiler (sayı adlardan büyükse sayı) */
export function peopleCount(arrived: Visit[]) {
    return arrived.reduce((sum, v) => sum + Math.max(v.guestCount, 1 + v.companions.length), 0);
}

/** Binada kalınan süre (dakika). Çıkış yoksa null. */
export function stayMinutes(v: Visit): number | null {
    if (!v.checkedInAt || !v.checkedOutAt) return null;
    const minutes = Math.round((Date.parse(v.checkedOutAt) - Date.parse(v.checkedInAt)) / 60_000);
    return minutes >= 0 ? minutes : null;
}

/** 135 -> "2 sa 15 dk", 40 -> "40 dk" */
export function durationText(minutes: number | null): string {
    if (minutes === null) return "-";
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return `${rest} dk`;
    return rest === 0 ? `${hours} sa` : `${hours} sa ${rest} dk`;
}

/** Ön kayıtlıysa beklenen saat ("14:00"), kapıdan geldiyse "-" */
export function expectedText(v: Visit): string {
    return v.expectedAt ? visitTime(v.expectedAt) : "-";
}

/** Özet sayılar (PDF ve Excel başlığındaki kutular) */
export function daySummary(data: VisitorDayData) {
    return {
        people: peopleCount(data.arrived),
        visits: data.arrived.length,
        inside: data.arrived.filter((v) => v.status === "CHECKED_IN").length,
        left: data.arrived.filter((v) => v.checkedOutAt).length,
        missed: data.missed.length,
        cancelled: data.cancelled.length,
    };
}

export function longDate(day: string) {
    return new Intl.DateTimeFormat("tr-TR", {
        day: "numeric",
        month: "long",
        year: "numeric",
        weekday: "long",
        timeZone: "UTC",
    }).format(new Date(`${day}T00:00:00Z`));
}

export function saveBlob(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}