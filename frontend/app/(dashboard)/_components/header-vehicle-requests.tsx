"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Inbox } from "lucide-react";

import { cn } from "@/lib/utils";
import { VEHICLE_REQUESTS_CHANGED_EVENT } from "@/lib/vehicle-requests";

import { loadPendingVehicleRequests, usePolledCount } from "./nav-badge";

const EVENTS = [VEHICLE_REQUESTS_CHANGED_EVENT];

/**
 * Üst çubukta gelen araç talepleri: bekleyen talep sayısıyla birlikte.
 * Tıklayınca "Gelen Araç Talepleri" sayfası açılır. Menüdeki sayıyla aynı kaynaktan gelir.
 */
export function HeaderVehicleRequests() {
    const count = usePolledCount(loadPendingVehicleRequests, EVENTS);
    const pathname = usePathname();
    const isActive = pathname === "/arac-talepleri";

    const label =
        count > 0 ? `Gelen araç talepleri: ${count} bekleyen` : "Gelen araç talepleri";

    return (
        <Link
            href="/arac-talepleri"
            aria-label={label}
            title={label}
            aria-current={isActive ? "page" : undefined}
            className={cn(
                "relative flex size-10 items-center justify-center rounded-xl border text-sidebar-foreground transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:size-[50px]",
                isActive
                    ? "border-white/30 bg-white/15"
                    : "border-white/15 bg-white/5 hover:bg-white/10",
                count > 0 && !isActive && "border-sky-400/50",
            )}
        >
            <Inbox className="size-[18px] sm:size-5" aria-hidden />
            {count > 0 && (
                <span
                    aria-hidden
                    className="absolute -top-1.5 -right-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[11px] leading-none font-semibold text-white tabular-nums ring-2 ring-sidebar"
                >
                    {count > 99 ? "99+" : count}
                </span>
            )}
        </Link>
    );
}