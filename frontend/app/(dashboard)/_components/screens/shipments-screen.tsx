"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ArrowDownToLine,
    ArrowUpFromLine,
    CheckCheck,
    CircleAlert,
    History,
    PackageCheck,
    PackagePlus,
    Pencil,
    Search,
    Truck,
    X,
} from "lucide-react";

import {
    CloseShipmentDialog,
    type CloseAction,
} from "@/app/(dashboard)/_components/shipments/close-shipment-dialog";
import {
    ClosingInfo,
    PackageBadge,
    StatusBadge,
    TrackingInfo,
    WaitInfo,
} from "@/app/(dashboard)/_components/shipments/shipment-parts";
import { ShipmentForm } from "@/app/(dashboard)/_components/shipments/shipment-form";
import { ShipmentWeekStrip } from "@/app/(dashboard)/_components/shipments/week-strip";
import { SidePanel } from "@/components/side-panel";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { todayInIstanbul } from "@/lib/assignments";
import { addDays } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import { dayLabel, istanbulDate, visitDateTime } from "@/lib/visitors";
import {
    SHIPMENTS_CHANGED_EVENT,
    fetchOpenShipments,
    fetchShipmentEmployees,
    fetchShipmentHistory,
    fetchShipmentOptions,
    personName,
    type Shipment,
    type ShipmentDirection,
    type ShipmentEmployee,
    type ShipmentOptions,
} from "@/lib/shipments";

type Tab = "incoming" | "outgoing" | "closed" | "history";

type Panel = { mode: "create"; direction: ShipmentDirection } | { mode: "edit"; shipment: Shipment };

/**
 * Kargolar (resepsiyon). Gelen sekmesi resepsiyonda alıcısını bekleyen
 * paketler (tebligat ve uzun bekleyenler öne çıkar), Giden sekmesi kargoya
 * verilmiş ve henüz ulaşmamış gönderiler. Bugün kapananlar ve tarih aralıklı
 * geçmiş ayrı sekmelerde. Kayıt ve düzenleme sağdan açılan panelde yapılır.
 */
export function ShipmentsScreen() {
    const [tab, setTab] = useState<Tab>("incoming");
    const [options, setOptions] = useState<ShipmentOptions | null>(null);
    const [employees, setEmployees] = useState<ShipmentEmployee[]>([]);
    const [locationId, setLocationId] = useState<number | undefined>(undefined);
    const [shipments, setShipments] = useState<Shipment[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [panel, setPanel] = useState<Panel | null>(null);
    const [closeTarget, setCloseTarget] = useState<{ action: CloseAction; shipment: Shipment } | null>(null);
    // Teslim edilenler sekmesinin günü (açık kargolar günden bağımsız gelir)
    const [today, setToday] = useState(todayInIstanbul);
    const [day, setDay] = useState(today);
    // Hafta şeridi ana veriyle birlikte yenilensin diye
    const [reloadKey, setReloadKey] = useState(0);
    const todayRef = useRef(today);

    const { toasts, showToast, dismissToast } = useToasts();

    const load = useCallback(async () => {
        try {
            setShipments(await fetchOpenShipments(locationId, day));
            setError(null);
            setReloadKey((k) => k + 1);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Kargolar yüklenemedi.");
        }
    }, [locationId, day]);

    useEffect(() => {
        let cancelled = false;
        Promise.all([fetchShipmentOptions(), fetchShipmentEmployees()])
            .then(([opts, list]) => {
                if (cancelled) return;
                setOptions(opts);
                setEmployees(list);
            })
            .catch((err) => {
                if (!cancelled) setError(err instanceof Error ? err.message : "Seçenekler yüklenemedi.");
            });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        const reload = () => void load();
        window.addEventListener(SHIPMENTS_CHANGED_EVENT, reload);
        const timer = window.setInterval(() => {
            // Gece yarısı geçtiyse "bugün" ilerler; bugünü izleyen ekran da ilerler
            const now = todayInIstanbul();
            if (now !== todayRef.current) {
                const previous = todayRef.current;
                todayRef.current = now;
                setToday(now);
                setDay((current) => (current === previous ? now : current));
            }
            reload();
        }, 60_000);
        return () => {
            window.removeEventListener(SHIPMENTS_CHANGED_EVENT, reload);
            window.clearInterval(timer);
        };
    }, [load]);

    const groups = useMemo(() => {
        const list = shipments ?? [];
        return {
            // Tebligat önce, sonra en uzun bekleyen
            incoming: list
                .filter((s) => s.direction === "INCOMING" && s.status === "WAITING")
                .sort(
                    (a, b) =>
                        Number(b.packageType.isOfficial) - Number(a.packageType.isOfficial) ||
                        a.registeredAt.localeCompare(b.registeredAt),
                ),
            outgoing: list
                .filter((s) => s.direction === "OUTGOING" && s.status === "SHIPPED")
                .sort((a, b) => a.registeredAt.localeCompare(b.registeredAt)),
            closed: list
                .filter((s) => s.status !== "WAITING" && s.status !== "SHIPPED")
                .sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? "")),
        };
    }, [shipments]);


    // Sekmelerde görünen: seçilen günde kaydedilen açık kargolar ve o gün kapananlar
    const dayGroups = useMemo(() => {
        const onDay = (s: Shipment) => istanbulDate(s.registeredAt) === day;
        return {
            incoming: groups.incoming.filter(onDay),
            outgoing: groups.outgoing.filter(onDay),
            closed: groups.closed,
        };
    }, [groups, day]);

    /** Başka günlerde kaydedilmiş, hâlâ resepsiyonda bekleyen gelen kargolar */
    const waitingOtherDays = groups.incoming.length - dayGroups.incoming.length;
    /** Bekleyenlerden en eski geliş günü (uyarıdaki "o güne git" için) */
    const oldestWaitingDay = groups.incoming
        .map((s) => istanbulDate(s.registeredAt))
        .filter((date) => date !== day)
        .sort()[0];

    const overdueCount = groups.incoming.filter((s) => s.isOverdue).length;
    const officialCount = groups.incoming.filter((s) => s.packageType.isOfficial).length;
    const deliveredOnDay = groups.closed.filter((s) => s.direction === "INCOMING" && s.status === "DELIVERED").length;
    const isToday = day === today;
    const label = dayLabel(day, today);

    const shown = useMemo(() => {
        const source = tab === "history" ? [] : dayGroups[tab];
        const q = search.trim().toLocaleLowerCase("tr-TR");
        if (!q) return source;
        return source.filter((s) => searchText(s).includes(q));
    }, [tab, dayGroups, search]);

    const tabs: { value: Tab; label: string; icon: typeof Truck; count?: number }[] = [
        { value: "incoming", label: "Gelen", icon: ArrowDownToLine, count: dayGroups.incoming.length },
        { value: "outgoing", label: "Giden", icon: ArrowUpFromLine, count: dayGroups.outgoing.length },
        { value: "closed", label: "Teslim edilenler", icon: CheckCheck, count: dayGroups.closed.length },
        { value: "history", label: "Geçmiş", icon: History },
    ];

    return (
        <div className="flex flex-col gap-3">
            <Toaster toasts={toasts} onDismiss={dismissToast} />

            <CloseShipmentDialog
                target={closeTarget}
                onClose={() => setCloseTarget(null)}
                onDone={(_shipment, message) => {
                    setCloseTarget(null);
                    showToast({ kind: "success", title: message });
                    void load();
                }}
                onError={(message) => {
                    setCloseTarget(null);
                    showToast({ kind: "error", title: message });
                    void load();
                }}
            />

            <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-2.5">
                <div className="flex flex-col gap-0.5">
                    <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Kargolar</h1>
                    <p className="text-sm text-muted-foreground">
                        Gelen paketi kaydet, alıcısı alınca teslim et. Giden paketi takip numarasıyla kaydet.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {options && options.locations.length > 1 && (
                        <select
                            aria-label="Lokasyon"
                            value={locationId ?? ""}
                            onChange={(e) => setLocationId(e.target.value ? Number(e.target.value) : undefined)}
                            className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
                        >
                            <option value="">Tüm lokasyonlar</option>
                            {options.locations.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.name}
                                </option>
                            ))}
                        </select>
                    )}
                    <Button
                        variant="outline"
                        size="default"
                        onClick={() => setPanel({ mode: "create", direction: "OUTGOING" })}
                        disabled={!options}
                    >
                        <Truck aria-hidden />
                        Giden kargo
                    </Button>
                    <Button size="default" onClick={() => setPanel({ mode: "create", direction: "INCOMING" })} disabled={!options}>
                        <PackagePlus aria-hidden />
                        Gelen kargo
                    </Button>
                </div>
            </header>

            {error && (
                <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {error}
                </p>
            )}

            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <Stat
                    label="Resepsiyonda bekleyen"
                    value={groups.incoming.length}
                    note={officialCount > 0 ? `${officialCount} tebligat / resmi evrak` : "Alıcısına teslim edilmedi"}
                    highlight
                />
                <Stat
                    label="Geciken"
                    value={overdueCount}
                    note={options ? `${options.reminderDays} iş günü ve üstü` : "Uzun bekleyen"}
                    warn={overdueCount > 0}
                />
                <Stat label="Yoldaki giden" value={groups.outgoing.length} note="Kargoya verildi, ulaşmadı" />
                <Stat
                    label={isToday ? "Bugün teslim edilen" : "Teslim edilen"}
                    value={deliveredOnDay}
                    note={isToday ? "Gelen kargo" : `${label} · gelen kargo`}
                />
            </div>

            {tab !== "history" && (
                <ShipmentWeekStrip
                    day={day}
                    today={today}
                    locationId={locationId}
                    reloadKey={reloadKey}
                    onChange={setDay}
                />
            )}

            <section className="flex flex-col rounded-2xl border border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
                    <div role="tablist" aria-label="Kargolar" className="flex flex-wrap gap-1 rounded-lg bg-secondary/60 p-1">
                        {tabs.map((item) => (
                            <button
                                key={item.value}
                                type="button"
                                role="tab"
                                aria-selected={tab === item.value}
                                onClick={() => setTab(item.value)}
                                className={cn(
                                    "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                                    tab === item.value
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                <item.icon className="size-3.5" aria-hidden />
                                {item.label}
                                {item.count !== undefined && item.count > 0 && (
                                    <span className="rounded-full bg-sky-500/15 px-1.5 text-[11px] font-semibold text-sky-700 tabular-nums dark:text-sky-300">
                                        {item.count}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                    {tab !== "history" && <SearchBox value={search} onChange={setSearch} />}
                </div>

                {tab === "history" ? (
                    <HistoryView />
                ) : shipments === null ? (
                    <p className="px-4 py-6 text-sm text-muted-foreground">Yükleniyor...</p>
                ) : shown.length === 0 ? (
                    <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                        {search ? "Aramaya uyan kayıt yok." : `${label} ${EMPTY_TEXT[tab]}`}
                    </p>
                ) : tab === "incoming" ? (
                    <IncomingTable
                        shipments={shown}
                        onAction={(action, shipment) => setCloseTarget({ action, shipment })}
                        onEdit={(shipment) => setPanel({ mode: "edit", shipment })}
                    />
                ) : tab === "outgoing" ? (
                    <OutgoingTable
                        shipments={shown}
                        onAction={(action, shipment) => setCloseTarget({ action, shipment })}
                        onEdit={(shipment) => setPanel({ mode: "edit", shipment })}
                    />
                ) : (
                    <ClosedTable shipments={shown} />
                )}

                {tab === "incoming" && waitingOtherDays > 0 && oldestWaitingDay && (
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border px-3 py-2 text-xs text-muted-foreground">
                        <span>
                            Başka günlerde gelmiş, hâlâ resepsiyonda bekleyen{" "}
                            <span className="font-semibold text-foreground tabular-nums">{waitingOtherDays}</span> kargo var.
                        </span>
                        <button
                            type="button"
                            onClick={() => setDay(oldestWaitingDay)}
                            className="font-medium text-primary underline-offset-2 hover:underline"
                        >
                            En eskisine git ({dayLabel(oldestWaitingDay, today)})
                        </button>
                    </p>
                )}
                {tab === "incoming" && dayGroups.incoming.some((s) => s.isOverdue) && (
                    <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
                        Turuncu işaretli kargolar {options?.reminderDays} iş gününden uzun süredir bekliyor. Alıcıya
                        tekrar haber verin.
                    </p>
                )}
            </section>

            {panel && options && (
                <SidePanel
                    label={panel.mode === "edit" ? "Kargoyu düzenle" : "Yeni kargo"}
                    onClose={() => setPanel(null)}
                >
                    <ShipmentForm
                        key={panel.mode === "edit" ? panel.shipment.id : `create-${panel.direction}`}
                        options={options}
                        employees={employees}
                        initialDirection={panel.mode === "create" ? panel.direction : undefined}
                        editing={panel.mode === "edit" ? panel.shipment : null}
                        defaultLocationId={locationId}
                        onCancel={() => setPanel(null)}
                        onSaved={async (shipment, kind) => {
                            setPanel(null);
                            showToast({
                                kind: "success",
                                title:
                                    kind === "updated"
                                        ? "Kargo kaydı güncellendi."
                                        : shipment.direction === "INCOMING"
                                            ? `Gelen kargo kaydedildi. ${shipment.employee ? personName(shipment.employee) : "Alıcı"} menüsünden görecek.`
                                            : "Giden kargo kaydedildi.",
                            });
                            if (kind === "created") setTab(shipment.direction === "INCOMING" ? "incoming" : "outgoing");
                            await load();
                        }}
                    />
                </SidePanel>
            )}
        </div>
    );
}

/** Boş liste mesajı, günün adından sonra: "Bugün gelen ve bekleyen kargo yok." */
const EMPTY_TEXT: Record<Exclude<Tab, "history">, string> = {
    incoming: "gelen ve bekleyen kargo yok.",
    outgoing: "gönderilen ve yolda olan kargo yok.",
    closed: "kapanan kargo yok.",
};

function searchText(s: Shipment): string {
    return [
        s.senderName,
        s.recipientName,
        s.recipientCompany,
        s.trackingNo,
        s.carrier?.name,
        s.employee ? personName(s.employee) : null,
        s.deliveredTo,
    ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("tr-TR");
}

/* ---------- Parçalar ---------- */

function Stat({
    label,
    value,
    note,
    highlight = false,
    warn = false,
}: {
    label: string;
    value: string | number;
    note: string;
    highlight?: boolean;
    warn?: boolean;
}) {
    return (
        <div
            className={cn(
                "flex flex-col rounded-xl border px-3 py-2",
                highlight ? "border-transparent bg-sidebar text-sidebar-foreground" : "border-border bg-card",
            )}
        >
            <span className={cn("text-xs", highlight ? "opacity-80" : "text-muted-foreground")}>{label}</span>
            <span className={cn("text-xl font-semibold tabular-nums leading-tight", warn && "text-orange-700 dark:text-orange-300")}>
                {value}
            </span>
            <span className={cn("text-xs", highlight ? "opacity-80" : "text-muted-foreground")}>{note}</span>
        </div>
    );
}

function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    return (
        <label className="relative flex items-center">
            <span className="sr-only">Kargo ara</span>
            <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" aria-hidden />
            <input
                type="search"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder="Alıcı, gönderen veya takip no"
                className="h-8 w-64 max-w-full rounded-lg border border-input bg-background pr-8 pl-8 text-sm placeholder:text-subtle"
            />
            {value && (
                <button
                    type="button"
                    onClick={() => onChange("")}
                    aria-label="Aramayı temizle"
                    className="absolute right-1.5 rounded p-1 text-muted-foreground hover:text-foreground"
                >
                    <X className="size-3.5" aria-hidden />
                </button>
            )}
        </label>
    );
}

const th = "sticky top-0 z-10 bg-card px-3 py-2 font-medium shadow-[inset_0_-1px_0_var(--color-border)]";
const td = "px-3 py-1.5 align-middle";
const scrollBox = "max-h-[calc(100dvh-18rem)] min-h-64 overflow-auto";

function EmployeeCell({ shipment, empty = "—" }: { shipment: Shipment; empty?: string }) {
    if (!shipment.employee) return <span className="text-muted-foreground">{empty}</span>;
    return (
        <>
            {personName(shipment.employee)}
            {shipment.employee.team && (
                <span className="block text-xs text-muted-foreground">{shipment.employee.team}</span>
            )}
        </>
    );
}

function IncomingTable({
    shipments,
    onAction,
    onEdit,
}: {
    shipments: Shipment[];
    onAction: (action: CloseAction, shipment: Shipment) => void;
    onEdit: (shipment: Shipment) => void;
}) {
    return (
        <div className={scrollBox}>
            <table className="w-full min-w-[900px] border-collapse text-sm">
                <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                        <th className={th}>Geliş</th>
                        <th className={th}>Alıcı</th>
                        <th className={th}>Gönderen</th>
                        <th className={th}>Kargo / takip no</th>
                        <th className={th}>Paket</th>
                        <th className={th}>
                            <span className="sr-only">İşlemler</span>
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {shipments.map((shipment) => (
                        <tr
                            key={shipment.id}
                            className={cn(
                                "border-b border-border/60 last:border-0",
                                shipment.isOverdue && "bg-orange-500/[0.06]",
                                shipment.packageType.isOfficial && "bg-rose-500/[0.05]",
                            )}
                        >
                            <td className={cn(td, "tabular-nums")}>
                                <span className="font-medium">{visitDateTime(shipment.registeredAt)}</span>
                                <span className="block">
                                    <WaitInfo shipment={shipment} />
                                </span>
                            </td>
                            <td className={td}>
                                <span className="font-medium">
                                    <EmployeeCell shipment={shipment} />
                                </span>
                                {shipment.isUnseen && (
                                    <span className="mt-0.5 block text-[11px] text-muted-foreground">Henüz görmedi</span>
                                )}
                            </td>
                            <td className={td}>
                                {shipment.senderName}
                                {shipment.note && (
                                    <span className="block text-xs text-muted-foreground">{shipment.note}</span>
                                )}
                            </td>
                            <td className={td}>
                                <TrackingInfo shipment={shipment} />
                            </td>
                            <td className={td}>
                                <PackageBadge shipment={shipment} />
                            </td>
                            <td className={cn(td, "text-right whitespace-nowrap")}>
                                <div className="flex items-center justify-end gap-1.5">
                                    <Button size="default" onClick={() => onAction("deliver", shipment)}>
                                        <PackageCheck aria-hidden />
                                        Teslim et
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon-lg"
                                        onClick={() => onEdit(shipment)}
                                        aria-label="Kaydı düzenle"
                                    >
                                        <Pencil aria-hidden />
                                    </Button>
                                    <Button variant="ghost" size="default" onClick={() => onAction("forward", shipment)}>
                                        Yönlendir
                                    </Button>
                                    <Button variant="ghost" size="default" onClick={() => onAction("return", shipment)}>
                                        İade
                                    </Button>
                                </div>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function OutgoingTable({
    shipments,
    onAction,
    onEdit,
}: {
    shipments: Shipment[];
    onAction: (action: CloseAction, shipment: Shipment) => void;
    onEdit: (shipment: Shipment) => void;
}) {
    return (
        <div className={scrollBox}>
            <table className="w-full min-w-[900px] border-collapse text-sm">
                <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                        <th className={th}>Gönderim</th>
                        <th className={th}>Alıcı</th>
                        <th className={th}>Kimin adına</th>
                        <th className={th}>Kargo / takip no</th>
                        <th className={th}>Paket</th>
                        <th className={th}>
                            <span className="sr-only">İşlemler</span>
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {shipments.map((shipment) => (
                        <tr key={shipment.id} className="border-b border-border/60 last:border-0">
                            <td className={cn(td, "font-medium tabular-nums")}>{visitDateTime(shipment.registeredAt)}</td>
                            <td className={td}>
                                <span className="font-medium">{shipment.recipientName}</span>
                                {shipment.recipientCompany && (
                                    <span className="block text-xs text-muted-foreground">{shipment.recipientCompany}</span>
                                )}
                                {shipment.recipientAddress && (
                                    <span className="block max-w-64 truncate text-xs text-muted-foreground" title={shipment.recipientAddress}>
                                        {shipment.recipientAddress}
                                    </span>
                                )}
                            </td>
                            <td className={td}>
                                <EmployeeCell shipment={shipment} empty="Şirket" />
                            </td>
                            <td className={td}>
                                <TrackingInfo shipment={shipment} />
                            </td>
                            <td className={td}>
                                <PackageBadge shipment={shipment} />
                            </td>
                            <td className={cn(td, "text-right whitespace-nowrap")}>
                                <div className="flex items-center justify-end gap-1.5">
                                    <Button variant="outline" size="default" onClick={() => onAction("deliver", shipment)}>
                                        <CheckCheck aria-hidden />
                                        Ulaştı
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon-lg"
                                        onClick={() => onEdit(shipment)}
                                        aria-label="Kaydı düzenle"
                                    >
                                        <Pencil aria-hidden />
                                    </Button>
                                    <Button variant="ghost" size="default" onClick={() => onAction("return", shipment)}>
                                        İade döndü
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="default"
                                        className="text-destructive"
                                        onClick={() => onAction("cancel", shipment)}
                                    >
                                        İptal
                                    </Button>
                                </div>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/** Bugün kapananlar ve geçmiş: iki yön birlikte, durumla */
function ClosedTable({ shipments }: { shipments: Shipment[] }) {
    return (
        <div className={scrollBox}>
            <table className="w-full min-w-[860px] border-collapse text-sm">
                <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                        <th className={th}>Kayıt</th>
                        <th className={th}>Yön</th>
                        <th className={th}>Kimden → kime</th>
                        <th className={th}>Kargo / takip no</th>
                        <th className={th}>Paket</th>
                        <th className={th}>Durum</th>
                    </tr>
                </thead>
                <tbody>
                    {shipments.map((shipment) => {
                        const isIncoming = shipment.direction === "INCOMING";
                        return (
                            <tr key={shipment.id} className="border-b border-border/60 last:border-0">
                                <td className={cn(td, "tabular-nums")}>{visitDateTime(shipment.registeredAt)}</td>
                                <td className={td}>
                                    <span className="inline-flex items-center gap-1 text-xs font-medium">
                                        {isIncoming ? (
                                            <ArrowDownToLine className="size-3.5" aria-hidden />
                                        ) : (
                                            <ArrowUpFromLine className="size-3.5" aria-hidden />
                                        )}
                                        {isIncoming ? "Gelen" : "Giden"}
                                    </span>
                                </td>
                                <td className={td}>
                                    {isIncoming ? (
                                        <>
                                            <span className="font-medium">
                                                {shipment.employee ? personName(shipment.employee) : "—"}
                                            </span>
                                            <span className="block text-xs text-muted-foreground">{shipment.senderName}</span>
                                        </>
                                    ) : (
                                        <>
                                            <span className="font-medium">{shipment.recipientName}</span>
                                            <span className="block text-xs text-muted-foreground">
                                                {[shipment.recipientCompany, shipment.employee && `${personName(shipment.employee)} adına`]
                                                    .filter(Boolean)
                                                    .join(" · ")}
                                            </span>
                                        </>
                                    )}
                                </td>
                                <td className={td}>
                                    <TrackingInfo shipment={shipment} />
                                </td>
                                <td className={td}>
                                    <PackageBadge shipment={shipment} />
                                </td>
                                <td className={td}>
                                    <StatusBadge shipment={shipment} />
                                    {shipment.closedAt && (
                                        <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">
                                            {visitDateTime(shipment.closedAt)}
                                        </span>
                                    )}
                                    <ClosingInfo shipment={shipment} />
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

/* ---------- Geçmiş ---------- */

function HistoryView() {
    const today = todayInIstanbul();
    const [from, setFrom] = useState(addDays(today, -30));
    const [to, setTo] = useState(today);
    const [direction, setDirection] = useState<ShipmentDirection | "">("");
    const [query, setQuery] = useState("");
    const [list, setList] = useState<Shipment[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        const timer = window.setTimeout(() => {
            fetchShipmentHistory({ from, to, q: query, direction: direction || undefined })
                .then((result) => {
                    if (!cancelled) {
                        setList(result);
                        setError(null);
                    }
                })
                .catch((err) => {
                    if (!cancelled) setError(err instanceof Error ? err.message : "Geçmiş yüklenemedi.");
                });
        }, 300);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [from, to, query, direction]);

    const inputClass = "h-8 rounded-lg border border-input bg-background px-2.5 text-sm";

    return (
        <div className="flex flex-col">
            <div className="flex flex-wrap items-end gap-2 border-b border-border px-3 py-2">
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    Başlangıç
                    <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={inputClass} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    Bitiş
                    <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className={inputClass} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    Yön
                    <select
                        value={direction}
                        onChange={(e) => setDirection(e.target.value as ShipmentDirection | "")}
                        className={inputClass}
                    >
                        <option value="">Hepsi</option>
                        <option value="INCOMING">Gelen</option>
                        <option value="OUTGOING">Giden</option>
                    </select>
                </label>
                <SearchBox value={query} onChange={setQuery} />
                {list && <span className="ml-auto text-xs text-muted-foreground">{list.length} kayıt</span>}
            </div>
            {error ? (
                <p className="px-4 py-6 text-sm text-destructive">{error}</p>
            ) : list === null ? (
                <p className="px-4 py-6 text-sm text-muted-foreground">Yükleniyor...</p>
            ) : list.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-muted-foreground">Bu aralıkta kayıt yok.</p>
            ) : (
                <ClosedTable shipments={list} />
            )}
        </div>
    );
}