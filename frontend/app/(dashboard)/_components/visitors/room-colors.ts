import { useMemo } from "react";

import type { VisitOptions } from "@/lib/visitors";

/** Toplantı yeri renkleri: nokta ve etiket. Takvim, hafta şeridi ve tablolarda ortak. */
export const ROOM_COLORS = [
    { dot: "bg-sky-500", chip: "bg-sky-500/12 text-sky-900 dark:text-sky-100 border-sky-500/30" },
    { dot: "bg-violet-500", chip: "bg-violet-500/12 text-violet-900 dark:text-violet-100 border-violet-500/30" },
    { dot: "bg-emerald-500", chip: "bg-emerald-500/12 text-emerald-900 dark:text-emerald-100 border-emerald-500/30" },
    { dot: "bg-amber-500", chip: "bg-amber-500/15 text-amber-900 dark:text-amber-100 border-amber-500/30" },
    { dot: "bg-rose-500", chip: "bg-rose-500/12 text-rose-900 dark:text-rose-100 border-rose-500/30" },
    { dot: "bg-indigo-500", chip: "bg-indigo-500/12 text-indigo-900 dark:text-indigo-100 border-indigo-500/30" },
    { dot: "bg-teal-500", chip: "bg-teal-500/12 text-teal-900 dark:text-teal-100 border-teal-500/30" },
    { dot: "bg-fuchsia-500", chip: "bg-fuchsia-500/12 text-fuchsia-900 dark:text-fuchsia-100 border-fuchsia-500/30" },
] as const;

export const NO_ROOM_COLOR = {
    dot: "bg-slate-400",
    chip: "bg-secondary text-foreground border-border",
} as const;

export type RoomColor = (typeof ROOM_COLORS)[number] | typeof NO_ROOM_COLOR;

export type ColorOf = (roomId: number | null | undefined) => RoomColor;

/** Odanın rengi, tüm lokasyonlardaki oda sırasına göre sabittir */
export function useRoomColors(options: VisitOptions | null): ColorOf {
    return useMemo(() => {
        const allRoomIds = (options?.locations ?? []).flatMap((l) => l.rooms.map((r) => r.id));
        return (roomId) => {
            if (roomId == null) return NO_ROOM_COLOR;
            const index = allRoomIds.indexOf(roomId);
            // Pasife alınmış eski odalar listede yok: id'den renk
            return ROOM_COLORS[(index >= 0 ? index : roomId) % ROOM_COLORS.length];
        };
    }, [options]);
}