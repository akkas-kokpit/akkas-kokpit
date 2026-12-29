"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, CalendarDays, CircleAlert, DoorOpen, History, LogOut, UserPlus } from "lucide-react";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { AutoCheckoutBadge } from "@/app/(dashboard)/_components/visitors/auto-checkout-badge";
import { CompanionList } from "@/app/(dashboard)/_components/visitors/companion-list";
import { useRoomColors, type ColorOf } from "@/app/(dashboard)/_components/visitors/room-colors";
import { VisitForm } from "@/app/(dashboard)/_components/visitors/visit-form";
import { VisitorCalendar } from "@/app/(dashboard)/_components/visitors/visitor-calendar";
import { SidePanel } from "@/components/side-panel";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { todayInIstanbul } from "@/lib/assignments";
import { cn } from "@/lib/utils";
import {
    VISITORS_CHANGED_EVENT,
    VISIT_STATUS_LABELS,
    VISIT_STATUS_STYLES,
    cancelMyVisit,
    fetchMyVisits,
    fetchVisitOptions,
    istanbulDate,
    markArrivalsSeen,
    visitDateTime,
    visitDuration,
    visitTime,
    type Visit,
    type VisitOptions,
} from "@/lib/visitors";

type Tab = "calendar" | "expected" | "inside" | "left" | "history";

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

const TH = "sticky top-0 z-10 bg-card px-3 py-2 font-medium shadow-[inset_0_-1px_0_var(--color-border)]";
const TD = "px-3 py-1.5 align-middle";

/**
 * Ziyaretçilerim (çalışan). Resepsiyondaki Ziyaretçiler sayfasıyla aynı
 * görünüm: takvimle açılır, sekmeler, aynı tablo düzeni ve toplantı yeri
 * renkleri. Takvimde yalnızca çalışanın kendi ziyaretleri görünür.
 */
export function MyVisitorsScreen() {
    // Sayfa takvimle açılır
    const [tab, setTab] = useState<Tab>("calendar");
    const [today, setToday] = useState(todayInIstanbul);
    const [day, setDay] = useState(today);
    const [visits, setVisits] = useState<Visit[] | null>(null);
    const [options, setOptions] = useState<VisitOptions | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [cancelTarget, setCancelTarget] = useState<Visit | null>(null);
    const [isCancelling, setIsCancelling] = useState(false);
    const [, setTick] = useState(0);

    const { toasts, showToast, dismissToast } = useToasts();
    const colorOf = useRoomColors(options);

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
            // Gece yarısı geçtiyse "bugün" ilerler; bugünü izleyen takvim de ilerler
            const now = todayInIstanbul();
            setToday((previous) => {
                if (previous !== now) setDay((current) => (current === previous ? now : current));
                return now;
            });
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
            inside: list
                .filter((v) => v.status === "CHECKED_IN")
                .sort((a, b) => (b.checkedInAt ?? "").localeCompare(a.checkedInAt ?? "")),
            expected: list
                .filter((v) => v.status === "EXPECTED")
                .sort((a, b) => (a.expectedAt ?? "").localeCompare(b.expectedAt ?? "")),
            // Ziyaretçiler sayfasındaki gibi: bugün çıkış yapanlar
            left: list
                .filter((v) => v.status === "CHECKED_OUT" && v.checkedOutAt && istanbulDate(v.checkedOutAt) === today)
                .sort((a, b) => (b.checkedOutAt ?? "").localeCompare(a.checkedOutAt ?? "")),
            history: list
                .filter((v) => v.status === "CHECKED_OUT" || v.status === "CANCELLED")
                .sort((a, b) =>
                    (b.checkedInAt ?? b.expectedAt ?? b.createdAt).localeCompare(
                        a.checkedInAt ?? a.expectedAt ?? a.createdAt,
                    ),
                ),
        };
    }, [visits, today]);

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

    const tabs: { value: Tab; label: string; icon: typeof History; count?: number; note?: string }[] = [
        { value: "calendar", label: "Takvim", icon: CalendarDays },
        { value: "expected", label: "Beklenenler", icon: CalendarClock, count: groups.expected.length },
        { value: "inside", label: "İçeride", icon: DoorOpen, count: groups.inside.length },
        { value: "left", label: "Çıkış yaptı", icon: LogOut, count: groups.left.length },
        { value: "history", label: "Geçmiş", icon: History, note: "son 90 gün" },
    ];

    return (
        <div className="compact-scale flex flex-col gap-2">
            <Toaster toasts={toasts} onDismiss={dismissToast} />

            <ConfirmDialog
                open={cancelTarget !== null}
                tone="danger"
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

            <header className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3 py-1.5">
                <h1 className="text-lg font-semibold tracking-tight">Ziyaretçilerim</h1>
                <Button
                    size="default"
                    onClick={() => setIsFormOpen(true)}
                    disabled={!options}
                    title="Misafir bekliyorsan önceden bildir, resepsiyon hazır karşılasın"
                >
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

            <section className="flex flex-col rounded-2xl border border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-2 py-1.5">
                    <div role="tablist" aria-label="Ziyaretlerim" className="flex flex-wrap gap-1 rounded-lg bg-secondary/60 p-1">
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
                                {item.note && <span className="font-normal text-subtle">{item.note}</span>}
                            </button>
                        ))}
                    </div>
                </div>

                {tab === "calendar" ? (
                    <VisitorCalendar
                        day={day}
                        today={today}
                        options={options}
                        onSelectDay={setDay}
                        source={visits}
                        onCancel={setCancelTarget}
                    />
                ) : visits === null ? (
                    <p className="px-4 py-6 text-sm text-muted-foreground">Yükleniyor...</p>
                ) : groups[tab].length === 0 ? (
                    <p className="px-4 py-10 text-center text-sm text-muted-foreground">{EMPTY_TEXT[tab]}</p>
                ) : (
                    <MyVisitTable visits={groups[tab]} tab={tab} colorOf={colorOf} onCancel={setCancelTarget} />
                )}
            </section>

            {isFormOpen && options && (
                <SidePanel compact label="Ziyaretçi bekliyorum" onClose={() => setIsFormOpen(false)}>
                    <VisitForm
                        mode="employee"
                        options={options}
                        onCancel={() => setIsFormOpen(false)}
                        onSaved={async (visit: Visit) => {
                            setIsFormOpen(false);
                            // Takvimdeyse ön kaydın gününe gider, değilse Beklenenler sekmesi açılır
                            if (tab === "calendar" && visit.expectedAt) setDay(istanbulDate(visit.expectedAt));
                            else setTab("expected");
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

/* ---------- Parçalar ---------- */

/** Yer: toplantı yeri renkli nokta ile; yer yoksa lokasyon adı gri noktayla */
function PlaceCell({ visit, colorOf }: { visit: Visit; colorOf: ColorOf }) {
    return (
        <span className="flex items-center gap-1.5">
            <span className={cn("size-2 shrink-0 rounded-full", colorOf(visit.room?.id).dot)} aria-hidden />
            {visit.room?.name ?? <span className="text-muted-foreground">{visit.location.name}</span>}
        </span>
    );
}

type ListTab = Exclude<Tab, "calendar">;

const EMPTY_TEXT: Record<ListTab, string> = {
    expected: 'Beklediğin ziyaretçi yok. Misafir bekliyorsan "Ziyaretçi bekliyorum" ile bildir.',
    inside: "Şu an binada ziyaretçin yok.",
    left: "Bugün çıkış yapan ziyaretçin yok.",
    history: "Son 90 günde kayıt yok.",
};

const TIME_HEADER: Record<ListTab, string> = {
    expected: "Beklenen",
    inside: "Giriş",
    left: "Giriş – çıkış",
    history: "Tarih",
};

/** Ziyaretçiler sayfasındaki tabloyla aynı düzen; sütunlar sekmeye göre değişir */
function MyVisitTable({
    visits,
    tab,
    colorOf,
    onCancel,
}: {
    visits: Visit[];
    tab: ListTab;
    colorOf: ColorOf;
    onCancel: (visit: Visit) => void;
}) {
    return (
        <div className="relative max-h-[calc(100dvh-16rem)] overflow-auto">
            <table className="w-full min-w-[640px] border-collapse text-sm">
                <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                        <th className={TH}>{TIME_HEADER[tab]}</th>
                        <th className={TH}>Ziyaretçi</th>
                        <th className={TH}>Amaç</th>
                        <th className={TH}>Yer</th>
                        {tab === "inside" && <th className={TH}>Kart</th>}
                        {tab !== "expected" && <th className={TH}>Süre</th>}
                        {tab === "history" && <th className={TH}>Durum</th>}
                        {tab === "expected" && (
                            <th className={TH}>
                                <span className="sr-only">İşlemler</span>
                            </th>
                        )}
                    </tr>
                </thead>
                <tbody>
                    {visits.map((visit) => (
                        <tr key={visit.id} className="border-b border-border/60 last:border-0">
                            <td className={cn(TD, "tabular-nums")}>
                                <TimeCell visit={visit} tab={tab} />
                            </td>
                            <td className={TD}>
                                <span className="font-medium">{visit.visitorName}</span>
                                {visit.company && (
                                    <span className="block text-xs text-muted-foreground">{visit.company}</span>
                                )}
                                <CompanionList visit={visit} className="mt-1" />
                            </td>
                            <td className={TD}>
                                <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium">
                                    {visit.purpose.name}
                                </span>
                            </td>
                            <td className={TD}>
                                <PlaceCell visit={visit} colorOf={colorOf} />
                            </td>
                            {tab === "inside" && (
                                <td className={cn(TD, "tabular-nums")}>
                                    {visit.badgeNo ?? <span className="text-muted-foreground">—</span>}
                                </td>
                            )}
                            {tab !== "expected" && (
                                <td className={cn(TD, "text-muted-foreground tabular-nums")}>
                                    {visit.checkedInAt
                                        ? visitDuration(visit.checkedInAt, visit.checkedOutAt ?? new Date())
                                        : "—"}
                                </td>
                            )}
                            {tab === "history" && (
                                <td className={cn(TD, "whitespace-nowrap")}>
                                    <span
                                        className={cn(
                                            "rounded-full px-2 py-0.5 text-xs font-medium",
                                            VISIT_STATUS_STYLES[visit.status],
                                        )}
                                    >
                                        {VISIT_STATUS_LABELS[visit.status]}
                                    </span>
                                    <AutoCheckoutBadge visit={visit} className="ml-1.5" />
                                </td>
                            )}
                            {tab === "expected" && (
                                <td className={cn(TD, "text-right whitespace-nowrap")}>
                                    <Button
                                        variant="ghost"
                                        size="default"
                                        className="text-destructive"
                                        onClick={() => onCancel(visit)}
                                    >
                                        İptal
                                    </Button>
                                </td>
                            )}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/** Saat ve altında gün: "11:00" / "04.12.2026 Cum" */
function TimeAndDay({ value }: { value: string }) {
    return (
        <span className="flex flex-col leading-tight">
            <span className="font-medium">{visitTime(value)}</span>
            <span className="text-xs text-muted-foreground">{dayOf(value)}</span>
        </span>
    );
}

function TimeCell({ visit, tab }: { visit: Visit; tab: ListTab }) {
    if (tab === "expected") return visit.expectedAt ? <TimeAndDay value={visit.expectedAt} /> : <>—</>;
    if (tab === "inside") return visit.checkedInAt ? <TimeAndDay value={visit.checkedInAt} /> : <>—</>;
    if (tab === "left") {
        return (
            <span className="font-medium">
                {visit.checkedInAt ? visitTime(visit.checkedInAt) : "—"}–
                {visit.checkedOutAt ? visitTime(visit.checkedOutAt) : ""}
                <AutoCheckoutBadge visit={visit} className="ml-1.5" />
            </span>
        );
    }
    return <span className="font-medium">{visitDateTime(visit.checkedInAt ?? visit.expectedAt ?? visit.createdAt)}</span>;
}