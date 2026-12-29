"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { BellRing, Car, CarFront, Check, CircleAlert, MapPin, Plus, X } from "lucide-react";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { splitIso, toIso, todayInIstanbul } from "@/lib/assignments";
import { addDays } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import {
    VEHICLE_REQUEST_STATUS_STYLES,
    cancelVehicleRequest,
    createVehicleRequest,
    fetchMyVehicleRequests,
    markVehicleRequestsSeen,
    vehicleRequestRange,
    vehicleRequestStatusKey,
    vehicleRequestStatusLabel,
    type VehicleRequest,
} from "@/lib/vehicle-requests";

type ListFilter = "all" | "waiting" | "assigned" | "closed";

const LIST_FILTERS: { value: ListFilter; label: string }[] = [
    { value: "all", label: "Tümü" },
    { value: "waiting", label: "Bekleyen" },
    { value: "assigned", label: "Atanan" },
    { value: "closed", label: "Reddedilen / iptal" },
];

function matchesFilter(request: VehicleRequest, filter: ListFilter) {
    if (filter === "waiting") return request.status === "PENDING" && !request.isExpired;
    if (filter === "assigned") return request.status === "ASSIGNED";
    if (filter === "closed")
        return request.status === "REJECTED" || request.status === "CANCELLED" || request.isExpired;
    return true;
}

/**
 * Araç taleplerim: çalışan tarih-saat aralığı ve gideceği yeri girerek araç ister,
 * sonucu (atanan araç ya da red nedeni) buradan takip eder.
 */
export function MyVehicleRequestsScreen() {
    const [requests, setRequests] = useState<VehicleRequest[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [filter, setFilter] = useState<ListFilter>("all");
    const [isFormOpen, setIsFormOpen] = useState(false);

    const [cancelTarget, setCancelTarget] = useState<VehicleRequest | null>(null);
    const [isCancelling, setIsCancelling] = useState(false);
    const [cancelError, setCancelError] = useState<string | null>(null);
    const cancelLock = useRef(false);

    const load = useCallback(async () => {
        try {
            const result = await fetchMyVehicleRequests();
            setRequests(result.requests);
            setError(null);
            // Sayfa açılınca sonuçlar görüldü sayılır: menüdeki rozet söner.
            // "Yeni" etiketi bu açılışta görünmeye devam eder.
            if (result.unseenCount > 0) void markVehicleRequestsSeen().catch(() => { });
        } catch (err) {
            setError(err instanceof Error ? err.message : "Talepler yüklenemedi.");
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);

    async function confirmCancel() {
        if (!cancelTarget || cancelLock.current) return;
        cancelLock.current = true;
        setIsCancelling(true);
        setCancelError(null);

        try {
            await cancelVehicleRequest(cancelTarget.id);
            setCancelTarget(null);
            await load();
        } catch (err) {
            setCancelError(err instanceof Error ? err.message : "Talep iptal edilemedi.");
        } finally {
            cancelLock.current = false;
            setIsCancelling(false);
        }
    }

    const list = requests ?? [];
    const fresh = list.filter((request) => request.isUnseen);
    const visible = list.filter((request) => matchesFilter(request, filter));

    return (
        <div className="vehicle-compact-scale flex flex-col gap-6">
            <ConfirmDialog
                open={cancelTarget !== null}
                title="Araç talebini iptal et"
                confirmLabel="Talebi iptal et"
                cancelLabel="Vazgeç"
                busyLabel="İptal ediliyor…"
                isBusy={isCancelling}
                onCancel={() => {
                    if (cancelLock.current) return;
                    setCancelTarget(null);
                    setCancelError(null);
                }}
                onConfirm={() => void confirmCancel()}
            >
                <p>
                    {cancelTarget && vehicleRequestRange(cancelTarget)} tarihli araç talebini iptal
                    etmek istiyor musun?
                </p>
                <p className="mt-2">Kayıt silinmez, “İptal edildi” olarak saklanır.</p>
                {cancelError && (
                    <p role="alert" className="mt-3 text-destructive">
                        {cancelError}
                    </p>
                )}
            </ConfirmDialog>

            {/* Başlık */}
            <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
                <div className="flex flex-col gap-0.5">
                    <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Araç taleplerim</h1>
                    <p className="text-sm text-muted-foreground">
                        Ne zaman ve nereye gideceğini yaz, araç yöneticisi sana araç atasın.
                    </p>
                </div>
                <Button type="button" onClick={() => setIsFormOpen(true)} className="gap-2">
                    <Plus className="size-4" aria-hidden />
                    Araç talep et
                </Button>
            </header>

            {error && (
                <p role="alert" className="text-sm text-destructive">
                    {error}
                </p>
            )}

            {/* Yeni sonuçlar */}
            {fresh.length > 0 && (
                <section
                    aria-label="Yeni bildirimler"
                    className="flex flex-col gap-1.5 rounded-2xl border border-teal-500/40 bg-teal-500/[0.06] px-4 py-3"
                >
                    <h2 className="flex items-center gap-2 text-sm font-semibold">
                        <BellRing className="size-4 text-teal-600 dark:text-teal-400" aria-hidden />
                        Yeni bildirim
                    </h2>
                    <ul className="flex flex-col gap-1 text-sm">
                        {fresh.map((request) => (
                            <li key={request.id} className="flex flex-wrap items-center gap-x-2">
                                {request.status === "ASSIGNED" ? (
                                    <Check className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
                                ) : (
                                    <X className="size-4 text-destructive" aria-hidden />
                                )}
                                <span>
                                    <span className="font-medium">{vehicleRequestRange(request)}</span>{" "}
                                    {request.status === "ASSIGNED" && request.assignment
                                        ? `talebine ${request.assignment.vehicle.plate} atandı.`
                                        : "talebin reddedildi."}
                                </span>
                                {request.status === "REJECTED" && request.rejectReason && (
                                    <span className="text-xs text-destructive">Neden: {request.rejectReason}</span>
                                )}
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {/* Liste */}
            <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold">Taleplerim</h2>
                    <div
                        role="tablist"
                        aria-label="Talep durumu"
                        className="flex flex-wrap gap-1 rounded-lg bg-secondary/60 p-1"
                    >
                        {LIST_FILTERS.map((item) => (
                            <button
                                key={item.value}
                                type="button"
                                role="tab"
                                aria-selected={filter === item.value}
                                onClick={() => setFilter(item.value)}
                                className={cn(
                                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                                    filter === item.value
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>
                </div>

                {requests && visible.length === 0 && (
                    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center">
                        <CarFront className="size-8 text-muted-foreground" aria-hidden />
                        <p className="text-sm text-muted-foreground">
                            {list.length === 0 ? "Henüz araç talebin yok." : "Bu süzgece uyan talep yok."}
                        </p>
                        {list.length === 0 && (
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setIsFormOpen(true)}
                                className="mt-1"
                            >
                                İlk talebini gönder
                            </Button>
                        )}
                    </div>
                )}

                {visible.length > 0 && (
                    <ul className="flex flex-col gap-2">
                        {visible.map((request) => (
                            <RequestRow
                                key={request.id}
                                request={request}
                                onCancel={() => {
                                    setCancelError(null);
                                    setCancelTarget(request);
                                }}
                            />
                        ))}
                    </ul>
                )}
            </section>

            {isFormOpen && (
                <RequestFormDialog
                    onClose={() => setIsFormOpen(false)}
                    onCreated={async () => {
                        setIsFormOpen(false);
                        setFilter("all");
                        await load();
                    }}
                />
            )}
        </div>
    );
}

/* ---------- Satır ---------- */

function RequestRow({
    request,
    onCancel,
}: {
    request: VehicleRequest;
    onCancel: () => void;
}) {
    const statusKey = vehicleRequestStatusKey(request);
    const muted =
        request.status === "CANCELLED" || request.status === "REJECTED" || request.isExpired;
    const canCancel = request.status === "PENDING" && !request.isExpired;

    return (
        <li
            className={cn(
                "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border p-3 sm:p-4",
                muted && "opacity-70",
            )}
        >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/10 text-teal-700 dark:text-teal-300">
                <Car className="size-5" aria-hidden />
            </span>

            <div className="flex min-w-[200px] flex-1 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium tabular-nums">{vehicleRequestRange(request)}</span>
                    {request.isUnseen && (
                        <span className="rounded bg-teal-500 px-1.5 text-[11px] font-semibold text-white">
                            Yeni
                        </span>
                    )}
                </div>
                <span className="flex items-center gap-1 text-sm text-muted-foreground">
                    <MapPin className="size-3.5 shrink-0" aria-hidden />
                    {request.destination}
                    {request.note && <> · “{request.note}”</>}
                </span>
                {request.status === "ASSIGNED" && request.assignment && (
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                        Atanan araç: {request.assignment.vehicle.plate} · {request.assignment.vehicle.brandModel}
                    </span>
                )}
                {request.status === "REJECTED" && request.rejectReason && (
                    <span className="text-xs text-destructive">Red nedeni: {request.rejectReason}</span>
                )}
                {request.isExpired && (
                    <span className="text-xs text-muted-foreground">
                        Talep zamanında sonuçlanmadı. Hâlâ araç gerekiyorsa yeni talep aç.
                    </span>
                )}
            </div>

            <div className="ml-auto flex items-center gap-2">
                <span
                    className={cn(
                        "rounded-full px-2.5 py-0.5 text-xs font-medium",
                        VEHICLE_REQUEST_STATUS_STYLES[statusKey],
                    )}
                >
                    {vehicleRequestStatusLabel(request)}
                </span>
                {canCancel && (
                    <button
                        type="button"
                        onClick={onCancel}
                        className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                        İptal et
                    </button>
                )}
            </div>
        </li>
    );
}

/* ---------- Talep formu ---------- */

/** Şu andan sonraki ilk tam saat (bugün 18:00'i geçtiyse yarın 09:00) */
function defaultStart(): { date: string; time: string } {
    const today = todayInIstanbul();
    const next = new Date(Date.now() + 60 * 60 * 1000);
    const parts = splitIso(next);
    const hour = Number(parts.time.slice(0, 2));
    if (parts.date !== today || hour >= 18) return { date: addDays(today, 1), time: "09:00" };
    return { date: today, time: `${String(Math.max(hour, 8)).padStart(2, "0")}:00` };
}

function RequestFormDialog({
    onClose,
    onCreated,
}: {
    onClose: () => void;
    onCreated: () => void | Promise<void>;
}) {
    const today = todayInIstanbul();
    const initial = defaultStart();

    const [startDate, setStartDate] = useState(initial.date);
    const [startTime, setStartTime] = useState(initial.time);
    const [endDate, setEndDate] = useState(initial.date);
    const [endTime, setEndTime] = useState("18:00");
    const [destination, setDestination] = useState("");
    const [note, setNote] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    /** Gönder'e basıldı mı: boş alan uyarıları ancak bundan sonra görünür */
    const [triedSubmit, setTriedSubmit] = useState(false);

    const startIso = startDate && startTime ? toIso(startDate, startTime) : null;
    const endIso = endDate && endTime ? toIso(endDate, endTime) : null;

    const startError = !startIso
        ? "Başlangıç tarihini ve saatini seç."
        : startDate < today
            ? "Geçmiş bir gün seçilemez."
            : null;

    const endError = !endIso
        ? "Bitiş tarihini ve saatini seç."
        : startIso && Date.parse(endIso) <= Date.parse(startIso)
            ? "Bitiş zamanı başlangıçtan sonra olmalı."
            : Date.parse(endIso) <= Date.now()
                ? "Bitiş zamanı geçmiş olamaz."
                : null;

    const destinationError =
        destination.trim().length < 2 ? "Nereye gideceğini yaz." : null;

    const isValid = !startError && !endError && !destinationError;

    // Boş alan uyarısı gönderimden sonra; yanlış tarih uyarısı alan doluysa hemen
    const showStartError = !!startError && (triedSubmit || !!startIso);
    const showEndError = !!endError && (triedSubmit || !!endIso);
    const showDestinationError = !!destinationError && triedSubmit;

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setTriedSubmit(true);
        if (!isValid || isSubmitting || !startIso || !endIso) return;

        setIsSubmitting(true);
        setError(null);
        try {
            await createVehicleRequest({
                startAt: startIso,
                endAt: endIso,
                destination: destination.trim(),
                note: note.trim() || null,
            });
            await onCreated();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Talep gönderilemedi.");
            setIsSubmitting(false);
        }
    }

    const inputClass =
        "h-10 rounded-lg border border-input bg-background px-2.5 text-sm [color-scheme:dark] disabled:opacity-50";

    return createPortal(
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
            <div aria-hidden className="absolute inset-0 bg-black/40 animate-in fade-in" />
            <form
                onSubmit={handleSubmit}
                noValidate
                role="dialog"
                aria-modal="true"
                aria-labelledby="vehicle-request-title"
                className="vehicle-compact-scale relative flex w-full max-w-[460px] flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-2xl animate-in fade-in zoom-in-95 md:max-w-[380px]"
            >
                <button
                    type="button"
                    onClick={onClose}
                    disabled={isSubmitting}
                    aria-label="Kapat"
                    className="absolute top-4 right-4 rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
                >
                    <X className="size-4" aria-hidden />
                </button>

                <div className="flex flex-col gap-1 pr-8">
                    <h2 id="vehicle-request-title" className="text-lg font-semibold">
                        Araç talep et
                    </h2>
                    <p className="text-xs text-muted-foreground">
                        Talebin araç yöneticisine gider. Araç atanınca burada ve menüde görürsün.
                    </p>
                </div>
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-sm font-medium">
                        Başlangıç <span className="text-destructive">*</span>
                    </legend>
                    <div className="flex gap-2">
                        <input
                            type="date"
                            required
                            aria-invalid={showStartError}
                            aria-label="Başlangıç tarihi"
                            min={today}
                            value={startDate}
                            onChange={(e) => {
                                const value = e.target.value;
                                setStartDate(value);
                                // Bitiş başlangıçtan önce kalmasın
                                if (value && endDate < value) setEndDate(value);
                            }}
                            className={cn(inputClass, "min-w-0 flex-1")}
                        />
                        <input
                            type="time"
                            required
                            aria-invalid={showStartError}
                            aria-label="Başlangıç saati"
                            step={300}
                            value={startTime}
                            onChange={(e) => setStartTime(e.target.value)}
                            className={cn(inputClass, "w-[110px]")}
                        />
                    </div>
                    {showStartError && <p className="text-xs text-destructive">{startError}</p>}
                </fieldset>

                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-sm font-medium">
                        Bitiş <span className="text-destructive">*</span>{" "}
                        <span className="font-normal text-subtle">(aracı bırakacağın zaman)</span>
                    </legend>
                    <div className="flex gap-2">
                        <input
                            type="date"
                            required
                            aria-invalid={showEndError}
                            aria-label="Bitiş tarihi"
                            min={startDate || today}
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                            className={cn(inputClass, "min-w-0 flex-1")}
                        />
                        <input
                            type="time"
                            required
                            aria-invalid={showEndError}
                            aria-label="Bitiş saati"
                            step={300}
                            value={endTime}
                            onChange={(e) => setEndTime(e.target.value)}
                            className={cn(inputClass, "w-[110px]")}
                        />
                    </div>
                    {showEndError && <p className="text-xs text-destructive">{endError}</p>}
                </fieldset>

                <div className="flex flex-col gap-2">
                    <Label htmlFor="vehicle-request-destination">
                        Nereye gideceksin? <span className="text-destructive">*</span>
                    </Label>
                    <input
                        id="vehicle-request-destination"
                        type="text"
                        required
                        aria-invalid={showDestinationError}
                        maxLength={200}
                        value={destination}
                        onChange={(e) => setDestination(e.target.value)}
                        placeholder="Örneğin: Dudullu OSB, ABC Makine firma ziyareti"
                        className={cn(
                            inputClass,
                            "placeholder:text-subtle",
                            showDestinationError && "border-destructive",
                        )}
                    />
                    {showDestinationError && (
                        <p className="text-xs text-destructive">{destinationError}</p>
                    )}
                </div>

                <div className="flex flex-col gap-2">
                    <Label htmlFor="vehicle-request-note">
                        Açıklama <span className="font-normal text-subtle">(isteğe bağlı)</span>
                    </Label>
                    <textarea
                        id="vehicle-request-note"
                        rows={2}
                        maxLength={500}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Örneğin: 3 kişi gideceğiz, büyük araç olursa iyi olur."
                        className="resize-y rounded-lg border border-input bg-background px-3 py-2.5 text-sm leading-normal placeholder:text-subtle"
                    />
                </div>

                {error && (
                    <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-muted px-3 py-2.5 text-[13px] text-warning"
                    >
                        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                        <span>{error}</span>
                    </div>
                )}

                <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
                        Vazgeç
                    </Button>
                    <Button type="submit" disabled={isSubmitting}>
                        {isSubmitting ? "Gönderiliyor..." : "Talep gönder"}
                    </Button>
                </div>
            </form>
        </div>,
        document.body,
    );
}