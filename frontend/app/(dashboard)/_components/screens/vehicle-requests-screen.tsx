"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
    ArrowRight,
    Ban,
    CalendarClock,
    CarFront,
    Check,
    CircleAlert,
    Clock3,
    History,
    Hourglass,
    Inbox,
    MapPin,
    MessageSquareText,
    PartyPopper,
    Phone,
    X,
} from "lucide-react";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { formatShort, fullName, splitIso } from "@/lib/assignments";
import { cn } from "@/lib/utils";
import {
    VEHICLE_REQUESTS_CHANGED_EVENT,
    VEHICLE_REQUEST_STATUS_STYLES,
    fetchVehicleRequests,
    rejectVehicleRequest,
    vehicleRequestRange,
    vehicleRequestStatusKey,
    vehicleRequestStatusLabel,
    type VehicleRequest,
} from "@/lib/vehicle-requests";
import { formatPhone } from "@/lib/phone";

type View = "pending" | "history";

/* ---------- Yardımcılar ---------- */

function initialsOf(person: { firstName: string; lastName: string }) {
    return `${person.firstName.charAt(0)}${person.lastName.charAt(0)}`.toLocaleUpperCase("tr-TR");
}

const longDayFormatter = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "long",
    weekday: "long",
});

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
});

/** "26 Kasım Perşembe, 15:00" */
function longDateTime(value: string) {
    const date = new Date(value);
    return `${longDayFormatter.format(date)}, ${timeFormatter.format(date)}`;
}

/** "3 saat", "1 gün 4 saat", "45 dk" */
function durationLabel(startAt: string, endAt: string) {
    const minutes = Math.round((Date.parse(endAt) - Date.parse(startAt)) / 60_000);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const mins = minutes % 60;
    const parts = [
        days > 0 && `${days} gün`,
        hours > 0 && `${hours} saat`,
        days === 0 && mins > 0 && `${mins} dk`,
    ].filter(Boolean);
    return parts.join(" ") || "—";
}

/** "şimdi", "12 dk önce", "3 saat önce", "2 gün önce" */
function timeAgo(value: string) {
    const minutes = Math.floor((Date.now() - Date.parse(value)) / 60_000);
    if (minutes < 1) return "şimdi";
    if (minutes < 60) return `${minutes} dk önce`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} saat önce`;
    return `${Math.floor(hours / 24)} gün önce`;
}

/** Atamalar sayfası: talebin günü (başlangıcı geçmişse bugün) ve talep numarası */
function assignHref(request: VehicleRequest) {
    const startAt = new Date(request.startAt);
    const day = splitIso(startAt.getTime() < Date.now() ? new Date() : startAt).date;
    return `/atamalar?tarih=${day}&talep=${request.id}`;
}

/* ---------- Sayfa ---------- */

/**
 * Gelen araç talepleri (araç yöneticisi ve Admin).
 * Solda talep listesi, sağda seçili talebin sabit detay paneli.
 * Atama, Atamalar sayfasında yapılır; talep buradan gerekçeyle reddedilebilir.
 */
export function VehicleRequestsScreen() {
    const [view, setView] = useState<View>("pending");
    const [pending, setPending] = useState<VehicleRequest[] | null>(null);
    const [history, setHistory] = useState<VehicleRequest[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    /** "12 dk önce" gibi yazılar için her dakika yenilenir */
    const [, setTick] = useState(0);

    const [rejectTarget, setRejectTarget] = useState<VehicleRequest | null>(null);
    const [rejectReason, setRejectReason] = useState("");
    const [rejectError, setRejectError] = useState<string | null>(null);
    const [isRejecting, setIsRejecting] = useState(false);
    const rejectLock = useRef(false);
    const detailRef = useRef<HTMLElement>(null);

    const { toasts, showToast, dismissToast } = useToasts();

    const load = useCallback(async () => {
        setIsLoading(true);
        try {
            const [pendingList, historyList] = await Promise.all([
                fetchVehicleRequests("pending"),
                fetchVehicleRequests("history"),
            ]);
            setPending(pendingList);
            setHistory(historyList);
            setError(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Talepler yüklenemedi.");
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        // Başka sekmede ya da menüden bir değişiklik olursa liste yenilenir
        const reload = () => void load();
        window.addEventListener(VEHICLE_REQUESTS_CHANGED_EVENT, reload);
        // Yeni talepler için her dakika yenile
        const timer = window.setInterval(() => {
            setTick((t) => t + 1);
            void load();
        }, 60_000);
        return () => {
            window.removeEventListener(VEHICLE_REQUESTS_CHANGED_EVENT, reload);
            window.clearInterval(timer);
        };
    }, [load]);

    /** En yeni en üstte: bekleyenlerde talep zamanı, sonuçlananlarda karar zamanı */
    const list = useMemo(() => {
        const source = view === "pending" ? pending : history;
        if (!source) return null;
        const timeOf = (r: VehicleRequest) =>
            view === "pending" ? r.createdAt : (r.decidedAt ?? r.cancelledAt ?? r.createdAt);
        return [...source].sort((a, b) => timeOf(b).localeCompare(timeOf(a)));
    }, [view, pending, history]);

    /** Seçili talep: sadece kullanıcı bir talebe bastıysa (listeden düştüyse panel kapanır) */
    const selected = useMemo(
        () => list?.find((request) => request.id === selectedId) ?? null,
        [list, selectedId],
    );

    // Esc ile detay paneli kapanır
    useEffect(() => {
        if (selectedId === null) return;
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape" && !rejectLock.current) setSelectedId(null);
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [selectedId]);

    function changeView(next: View) {
        setView(next);
        setSelectedId(null);
    }

    function select(request: VehicleRequest) {
        // Seçili talebe tekrar basınca panel kapanır
        if (selectedId === request.id) {
            setSelectedId(null);
            return;
        }
        setSelectedId(request.id);
        // Dar ekranda panel listenin altında: seçince oraya kaydır
        if (window.matchMedia("(max-width: 1023px)").matches) {
            window.setTimeout(
                () => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
                0,
            );
        }
    }

    function openReject(request: VehicleRequest) {
        setRejectReason("");
        setRejectError(null);
        setRejectTarget(request);
    }

    async function confirmReject() {
        if (!rejectTarget || rejectLock.current) return;
        if (rejectReason.trim().length < 3) {
            setRejectError("Red gerekçesini yaz. Çalışan bu metni görecek.");
            return;
        }

        rejectLock.current = true;
        setIsRejecting(true);
        setRejectError(null);
        try {
            await rejectVehicleRequest(rejectTarget.id, rejectReason.trim());
            showToast({
                kind: "success",
                title: `${fullName(rejectTarget.requester)} adına talep reddedildi.`,
            });
            setRejectTarget(null);
            await load();
        } catch (err) {
            setRejectError(err instanceof Error ? err.message : "Talep reddedilemedi.");
        } finally {
            rejectLock.current = false;
            setIsRejecting(false);
        }
    }

    const openCount = (pending ?? []).filter((request) => !request.isExpired).length;

    return (
        <div className="vehicle-compact-scale flex flex-col gap-6">
            <Toaster toasts={toasts} onDismiss={dismissToast} />

            <ConfirmDialog
                open={rejectTarget !== null}
                title={rejectTarget?.isExpired ? "Talebi kapat" : "Araç talebini reddet"}
                confirmLabel={rejectTarget?.isExpired ? "Talebi kapat" : "Talebi reddet"}
                cancelLabel="Vazgeç"
                busyLabel="Kaydediliyor…"
                isBusy={isRejecting}
                onCancel={() => {
                    if (rejectLock.current) return;
                    setRejectTarget(null);
                }}
                onConfirm={() => void confirmReject()}
            >
                {rejectTarget && (
                    <p>
                        <span className="font-medium">{fullName(rejectTarget.requester)}</span>
                        <br />
                        {vehicleRequestRange(rejectTarget)} · {rejectTarget.destination}
                    </p>
                )}
                <label htmlFor="reject-reason" className="mt-3 block text-sm font-medium">
                    Gerekçe <span className="font-normal text-muted-foreground">(çalışan görecek)</span>
                </label>
                <textarea
                    id="reject-reason"
                    rows={3}
                    maxLength={300}
                    autoFocus
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Örneğin: O saatlerde boş araç yok, ekip arkadaşınla birlikte gidebilirsin."
                    className="mt-1.5 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm placeholder:text-subtle"
                />
                {rejectError && (
                    <p role="alert" className="mt-2 text-destructive">
                        {rejectError}
                    </p>
                )}
            </ConfirmDialog>

            {/* Başlık */}
            <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
                <div className="flex flex-col gap-0.5">
                    <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
                        Gelen araç talepleri
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Talebe basınca detayı sağda açılır. Aracı Atamalar ekranında seç ya da gerekçesiyle reddet.
                    </p>
                </div>
                <div
                    role="tablist"
                    aria-label="Talepler"
                    className="flex gap-1 rounded-lg bg-secondary/60 p-1"
                >
                    {(
                        [
                            { value: "pending", label: "Bekleyenler", icon: Inbox, count: openCount },
                            { value: "history", label: "Sonuçlananlar", icon: History, count: history?.length ?? 0 },
                        ] as const
                    ).map((item) => (
                        <button
                            key={item.value}
                            type="button"
                            role="tab"
                            aria-selected={view === item.value}
                            onClick={() => changeView(item.value)}
                            className={cn(
                                "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                                view === item.value
                                    ? "bg-card text-foreground shadow-sm"
                                    : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            <item.icon className="size-3.5" aria-hidden />
                            {item.label}
                            {item.count > 0 && (
                                <span
                                    className={cn(
                                        "rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
                                        item.value === "pending"
                                            ? "bg-sky-500 text-white"
                                            : "bg-sky-500/15 text-sky-700 dark:text-sky-300",
                                    )}
                                >
                                    {item.count}
                                </span>
                            )}
                        </button>
                    ))}
                </div>
            </header>

            {error && (
                <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {error}
                </p>
            )}

            {/* Liste solda; bir talebe basınca detay sağda sabit açılır */}
            <div
                className={cn(
                    "grid items-start gap-4",
                    selected && "lg:grid-cols-[minmax(0,1fr)_320px]",
                )}
            >
                <section
                    aria-label={view === "pending" ? "Bekleyen talepler" : "Sonuçlanan talepler"}
                    aria-busy={isLoading}
                    className={cn("flex flex-col gap-2 transition-opacity", isLoading && list && "opacity-60")}
                >
                    {list === null ? (
                        <p className="rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted-foreground">
                            Yükleniyor...
                        </p>
                    ) : list.length === 0 ? (
                        view === "pending" ? (
                            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-card px-4 py-14 text-center text-sm text-muted-foreground">
                                <span className="flex size-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                                    <PartyPopper className="size-5" aria-hidden />
                                </span>
                                Bekleyen araç talebi yok.
                            </div>
                        ) : (
                            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-card px-4 py-14 text-center text-sm text-muted-foreground">
                                <Inbox className="size-7" aria-hidden />
                                Son 60 günde sonuçlanan talep yok.
                            </div>
                        )
                    ) : (
                        <ul className="flex flex-col gap-2">
                            {list.map((request) => (
                                <RequestRow
                                    key={request.id}
                                    request={request}
                                    isSelected={selected?.id === request.id}
                                    onSelect={() => select(request)}
                                />
                            ))}
                        </ul>
                    )}
                </section>

                {selected && (
                    <aside
                        ref={detailRef}
                        aria-label="Talep detayı"
                        className="scroll-mt-4 animate-in fade-in slide-in-from-right-4 lg:sticky lg:top-28"
                    >
                        <RequestDetail
                            key={selected.id}
                            request={selected}
                            onReject={() => openReject(selected)}
                            onClose={() => setSelectedId(null)}
                        />
                    </aside>
                )}
            </div>
        </div>
    );
}

/* ---------- Liste satırı ---------- */

function RequestRow({
    request,
    isSelected,
    onSelect,
}: {
    request: VehicleRequest;
    isSelected: boolean;
    onSelect: () => void;
}) {
    const statusKey = vehicleRequestStatusKey(request);
    const isOpen = request.status === "PENDING" && !request.isExpired;

    return (
        <li>
            <button
                type="button"
                onClick={onSelect}
                aria-pressed={isSelected}
                className={cn(
                    "relative flex w-full items-center gap-3 overflow-hidden rounded-xl border bg-card px-3.5 py-3 text-left transition-colors",
                    isSelected
                        ? "border-sky-500/60 bg-sky-500/[0.06] ring-1 ring-sky-500/30"
                        : "border-border hover:border-ring/60 hover:bg-secondary/30",
                    !isOpen && !isSelected && "opacity-75",
                )}
            >
                {/* Seçili satırın solunda mavi çizgi */}
                <span
                    aria-hidden
                    className={cn(
                        "absolute inset-y-0 left-0 w-1 transition-colors",
                        isSelected ? "bg-sky-500" : "bg-transparent",
                    )}
                />

                <span
                    aria-hidden
                    className="flex size-9 shrink-0 items-center justify-center rounded-full bg-teal-500/15 text-xs font-semibold text-teal-800 dark:text-teal-200"
                >
                    {initialsOf(request.requester)}
                </span>

                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-center gap-2">
                        <span className="truncate font-medium">{fullName(request.requester)}</span>
                        {isOpen && (
                            <span className="shrink-0 text-xs text-muted-foreground">
                                · {timeAgo(request.createdAt)}
                            </span>
                        )}
                    </span>
                    <span className="flex items-center gap-1.5 text-[13px] tabular-nums text-foreground/80">
                        <CalendarClock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="truncate">{vehicleRequestRange(request)}</span>
                    </span>
                    <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                        <MapPin className="size-3.5 shrink-0" aria-hidden />
                        <span className="truncate">{request.destination}</span>
                    </span>
                </span>

                <span className="flex shrink-0 flex-col items-end gap-1">
                    {isOpen ? (
                        <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                            {durationLabel(request.startAt, request.endAt)}
                        </span>
                    ) : (
                        <span
                            className={cn(
                                "rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
                                VEHICLE_REQUEST_STATUS_STYLES[statusKey],
                            )}
                        >
                            {vehicleRequestStatusLabel(request)}
                        </span>
                    )}
                    {request.status === "ASSIGNED" && request.assignment && (
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            {request.assignment.vehicle.plate}
                        </span>
                    )}
                </span>
            </button>
        </li>
    );
}

/* ---------- Detay paneli ---------- */

function RequestDetail({
    request,
    onReject,
    onClose,
}: {
    request: VehicleRequest;
    onReject: () => void;
    onClose: () => void;
}) {
    const statusKey = vehicleRequestStatusKey(request);
    const isOpen = request.status === "PENDING" && !request.isExpired;

    return (
        <article className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            {/* Kişi */}
            <header className="flex items-start gap-3 border-b border-border px-5 py-4">
                <span
                    aria-hidden
                    className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-teal-500/15 text-base font-semibold text-teal-800 dark:text-teal-200"
                >
                    {initialsOf(request.requester)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <h2 className="truncate text-base font-semibold">{fullName(request.requester)}</h2>
                    {request.requester.phone && (
                        <a
                            href={`tel:${request.requester.phone}`}
                            className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground hover:underline"
                        >
                            <Phone className="size-3.5" aria-hidden />
                            {formatPhone(request.requester.phone)}
                        </a>
                    )}
                    <span className="text-xs text-subtle">
                        Talep: {formatShort(request.createdAt)} · {timeAgo(request.createdAt)}
                    </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    <span
                        className={cn(
                            "rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
                            VEHICLE_REQUEST_STATUS_STYLES[statusKey],
                        )}
                    >
                        {vehicleRequestStatusLabel(request)}
                    </span>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Detayı kapat"
                        title="Kapat (Esc)"
                        className="-mr-2 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                        <X className="size-4" aria-hidden />
                    </button>
                </div>
            </header>

            <div className="flex flex-col gap-4 px-5 py-4">
                {/* Zaman */}
                <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                        Ne zaman
                    </h3>
                    <div className="flex flex-col gap-0 rounded-xl border border-border bg-background/60">
                        <TimeLine label="Alış" value={longDateTime(request.startAt)} />
                        <div className="mx-3 border-t border-dashed border-border" />
                        <TimeLine label="Bırakış" value={longDateTime(request.endAt)} />
                    </div>
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Clock3 className="size-3.5" aria-hidden />
                        Toplam {durationLabel(request.startAt, request.endAt)}
                    </span>
                </section>

                {/* Yer ve açıklama */}
                <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                        Nereye
                    </h3>
                    <p className="flex items-start gap-2 text-sm">
                        <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="min-w-0 break-words">{request.destination}</span>
                    </p>
                    {request.note && (
                        <p className="flex items-start gap-2 rounded-lg bg-secondary/50 px-3 py-2 text-sm text-foreground/80">
                            <MessageSquareText
                                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                                aria-hidden
                            />
                            <span className="min-w-0 break-words">“{request.note}”</span>
                        </p>
                    )}
                </section>

                {/* Sonuç */}
                {request.status === "ASSIGNED" && request.assignment && (
                    <section className="flex flex-col gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/[0.06] px-4 py-3">
                        <span className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                            <Check className="size-4" aria-hidden />
                            Araç atandı
                        </span>
                        <span className="flex items-center gap-2 text-sm">
                            <CarFront className="size-4 text-muted-foreground" aria-hidden />
                            <span className="font-semibold">{request.assignment.vehicle.plate}</span>
                            <span className="text-muted-foreground">
                                {request.assignment.vehicle.brandModel}
                            </span>
                        </span>
                        {request.decidedBy && request.decidedAt && (
                            <span className="text-xs text-muted-foreground">
                                {fullName(request.decidedBy)} · {formatShort(request.decidedAt)}
                            </span>
                        )}
                        <Link
                            href={`/atamalar?tarih=${splitIso(request.assignment.startedAt).date}`}
                            className="flex w-fit items-center gap-1 text-xs font-semibold text-emerald-800 underline-offset-2 hover:underline dark:text-emerald-200"
                        >
                            Atamalar&apos;da gör
                            <ArrowRight className="size-3.5" aria-hidden />
                        </Link>
                    </section>
                )}

                {request.status === "REJECTED" && (
                    <section className="flex flex-col gap-1.5 rounded-xl border border-destructive/30 bg-destructive/[0.05] px-4 py-3">
                        <span className="flex items-center gap-2 text-sm font-semibold text-destructive">
                            <X className="size-4" aria-hidden />
                            Reddedildi
                        </span>
                        <p className="text-sm">{request.rejectReason}</p>
                        {request.decidedBy && request.decidedAt && (
                            <span className="text-xs text-muted-foreground">
                                {fullName(request.decidedBy)} · {formatShort(request.decidedAt)}
                            </span>
                        )}
                    </section>
                )}

                {request.status === "CANCELLED" && (
                    <section className="flex items-center gap-2 rounded-xl border border-border bg-secondary/40 px-4 py-3 text-sm text-muted-foreground">
                        <Ban className="size-4" aria-hidden />
                        Çalışan talebi iptal etti
                        {request.cancelledAt && <> · {formatShort(request.cancelledAt)}</>}
                    </section>
                )}

                {request.isExpired && (
                    <section className="flex items-start gap-2 rounded-xl border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning">
                        <Hourglass className="mt-0.5 size-4 shrink-0" aria-hidden />
                        Talebin bitiş zamanı geçti, artık araç atanamaz. Gerekçe yazarak kapatabilirsin.
                    </section>
                )}
            </div>

            {/* İşlemler */}
            {request.status === "PENDING" && (
                <footer className="flex flex-col gap-2 border-t border-border bg-secondary/30 px-5 py-4">
                    {isOpen && (
                        <>
                            <Link
                                href={assignHref(request)}
                                className="group flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                                <CarFront className="size-4" aria-hidden />
                                Atama ekranında araç seç
                                <ArrowRight
                                    className="size-4 transition-transform group-hover:translate-x-0.5"
                                    aria-hidden
                                />
                            </Link>
                            <p className="text-center text-xs text-muted-foreground">
                                Atamalar bu talebin gününde açılır. Boş bir araca basman yeterli, kişi ve
                                saatler hazır gelir.
                            </p>
                        </>
                    )}
                    <Button
                        type="button"
                        variant="outline"
                        onClick={onReject}
                        className="h-10 gap-1.5 text-destructive hover:bg-destructive/5 hover:text-destructive"
                    >
                        <X className="size-4" aria-hidden />
                        {request.isExpired ? "Talebi kapat" : "Talebi reddet"}
                    </Button>
                </footer>
            )}
        </article>
    );
}

function TimeLine({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex items-center gap-3 px-3 py-2.5">
            <span className="w-14 shrink-0 text-xs font-medium text-muted-foreground">{label}</span>
            <span className="text-sm font-medium tabular-nums">{value}</span>
        </div>
    );
}