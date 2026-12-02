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
        trigger: "border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40",
        chip: "border-blue-300 dark:border-blue-700 bg-white dark:bg-card text-blue-700 dark:text-blue-300",
        active: "border-blue-500 bg-blue-50 dark:bg-blue-950/40 font-medium text-blue-800 dark:text-blue-300",
        selected: "border-blue-400 bg-blue-50 dark:bg-blue-950/40 font-medium text-blue-800 dark:text-blue-300",
        dot: "bg-blue-500",
        check: "text-blue-600 dark:text-blue-400",
        text: "text-blue-700 dark:text-blue-300",
    },
    ANATOLIA: {
        label: "Anadolu Yakası",
        trigger: "border-violet-300 dark:border-violet-700 bg-violet-50 dark:bg-violet-950/40 text-violet-800 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/40",
        chip: "border-violet-300 dark:border-violet-700 bg-white dark:bg-card text-violet-700 dark:text-violet-300",
        active: "border-violet-500 bg-violet-50 dark:bg-violet-950/40 font-medium text-violet-800 dark:text-violet-300",
        selected: "border-violet-400 bg-violet-50 dark:bg-violet-950/40 font-medium text-violet-800 dark:text-violet-300",
        dot: "bg-violet-500",
        check: "text-violet-600 dark:text-violet-400",
        text: "text-violet-700 dark:text-violet-300",
    },
    OTHER: {
        label: "Şehir dışı",
        trigger: "border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-900/40",
        chip: "border-orange-300 dark:border-orange-700 bg-white dark:bg-card text-orange-700 dark:text-orange-300",
        active: "bg-orange-50 dark:bg-orange-950/40 font-medium text-orange-800 dark:text-orange-300",
        selected: "border-orange-400 bg-orange-50 dark:bg-orange-950/40 font-medium text-orange-800 dark:text-orange-300",
        dot: "bg-orange-500",
        check: "text-orange-600 dark:text-orange-400",
        text: "text-orange-700 dark:text-orange-300",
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
                    : "border-dashed border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300",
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