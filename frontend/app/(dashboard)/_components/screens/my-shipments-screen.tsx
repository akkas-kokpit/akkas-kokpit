"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, CircleAlert, History, Landmark, PackageOpen, Truck } from "lucide-react";

import { ShipmentForm } from "@/app/(dashboard)/_components/shipments/shipment-form";
import { SidePanel } from "@/components/side-panel";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";

import {
    ClosingInfo,
    PackageBadge,
    StatusBadge,
    TrackingInfo,
} from "@/app/(dashboard)/_components/shipments/shipment-parts";
import { cn } from "@/lib/utils";
import { visitTime } from "@/lib/visitors";
import {
    SHIPMENTS_CHANGED_EVENT,
    fetchMyShipments,
    fetchShipmentOptions,
    markShipmentsSeen,
    waitingLabel,
    type Shipment,
    type ShipmentOptions,
} from "@/lib/shipments";

const dayFormatter = new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    weekday: "short",
    timeZone: "Europe/Istanbul",
});

/** "02.12.2026 Çar" */
function dayOf(value: string): string {
    return dayFormatter.format(new Date(value));
}

/**
 * Kargolarım (çalışan). Resepsiyonda kendisini bekleyen paketler en üstte;
 * altında adına gönderilen ve henüz ulaşmamış kargolar (takip bağlantısıyla)
 * ve son 90 günün geçmişi. Sayfa açılınca "kargon geldi" rozeti söner.
 */
export function MyShipmentsScreen() {
    const [shipments, setShipments] = useState<Shipment[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    const [options, setOptions] = useState<ShipmentOptions | null>(null);
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [optionsError, setOptionsError] = useState<string | null>(null);
    const { toasts, showToast, dismissToast } = useToasts();

    async function openForm() {
        setOptionsError(null);
        if (!options) {
            try {
                setOptions(await fetchShipmentOptions());
            } catch (err) {
                setOptionsError(err instanceof Error ? err.message : "Form açılamadı.");
                return;
            }
        }
        setIsFormOpen(true);
    }

    const load = useCallback(async () => {
        try {
            const result = await fetchMyShipments();
            setShipments(result.shipments);
            setError(null);
            if (result.unseenCount > 0) await markShipmentsSeen();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Kargolar yüklenemedi.");
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        const timer = window.setInterval(() => void load(), 60_000);
        return () => window.clearInterval(timer);
    }, [load]);

    // Başka bir sekmede yapılan değişiklikte yenile (kendi "görüldü" olayımız da tetikler, zararsız)
    useEffect(() => {
        const reload = () =>
            void fetchMyShipments()
                .then((r) => setShipments(r.shipments))
                .catch(() => undefined);
        window.addEventListener(SHIPMENTS_CHANGED_EVENT, reload);
        return () => window.removeEventListener(SHIPMENTS_CHANGED_EVENT, reload);
    }, []);

    const groups = useMemo(() => {
        const list = shipments ?? [];
        return {
            waiting: list
                .filter((s) => s.direction === "INCOMING" && s.status === "WAITING")
                .sort(
                    (a, b) =>
                        Number(b.packageType.isOfficial) - Number(a.packageType.isOfficial) ||
                        a.registeredAt.localeCompare(b.registeredAt),
                ),
            onTheWay: list.filter((s) => s.direction === "OUTGOING" && s.status === "SHIPPED"),
            past: list.filter((s) => s.status !== "WAITING" && s.status !== "SHIPPED"),
        };
    }, [shipments]);

    return (
        <div className="compact-scale flex flex-col gap-3">
            <Toaster toasts={toasts} onDismiss={dismissToast} />

            <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-2.5">
                <div className="flex flex-col gap-0.5">
                    <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Kargolarım</h1>
                    <p className="text-sm text-muted-foreground">
                        Sana gelen ve senin adına gönderilen kargolar. Kargon gelince menüde bildirim yanar; resepsiyondan
                        teslim alabilirsin. Kendi gönderdiğin kargoyu da buradan girebilirsin.
                    </p>
                </div>
                <Button size="default" onClick={() => void openForm()}>
                    <Truck aria-hidden />
                    Gönderi ekle
                </Button>
            </header>

            {optionsError && (
                <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {optionsError}
                </p>
            )}

            {isFormOpen && options && (
                <SidePanel compact label="Gönderi ekle" onClose={() => setIsFormOpen(false)}>
                    <ShipmentForm
                        self
                        options={options}
                        employees={[]}
                        onCancel={() => setIsFormOpen(false)}
                        onSaved={async () => {
                            setIsFormOpen(false);
                            showToast({
                                kind: "success",
                                title: "Giden kargo kaydedildi. Resepsiyonun Giden listesine düştü.",
                            });
                            await load();
                        }}
                    />
                </SidePanel>
            )}

            {error && (
                <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {error}
                </p>
            )}

            {groups.waiting.length > 0 && (
                <section aria-label="Resepsiyonda seni bekliyor" className="flex flex-col gap-2">
                    {groups.waiting.map((shipment) => (
                        <div
                            key={shipment.id}
                            className="flex flex-wrap items-center gap-3 rounded-xl bg-sidebar px-4 py-2.5 text-sidebar-foreground"
                        >
                            {shipment.packageType.isOfficial ? (
                                <Landmark className="size-5 shrink-0 opacity-80" aria-hidden />
                            ) : (
                                <PackageOpen className="size-5 shrink-0 opacity-80" aria-hidden />
                            )}
                            <div className="flex min-w-[200px] flex-1 flex-col">
                                <span className="text-xs font-semibold tracking-wide uppercase opacity-80">
                                    {shipment.packageType.isOfficial
                                        ? "Resmi evrak resepsiyonda seni bekliyor"
                                        : "Resepsiyonda seni bekliyor"}
                                </span>
                                <span className="text-sm font-semibold">
                                    {shipment.senderName}
                                    <span className="font-normal opacity-80">
                                        {" "}
                                        · {shipment.packageType.name}
                                        {shipment.pieces > 1 && `, ${shipment.pieces} adet`}
                                    </span>
                                </span>
                                <span className="text-xs opacity-80">
                                    {dayOf(shipment.registeredAt)} {visitTime(shipment.registeredAt)}&apos;de geldi
                                    {shipment.carrier && <> · {shipment.carrier.name}</>}
                                    {shipment.location && <> · {shipment.location.name}</>}
                                    {shipment.note && <> · {shipment.note}</>}
                                </span>
                            </div>
                            <span
                                className={cn(
                                    "rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums",
                                    shipment.isOverdue ? "bg-orange-400/90 text-white" : "bg-white/15",
                                )}
                            >
                                {waitingLabel(shipment.waitingWorkDays)}
                            </span>
                        </div>
                    ))}
                </section>
            )}

            <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 sm:p-4">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <Truck className="size-4 text-muted-foreground" aria-hidden />
                    Gönderilen Kargolarım
                </h2>
                {shipments === null ? (
                    <p className="text-sm text-muted-foreground">Yükleniyor...</p>
                ) : groups.onTheWay.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-4 text-center">
                        <Truck className="size-5 text-muted-foreground" aria-hidden />
                        <p className="text-sm text-muted-foreground">
                            Senin adına yolda olan gönderi yok.
                            {groups.waiting.length === 0 && " Resepsiyonda bekleyen kargon da yok."}
                        </p>
                    </div>
                ) : (
                    <ul className="flex flex-col gap-1">
                        {groups.onTheWay.map((shipment) => (
                            <li
                                key={shipment.id}
                                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border px-2.5 py-1.5 text-sm"
                            >
                                <span className="flex w-24 shrink-0 flex-col leading-tight">
                                    <span className="text-[11px] text-muted-foreground">{dayOf(shipment.registeredAt)}</span>
                                    <span className="font-semibold tabular-nums">{visitTime(shipment.registeredAt)}</span>
                                </span>
                                <div className="flex min-w-[180px] flex-1 flex-col">
                                    <span className="font-medium">{shipment.recipientName}</span>
                                    <span className="text-[11px] text-muted-foreground">
                                        {[shipment.recipientCompany, shipment.packageType.name].filter(Boolean).join(" · ")}
                                    </span>
                                </div>
                                <div className="text-sm">
                                    <TrackingInfo shipment={shipment} />
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 sm:p-4">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <History className="size-4 text-muted-foreground" aria-hidden />
                    Geçmiş
                    <span className="text-xs font-normal text-muted-foreground">son 90 gün</span>
                </h2>
                {shipments !== null && groups.past.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Henüz kayıt yok.</p>
                ) : (
                    <div className="relative max-h-[60vh] overflow-auto">
                        <table className="w-full min-w-[680px] border-collapse text-xs">
                            <thead>
                                <tr className="text-left text-[11px] text-muted-foreground">
                                    <th className="sticky top-0 z-10 bg-card py-1 pr-3 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Tarih</th>
                                    <th className="sticky top-0 z-10 bg-card py-1 pr-3 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Yön</th>
                                    <th className="sticky top-0 z-10 bg-card py-1 pr-3 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Gönderen / alıcı</th>
                                    <th className="sticky top-0 z-10 bg-card py-1 pr-3 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Kargo / takip no</th>
                                    <th className="sticky top-0 z-10 bg-card py-1 pr-3 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Paket</th>
                                    <th className="sticky top-0 z-10 bg-card py-1 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Durum</th>
                                </tr>
                            </thead>
                            <tbody>
                                {groups.past.map((shipment) => {
                                    const isIncoming = shipment.direction === "INCOMING";
                                    return (
                                        <tr key={shipment.id} className="border-b border-border/60 last:border-0">
                                            <td className="py-1 pr-3 tabular-nums">
                                                <span className="block text-[11px] text-muted-foreground">
                                                    {dayOf(shipment.registeredAt)}
                                                </span>
                                                {visitTime(shipment.registeredAt)}
                                            </td>
                                            <td className="py-1 pr-3">
                                                <span className="inline-flex items-center gap-1 text-xs font-medium">
                                                    {isIncoming ? (
                                                        <ArrowDownToLine className="size-3.5" aria-hidden />
                                                    ) : (
                                                        <ArrowUpFromLine className="size-3.5" aria-hidden />
                                                    )}
                                                    {isIncoming ? "Gelen" : "Giden"}
                                                </span>
                                            </td>
                                            <td className="py-1 pr-3">
                                                {isIncoming ? shipment.senderName : shipment.recipientName}
                                                {!isIncoming && shipment.recipientCompany && (
                                                    <span className="block text-[11px] text-muted-foreground">
                                                        {shipment.recipientCompany}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="py-1 pr-3">
                                                <TrackingInfo shipment={shipment} />
                                            </td>
                                            <td className="py-1 pr-3">
                                                <PackageBadge shipment={shipment} />
                                            </td>
                                            <td className="py-1">
                                                <StatusBadge shipment={shipment} />
                                                <ClosingInfo shipment={shipment} />
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </div>
    );
}