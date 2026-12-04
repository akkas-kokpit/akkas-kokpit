"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, CircleAlert, DoorOpen, History, UserPlus, Users } from "lucide-react";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { AutoCheckoutBadge } from "@/app/(dashboard)/_components/visitors/auto-checkout-badge";
import { CompanionList } from "@/app/(dashboard)/_components/visitors/companion-list";
import { VisitForm } from "@/app/(dashboard)/_components/visitors/visit-form";
import { SidePanel } from "@/components/side-panel";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
    VISITORS_CHANGED_EVENT,
    VISIT_STATUS_LABELS,
    VISIT_STATUS_STYLES,
    cancelMyVisit,
    fetchMyVisits,
    fetchVisitOptions,
    markArrivalsSeen,
    visitDateTime,
    visitDuration,
    visitTime,
    type Visit,
    type VisitOptions,
} from "@/lib/visitors";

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

export function MyVisitorsScreen() {
    const [visits, setVisits] = useState<Visit[] | null>(null);
    const [options, setOptions] = useState<VisitOptions | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [cancelTarget, setCancelTarget] = useState<Visit | null>(null);
    const [isCancelling, setIsCancelling] = useState(false);
    const [, setTick] = useState(0);

    const { toasts, showToast, dismissToast } = useToasts();

    const load = useCallback(async () => {
        try {
            const result = await fetchMyVisits();
            setVisits(result.visits);
            setError(null);
            if (result.unseenCount > 0) await markArrivalsSeen();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Ziyaretçiler yüklenemedi.");
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        fetchVisitOptions()
            .then(setOptions)
            .catch(() => setOptions(null));
        const timer = window.setInterval(() => {
            setTick((t) => t + 1);
            void load();
        }, 60_000);
        return () => window.clearInterval(timer);
    }, [load]);

    // Başka bir sekmede yapılan değişiklikte yenile (kendi "görüldü" olayımız hariç)
    useEffect(() => {
        const reload = () => void fetchMyVisits().then((r) => setVisits(r.visits)).catch(() => undefined);
        window.addEventListener(VISITORS_CHANGED_EVENT, reload);
        return () => window.removeEventListener(VISITORS_CHANGED_EVENT, reload);
    }, []);

    const groups = useMemo(() => {
        const list = visits ?? [];
        return {
            inside: list.filter((v) => v.status === "CHECKED_IN"),
            upcoming: list
                .filter((v) => v.status === "EXPECTED")
                .sort((a, b) => (a.expectedAt ?? "").localeCompare(b.expectedAt ?? "")),
            past: list
                .filter((v) => v.status === "CHECKED_OUT" || v.status === "CANCELLED")
                .sort((a, b) =>
                    (b.checkedInAt ?? b.expectedAt ?? b.createdAt).localeCompare(
                        a.checkedInAt ?? a.expectedAt ?? a.createdAt,
                    ),
                ),
        };
    }, [visits]);

    async function confirmCancel() {
        if (!cancelTarget || isCancelling) return;
        setIsCancelling(true);
        try {
            await cancelMyVisit(cancelTarget.id);
            showToast({ kind: "success", title: `${cancelTarget.visitorName} ön kaydı iptal edildi.` });
            setCancelTarget(null);
            await load();
        } catch (err) {
            showToast({ kind: "error", title: err instanceof Error ? err.message : "İptal edilemedi." });
        } finally {
            setIsCancelling(false);
        }
    }

    return (
        <div className="flex flex-col gap-3">
            <Toaster toasts={toasts} onDismiss={dismissToast} />

            <ConfirmDialog
                open={cancelTarget !== null}
                title="Ön kaydı iptal et"
                confirmLabel="Ön kaydı iptal et"
                busyLabel="İptal ediliyor…"
                isBusy={isCancelling}
                onCancel={() => !isCancelling && setCancelTarget(null)}
                onConfirm={() => void confirmCancel()}
            >
                {cancelTarget && (
                    <p>
                        <span className="font-medium">{cancelTarget.visitorName}</span>
                        {cancelTarget.expectedAt && <> · {visitDateTime(cancelTarget.expectedAt)}</>}
                        <br />
                        Resepsiyondaki beklenenler listesinden çıkar.
                    </p>
                )}
            </ConfirmDialog>

            <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-2.5">
                <div className="flex flex-col gap-0.5">
                    <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Ziyaretçilerim</h1>
                    <p className="text-sm text-muted-foreground">
                        Misafir bekliyorsan önceden bildir, resepsiyon hazır karşılasın.
                    </p>
                </div>
                <Button size="default" onClick={() => setIsFormOpen(true)} disabled={!options}>
                    <UserPlus aria-hidden />
                    Ziyaretçi bekliyorum
                </Button>
            </header>

            {error && (
                <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {error}
                </p>
            )}

            {groups.inside.length > 0 && (
                <section aria-label="Şu an binada" className="flex flex-col gap-2">
                    {groups.inside.map((visit) => (
                        <div
                            key={visit.id}
                            className="flex flex-wrap items-center gap-3 rounded-xl bg-sidebar px-4 py-2.5 text-sidebar-foreground"
                        >
                            <DoorOpen className="size-5 shrink-0 opacity-80" aria-hidden />
                            <div className="flex min-w-[200px] flex-1 flex-col">
                                <span className="text-xs font-semibold tracking-wide uppercase opacity-80">Şu an binada</span>
                                <span className="text-sm font-semibold">
                                    {visit.visitorName}
                                    {visit.company && <> · {visit.company}</>}
                                </span>
                                <CompanionList visit={visit} tone="inverted" className="my-0.5" />
                                <span className="text-xs opacity-80">
                                    {visit.checkedInAt && <>{dayOf(visit.checkedInAt)} {visitTime(visit.checkedInAt)}&apos;de giriş yaptı</>}
                                    {visit.room && <> · {visit.room.name}</>}
                                    {visit.badgeNo && <> · Kart {visit.badgeNo}</>}
                                </span>
                            </div>
                            {visit.checkedInAt && (
                                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold tabular-nums">
                                    {visitDuration(visit.checkedInAt)}
                                </span>
                            )}
                        </div>
                    ))}
                </section>
            )}

            <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 sm:p-4">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <CalendarClock className="size-4 text-muted-foreground" aria-hidden />
                    Yaklaşan ziyaretler
                </h2>
                {visits === null ? (
                    <p className="text-sm text-muted-foreground">Yükleniyor...</p>
                ) : groups.upcoming.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-4 text-center">
                        <Users className="size-5 text-muted-foreground" aria-hidden />
                        <p className="text-sm text-muted-foreground">Beklediğin ziyaretçi yok.</p>
                    </div>
                ) : (
                    <ul className="flex flex-col gap-1">
                        {groups.upcoming.map((visit) => (
                            <li
                                key={visit.id}
                                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border px-2.5 py-1.5 text-sm"
                            >
                                <span className="flex w-24 shrink-0 flex-col leading-tight">
                                    {visit.expectedAt ? (
                                        <>
                                            <span className="text-[11px] text-muted-foreground">{dayOf(visit.expectedAt)}</span>
                                            <span className="font-semibold tabular-nums">{visitTime(visit.expectedAt)}</span>
                                        </>
                                    ) : (
                                        "—"
                                    )}
                                </span>
                                <div className="flex min-w-[180px] flex-1 flex-col">
                                    <span className="font-medium">
                                        {visit.visitorName}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground">
                                        {[visit.company, visit.purpose.name, visit.room?.name ?? visit.location.name]
                                            .filter(Boolean)
                                            .join(" · ")}
                                    </span>
                                    <CompanionList visit={visit} className="mt-0.5" />
                                </div>
                                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setCancelTarget(visit)}>
                                    İptal et
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 sm:p-4">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <History className="size-4 text-muted-foreground" aria-hidden />
                    Geçmiş ziyaretlerim
                    <span className="text-xs font-normal text-muted-foreground">son 90 gün</span>
                </h2>
                {visits !== null && groups.past.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Henüz kayıt yok.</p>
                ) : (
                    <div className="max-h-[60vh] overflow-auto">
                        <table className="w-full min-w-[640px] border-collapse text-xs">
                            <thead>
                                <tr className="text-left text-[11px] text-muted-foreground">
                                    <th className="sticky top-0 z-10 bg-card py-1 pr-3 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Tarih</th>
                                    <th className="sticky top-0 z-10 bg-card py-1 pr-3 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Ziyaretçi</th>
                                    <th className="sticky top-0 z-10 bg-card py-1 pr-3 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Amaç</th>
                                    <th className="sticky top-0 z-10 bg-card py-1 pr-3 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Yer</th>
                                    <th className="sticky top-0 z-10 bg-card py-1 pr-3 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Süre</th>
                                    <th className="sticky top-0 z-10 bg-card py-1 font-medium shadow-[inset_0_-1px_0_var(--color-border)]">Durum</th>
                                </tr>
                            </thead>
                            <tbody>
                                {groups.past.map((visit) => (
                                    <tr key={visit.id} className="border-b border-border/60 last:border-0">
                                        <td className="py-1 pr-3 tabular-nums">
                                            {visitDateTime(visit.checkedInAt ?? visit.expectedAt ?? visit.createdAt)}
                                        </td>
                                        <td className="py-1 pr-3">
                                            <span className="font-medium">{visit.visitorName}</span>
                                            {visit.company && (
                                                <span className="block text-[11px] text-muted-foreground">{visit.company}</span>
                                            )}
                                        </td>
                                        <td className="py-1 pr-3">{visit.purpose.name}</td>
                                        <td className="py-1 pr-3">{visit.room?.name ?? visit.location.name}</td>
                                        <td className="py-1 pr-3 text-muted-foreground tabular-nums">
                                            {visit.checkedInAt && visit.checkedOutAt
                                                ? visitDuration(visit.checkedInAt, visit.checkedOutAt)
                                                : "—"}
                                        </td>
                                        <td className="py-1">
                                            <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", VISIT_STATUS_STYLES[visit.status])}>
                                                {VISIT_STATUS_LABELS[visit.status]}
                                            </span>
                                            <AutoCheckoutBadge visit={visit} className="ml-1.5" />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            {isFormOpen && options && (
                <SidePanel label="Ziyaretçi bekliyorum" onClose={() => setIsFormOpen(false)}>
                    <VisitForm
                        mode="employee"
                        options={options}
                        onCancel={() => setIsFormOpen(false)}
                        onSaved={async (visit) => {
                            setIsFormOpen(false);
                            showToast({
                                kind: "success",
                                title: `${visit.visitorName} için ön kayıt yapıldı. Resepsiyon bekliyor.`,
                            });
                            await load();
                        }}
                    />
                </SidePanel>
            )}
        </div>
    );
}