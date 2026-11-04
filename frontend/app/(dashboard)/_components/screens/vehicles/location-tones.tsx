import { cn } from "@/lib/utils";
import type { VehicleLocation } from "@/lib/vehicles";

/**
 * Araç konum (bölge) renkleri. Araçlar ve Atamalar ekranı aynı renkleri kullanır.
 * Avrupa mavi, Anadolu mor, şehir dışı turuncu.
 */
export const LOCATION_TONES: Record<
    VehicleLocation,
    {
        /** Kısa ad: "Avrupa Yakası" */
        label: string;
        /** Hücredeki konum butonu */
        trigger: string;
        /** Plaka kodu kutucuğu */
        chip: string;
        /** Seçili liste satırı / yaka butonu */
        active: string;
        /** Seçili filtre butonu (kenarlıklı) */
        selected: string;
        /** Renkli nokta */
        dot: string;
        /** Tik işareti */
        check: string;
        /** Başlık yazısı */
        text: string;
    }
> = {
    EUROPE: {
        label: "Avrupa Yakası",
        trigger: "border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100",
        chip: "border-blue-300 bg-white text-blue-700",
        active: "border-blue-500 bg-blue-50 font-medium text-blue-800",
        selected: "border-blue-400 bg-blue-50 font-medium text-blue-800",
        dot: "bg-blue-500",
        check: "text-blue-600",
        text: "text-blue-700",
    },
    ANATOLIA: {
        label: "Anadolu Yakası",
        trigger: "border-violet-300 bg-violet-50 text-violet-800 hover:bg-violet-100",
        chip: "border-violet-300 bg-white text-violet-700",
        active: "border-violet-500 bg-violet-50 font-medium text-violet-800",
        selected: "border-violet-400 bg-violet-50 font-medium text-violet-800",
        dot: "bg-violet-500",
        check: "text-violet-600",
        text: "text-violet-700",
    },
    OTHER: {
        label: "Şehir dışı",
        trigger: "border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100",
        chip: "border-orange-300 bg-white text-orange-700",
        active: "bg-orange-50 font-medium text-orange-800",
        selected: "border-orange-400 bg-orange-50 font-medium text-orange-800",
        dot: "bg-orange-500",
        check: "text-orange-600",
        text: "text-orange-700",
    },
};

/**
 * Araç kartı ve listelerde bölgeyi gösteren küçük etiket.
 * Avrupa / Anadolu, şehir dışında ilin adı; konum girilmemişse sarı "Konum yok".
 */
export function LocationTag({
    location,
    city,
    className,
}: {
    location: VehicleLocation | null;
    city?: string | null;
    className?: string;
}) {
    const tone = location ? LOCATION_TONES[location] : null;
    const label =
        location === "EUROPE"
            ? "Avrupa"
            : location === "ANATOLIA"
                ? "Anadolu"
                : location === "OTHER"
                    ? (city ?? "Şehir dışı")
                    : "Konum yok";
    const title = tone
        ? location === "OTHER"
            ? `Şehir dışı · ${city ?? "il belirtilmemiş"}`
            : `İstanbul · ${tone.label}`
        : "Konum belirtilmemiş";

    return (
        <span
            title={title}
            className={cn(
                "inline-flex max-w-[110px] shrink-0 items-center gap-1 rounded border px-1.5 text-[10px] font-medium leading-4",
                tone
                    ? tone.trigger.replace(/hover:\S+/g, "")
                    : "border-dashed border-amber-400 bg-amber-50 text-amber-800",
                className,
            )}
        >
            <span
                className={cn("size-1.5 shrink-0 rounded-full", tone ? tone.dot : "bg-amber-400")}
                aria-hidden
            />
            <span className="truncate">{label}</span>
        </span>
    );
}