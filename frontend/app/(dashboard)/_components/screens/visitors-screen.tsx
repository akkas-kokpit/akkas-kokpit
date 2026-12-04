"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    CalendarClock,
    ChevronLeft,
    ChevronRight,
    CircleAlert,
    DoorOpen,
    FileSpreadsheet,
    FileText,
    History,
    LogIn,
    LogOut,
    Pencil,
    Printer,
    Search,
    UserPlus,
    Users,
    X,
} from "lucide-react";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { AutoCheckoutBadge } from "@/app/(dashboard)/_components/visitors/auto-checkout-badge";
import { CompanionList } from "@/app/(dashboard)/_components/visitors/companion-list";
import { VisitForm } from "@/app/(dashboard)/_components/visitors/visit-form";
import { SidePanel } from "@/components/side-panel";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { todayInIstanbul } from "@/lib/assignments";
import { addDays } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import {
    VISITORS_CHANGED_EVENT,
    VISIT_STATUS_LABELS,
    VISIT_STATUS_STYLES,
    cancelVisit,
    checkInVisit,
    checkOutVisit,
    dayLabel,
    fetchDayVisits,
    fetchVisitHistory,
    fetchVisitHosts,
    fetchVisitOptions,
    istanbulDate,
    personName,
    visitDateTime,
    visitDuration,
    visitTime,
    type OccupiedRoom,
    type Visit,
    type VisitHost,
    type VisitOptions,
} from "@/lib/visitors";

type Tab = "expected" | "inside" | "left" | "history";

type Panel = { mode: "create" } | { mode: "edit"; visit: Visit };

type Confirm = { kind: "check-out" | "cancel"; visit: Visit };

/**
 * Ziyaretçiler (resepsiyon). Gün seçilir (varsayılan bugün): o günün
 * beklenenleri ve çıkış yapanları. "İçeride" ve "Şu an binada" seçilen günden
 * bağımsız, her zaman güncel durumdur. Geçmiş sekmesi tarih aralığıyla arar.
 * Kayıt ve düzenleme sağdan açılan panelde yapılır.
 */
export function VisitorsScreen() {
    const [tab, setTab] = useState<Tab>("inside");
    const [options, setOptions] = useState<VisitOptions | null>(null);
    const [hosts, setHosts] = useState<VisitHost[]>([]);
    const [locationId, setLocationId] = useState<number | undefined>(undefined);
    const [today, setToday] = useState(todayInIstanbul);
    const [day, setDay] = useState(today);
    const [visits, setVisits] = useState<Visit[] | null>(null);
    const [occupiedRooms, setOccupiedRooms] = useState<OccupiedRoom[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [panel, setPanel] = useState<Panel | null>(null);
    const [confirm, setConfirm] = useState<Confirm | null>(null);
    const [busyId, setBusyId] = useState<number | null>(null);
    const [, setTick] = useState(0);
    const busyLock = useRef(false);
    const todayRef = useRef(today);

    const { toasts, showToast, dismissToast } = useToasts();

    const load = useCallback(async () => {
        try {
            const result = await fetchDayVisits(day, locationId);
            setVisits(result.visits);
            setOccupiedRooms(result.occupiedRooms);
            setError(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Ziyaretçiler yüklenemedi.");
        }
    }, [day, locationId]);

    useEffect(() => {
        let cancelled = false;
        Promise.all([fetchVisitOptions(), fetchVisitHosts()])
            .then(([opts, hostList]) => {
                if (cancelled) return;
                setOptions(opts);
                setHosts(hostList);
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
        window.addEventListener(VISITORS_CHANGED_EVENT, reload);
        const timer = window.setInterval(() => {
            setTick((t) => t + 1);
            // Gece yarısı geçtiyse "bugün" ilerler; bugünü izleyen ekran da ilerler
            const now = todayInIstanbul();
            if (now !== todayRef.current) {
                const previous = todayRef.current;
                todayRef.current = now;
                setToday(now);
                setDay((current) => (current === previous ? now : current));
            }
            void load();
        }, 60_000);
        return () => {
            window.removeEventListener(VISITORS_CHANGED_EVENT, reload);
            window.clearInterval(timer);
        };
    }, [load]);

    const groups = useMemo(() => {
        const list = visits ?? [];
        return {
            expected: list
                .filter((v) => v.status === "EXPECTED")
                .sort((a, b) => (a.expectedAt ?? "").localeCompare(b.expectedAt ?? "")),
            inside: list
                .filter((v) => v.status === "CHECKED_IN")
                .sort((a, b) => (b.checkedInAt ?? "").localeCompare(a.checkedInAt ?? "")),
            left: list
                .filter((v) => v.status === "CHECKED_OUT")
                .sort((a, b) => (b.checkedOutAt ?? "").localeCompare(a.checkedOutAt ?? "")),
        };
    }, [visits]);

    const isToday = day === today;
    const isPastDay = day < today;
    const label = dayLabel(day, today);

    const peopleInside = groups.inside.reduce((sum, v) => sum + v.guestCount, 0);
    const staleCount = groups.inside.filter((v) => v.isStale).length;

    const shown = useMemo(() => {
        const source = tab === "history" ? [] : groups[tab];
        const q = search.trim().toLocaleLowerCase("tr-TR");
        if (!q) return source;
        return source.filter((v) =>
            [v.visitorName, ...v.companions, v.company ?? "", personName(v.host)]
                .join(" ")
                .toLocaleLowerCase("tr-TR")
                .includes(q),
        );
    }, [tab, groups, search]);

    async function runAction(visit: Visit, action: () => Promise<Visit>, success: string) {
        if (busyLock.current) return;
        busyLock.current = true;
        setBusyId(visit.id);
        try {
            await action();
            showToast({ kind: "success", title: success });
            await load();
        } catch (err) {
            showToast({
                kind: "error",
                title: err instanceof Error ? err.message : "İşlem yapılamadı.",
            });
            await load();
        } finally {
            busyLock.current = false;
            setBusyId(null);
            setConfirm(null);
        }
    }

    const [exportBusy, setExportBusy] = useState<"pdf" | "excel" | null>(null);

    /** Seçilen günün ziyaretçi listesini PDF ya da Excel olarak indirir */
    async function downloadDay(format: "pdf" | "excel") {
        if (exportBusy) return;
        setExportBusy(format);
        const dayOptions = {
            day,
            today,
            locationId,
            locationName: options?.locations.find((l) => l.id === locationId)?.name ?? null,
        };
        try {
            if (format === "pdf") {
                const { downloadVisitorDayPdf } = await import(
                    "@/app/(dashboard)/_components/visitors/visitor-day-pdf"
                );
                await downloadVisitorDayPdf(dayOptions);
            } else {
                const { downloadVisitorDayExcel } = await import(
                    "@/app/(dashboard)/_components/visitors/visitor-day-excel"
                );
                await downloadVisitorDayExcel(dayOptions);
            }
        } catch (err) {
            showToast({
                kind: "error",
                title:
                    err instanceof Error
                        ? err.message
                        : format === "pdf"
                            ? "PDF oluşturulamadı."
                            : "Excel oluşturulamadı.",
            });
        } finally {
            setExportBusy(null);
        }
    }

    function printInside() {
        // Tahliye/yoklama için her kişi ayrı satır: ziyaretçi, sonra yanındakiler
        const row = (name: string, v: Visit, sub = false) =>
            `<tr><td${sub ? ' class="sub"' : ""}>${escapeHtml(name)}</td><td>${escapeHtml(v.company ?? "")}</td><td>${escapeHtml(personName(v.host))}</td><td>${escapeHtml(v.room?.name ?? v.location.name)}</td><td>${v.checkedInAt ? visitTime(v.checkedInAt) : ""}</td></tr>`;
        const rows = groups.inside
            .map((v) => {
                const extra =
                    v.companions.length > 0
                        ? v.companions.map((name) => row(`${name} (${v.visitorName} ile)`, v, true))
                        : v.guestCount > 1
                            ? [row(`+${v.guestCount - 1} kişi, adları girilmemiş (${v.visitorName} ile)`, v, true)]
                            : [];
                return [row(v.visitorName, v), ...extra].join("");
            })
            .join("");
        const win = window.open("", "_blank", "width=800,height=600");
        if (!win) return;
        win.document.write(
            `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Binadaki ziyaretçiler</title><style>body{font-family:system-ui,sans-serif;padding:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:6px 8px;text-align:left;font-size:13px}td.sub{padding-left:22px;color:#444}</style></head><body><h1 style="font-size:18px">Binadaki ziyaretçiler · ${new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}</h1><p>Toplam ${peopleInside} kişi</p><table><thead><tr><th>Ad soyad</th><th>Firma</th><th>Ziyaret edilen</th><th>Yer</th><th>Giriş</th></tr></thead><tbody>${rows}</tbody></table></body></html>`,
        );
        win.document.close();
        win.focus();
        win.print();
    }

    const tabs: { value: Tab; label: string; icon: typeof Users; count?: number }[] = [
        { value: "expected", label: "Beklenenler", icon: CalendarClock, count: groups.expected.length },
        { value: "inside", label: "İçeride", icon: DoorOpen, count: groups.inside.length },
        { value: "left", label: "Çıkış yaptı", icon: LogOut, count: groups.left.length },
        { value: "history", label: "Geçmiş", icon: History },
    ];

    return (
        <div className="flex flex-col gap-3">
            <Toaster toasts={toasts} onDismiss={dismissToast} />

            <ConfirmDialog
                open={confirm !== null}
                tone={confirm?.kind === "cancel" ? "danger" : "default"}
                title={confirm?.kind === "cancel" ? "Ön kaydı iptal et" : "Çıkış ver"}
                confirmLabel={confirm?.kind === "cancel" ? "Ön kaydı iptal et" : "Çıkışı kaydet"}
                busyLabel="Kaydediliyor…"
                isBusy={busyId !== null}
                onCancel={() => !busyLock.current && setConfirm(null)}
                onConfirm={() => {
                    if (!confirm) return;
                    const { visit } = confirm;
                    void (confirm.kind === "cancel"
                        ? runAction(visit, () => cancelVisit(visit.id), `${visit.visitorName} ön kaydı iptal edildi.`)
                        : runAction(visit, () => checkOutVisit(visit.id), `${visit.visitorName} çıkış yaptı.`));
                }}
            >
                {confirm && (
                    <p>
                        <span className="font-medium">{confirm.visit.visitorName}</span>
                        {confirm.visit.company && <> · {confirm.visit.company}</>}
                        <br />
                        Ziyaret edilen: {personName(confirm.visit.host)}
                        {confirm.kind === "check-out" && confirm.visit.badgeNo && (
                            <>
                                <br />
                                Ziyaretçi kartı {confirm.visit.badgeNo} geri alınmalı.
                            </>
                        )}
                    </p>
                )}
            </ConfirmDialog>

            <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-2.5">
                <div className="flex flex-col gap-0.5">
                    <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Ziyaretçiler</h1>
                    <p className="text-sm text-muted-foreground">
                        Gelen ziyaretçinin girişini yap, ayrılınca çıkış ver. Ziyaret edilen kişiye menüden bildirim gider.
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
                        onClick={() => void downloadDay("pdf")}
                        disabled={exportBusy !== null}
                        title="Seçili günün ziyaretçi listesini PDF olarak indir"
                        className="border-red-200 bg-red-50 text-red-700 hover:bg-red-100 hover:text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70 dark:hover:text-red-200"
                    >
                        <FileText aria-hidden />
                        {exportBusy === "pdf" ? "Hazırlanıyor…" : "Günlük liste · PDF"}
                    </Button>
                    <Button
                        variant="outline"
                        size="default"
                        onClick={() => void downloadDay("excel")}
                        disabled={exportBusy !== null}
                        title="Seçili günün ziyaretçi listesini Excel olarak indir"
                        className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70 dark:hover:text-emerald-200"
                    >
                        <FileSpreadsheet aria-hidden />
                        {exportBusy === "excel" ? "Hazırlanıyor…" : "Günlük liste · Excel"}
                    </Button>
                    <Button size="default" onClick={() => setPanel({ mode: "create" })} disabled={!options}>
                        <UserPlus aria-hidden />
                        Yeni ziyaretçi
                    </Button>
                </div>
            </header>

            {error && (
                <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {error}
                </p>
            )}

            <DayNav day={day} today={today} onChange={setDay} />

            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <Stat
                    label="Beklenen"
                    value={groups.expected.length}
                    note={isPastDay ? `${label}, gelmedi` : isToday ? "Bugün, henüz gelmedi" : label}
                />
                <Stat
                    label="Şu an binada"
                    value={`${peopleInside} kişi`}
                    note={`${groups.inside.length} kayıt`}
                    highlight
                />
                <Stat label="Çıkış yaptı" value={groups.left.length} note={label} />
                <Stat
                    label="Çıkışı işaretlenmemiş"
                    value={staleCount}
                    note="Önceki günlerden kalan"
                    warn={staleCount > 0}
                />
            </div>

            <section className="flex flex-col rounded-2xl border border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
                    <div role="tablist" aria-label="Ziyaretler" className="flex flex-wrap gap-1 rounded-lg bg-secondary/60 p-1">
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
                    {tab !== "history" && (
                        <div className="flex flex-wrap items-center gap-2">
                            <SearchBox value={search} onChange={setSearch} />
                            {tab === "inside" && groups.inside.length > 0 && (
                                <Button variant="outline" size="default" onClick={printInside}>
                                    <Printer aria-hidden />
                                    Binadakiler listesi
                                </Button>
                            )}
                        </div>
                    )}
                </div>

                {tab === "history" ? (
                    <HistoryView onEdit={(visit) => setPanel({ mode: "edit", visit })} />
                ) : visits === null ? (
                    <p className="px-4 py-6 text-sm text-muted-foreground">Yükleniyor...</p>
                ) : shown.length === 0 ? (
                    <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                        {search ? "Aramaya uyan kayıt yok." : emptyText(tab, label, isPastDay)}
                    </p>
                ) : (
                    <VisitTable
                        visits={shown}
                        tab={tab}
                        busyId={busyId}
                        dayState={isToday ? "today" : isPastDay ? "past" : "future"}
                        onCheckIn={(visit) => {
                            // Telefonsuz eski ön kayıt: önce kayda telefon eklenmeli
                            if (!visit.phone?.trim()) {
                                showToast({
                                    kind: "error",
                                    title: `${visit.visitorName} için önce telefon numarasını ekleyin.`,
                                });
                                setPanel({ mode: "edit", visit });
                                return;
                            }
                            void runAction(visit, () => checkInVisit(visit.id), `${visit.visitorName} giriş yaptı.`);
                        }}
                        onCheckOut={(visit) => setConfirm({ kind: "check-out", visit })}
                        onCancel={(visit) => setConfirm({ kind: "cancel", visit })}
                        onEdit={(visit) => setPanel({ mode: "edit", visit })}
                    />
                )}

                {tab === "inside" && staleCount > 0 && (
                    <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
                        Turuncu işaretli kayıtlar önceki günlerden kalmış. Ziyaretçi çıktıysa çıkışını verin.
                    </p>
                )}
            </section>

            {panel && options && (
                <SidePanel
                    label={panel.mode === "edit" ? "Ziyareti düzenle" : "Yeni ziyaretçi"}
                    onClose={() => setPanel(null)}
                >
                    <VisitForm
                        key={panel.mode === "edit" ? panel.visit.id : "create"}
                        mode="reception"
                        options={options}
                        hosts={hosts}
                        occupiedRooms={occupiedRooms}
                        editing={panel.mode === "edit" ? panel.visit : null}
                        defaultLocationId={locationId}
                        onCancel={() => setPanel(null)}
                        onSaved={async (visit, kind) => {
                            setPanel(null);
                            showToast({
                                kind: "success",
                                title:
                                    kind === "checked-in"
                                        ? `${visit.visitorName} giriş yaptı.`
                                        : kind === "expected"
                                            ? `${visit.visitorName} için ön kayıt yapıldı.`
                                            : "Kayıt güncellendi.",
                            });
                            if (kind === "checked-in") setTab("inside");
                            if (kind === "expected" && visit.expectedAt) {
                                // Ön kayıt hangi güne yapıldıysa o gün açılır
                                setDay(istanbulDate(visit.expectedAt));
                                setTab("expected");
                            }
                            await load();
                        }}
                    />
                </SidePanel>
            )}
        </div>
    );
}

function emptyText(tab: Exclude<Tab, "history">, label: string, isPastDay: boolean): string {
    if (tab === "inside") return "Şu an binada ziyaretçi yok.";
    if (tab === "left") return `${label} çıkış yapan ziyaretçi yok.`;
    return isPastDay ? `${label} gelmeyen ön kayıt yok.` : `${label} beklenen ziyaretçi yok.`;
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

/* ---------- Parçalar ---------- */

/** Gün seçici: oklarla bir gün ileri-geri, takvimden doğrudan gün, "Bugüne dön" */
function DayNav({ day, today, onChange }: { day: string; today: string; onChange: (day: string) => void }) {
    const label = dayLabel(day, today);
    const fullDate = new Intl.DateTimeFormat("tr-TR", {
        day: "numeric",
        month: "long",
        year: "numeric",
        weekday: "long",
        timeZone: "UTC",
    }).format(new Date(`${day}T00:00:00Z`));

    return (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2">
            <Button variant="ghost" size="icon-lg" onClick={() => onChange(addDays(day, -1))} aria-label="Önceki gün">
                <ChevronLeft aria-hidden />
            </Button>
            <label className="relative flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-secondary/60">
                <CalendarClock className="size-4 text-muted-foreground" aria-hidden />
                <span className="text-sm font-semibold">{fullDate}</span>
                <input
                    type="date"
                    value={day}
                    onChange={(e) => e.target.value && onChange(e.target.value)}
                    aria-label="Gün seç"
                    className="absolute inset-0 cursor-pointer opacity-0"
                />
            </label>
            <Button variant="ghost" size="icon-lg" onClick={() => onChange(addDays(day, 1))} aria-label="Sonraki gün">
                <ChevronRight aria-hidden />
            </Button>
            {["Bugün", "Yarın", "Dün"].includes(label) && (
                <span
                    className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-semibold",
                        day === today ? "bg-primary/10 text-primary" : "bg-secondary text-muted-foreground",
                    )}
                >
                    {label}
                </span>
            )}
            {day !== today && (
                <Button variant="outline" size="default" className="ml-auto" onClick={() => onChange(today)}>
                    Bugüne dön
                </Button>
            )}
        </div>
    );
}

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
            <span
                className={cn(
                    "text-xl font-semibold tabular-nums leading-tight",
                    warn && "text-orange-700 dark:text-orange-300",
                )}
            >
                {value}
            </span>
            <span className={cn("text-xs", highlight ? "opacity-80" : "text-muted-foreground")}>{note}</span>
        </div>
    );
}

function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    return (
        <label className="relative flex items-center">
            <span className="sr-only">Ziyaretçi ara</span>
            <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" aria-hidden />
            <input
                type="search"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder="Ad, firma veya ziyaret edilen"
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

function VisitTable({
    visits,
    tab,
    busyId,
    dayState = "today",
    onCheckIn,
    onCheckOut,
    onCancel,
    onEdit,
}: {
    visits: Visit[];
    tab: Tab;
    busyId: number | null;
    /** Beklenenler sekmesinde giriş yalnızca bugün verilir */
    dayState?: "today" | "past" | "future";
    onCheckIn?: (visit: Visit) => void;
    onCheckOut?: (visit: Visit) => void;
    onCancel?: (visit: Visit) => void;
    onEdit: (visit: Visit) => void;
}) {
    const timeHeader =
        tab === "expected"
            ? "Beklenen"
            : tab === "left"
                ? "Giriş – çıkış"
                : tab === "history"
                    ? "Tarih"
                    : "Giriş";

    return (
        <div className="max-h-[calc(100dvh-18rem)] min-h-64 overflow-auto">
            <table className="w-full min-w-[860px] border-collapse text-sm">
                <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                        <th className="sticky top-0 z-10 bg-card px-3 py-2 shadow-[inset_0_-1px_0_var(--color-border)] font-medium">{timeHeader}</th>
                        <th className="sticky top-0 z-10 bg-card px-3 py-2 shadow-[inset_0_-1px_0_var(--color-border)] font-medium">Ziyaretçi</th>
                        <th className="sticky top-0 z-10 bg-card px-3 py-2 shadow-[inset_0_-1px_0_var(--color-border)] font-medium">Ziyaret edilen</th>
                        <th className="sticky top-0 z-10 bg-card px-3 py-2 shadow-[inset_0_-1px_0_var(--color-border)] font-medium">Amaç</th>
                        <th className="sticky top-0 z-10 bg-card px-3 py-2 shadow-[inset_0_-1px_0_var(--color-border)] font-medium">Yer</th>
                        <th className="sticky top-0 z-10 bg-card px-3 py-2 shadow-[inset_0_-1px_0_var(--color-border)] font-medium">Kart</th>
                        <th className="sticky top-0 z-10 bg-card px-3 py-2 shadow-[inset_0_-1px_0_var(--color-border)] font-medium">{tab === "history" ? "Durum" : "Süre"}</th>
                        <th className="sticky top-0 z-10 bg-card px-3 py-2 shadow-[inset_0_-1px_0_var(--color-border)]">
                            <span className="sr-only">İşlemler</span>
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {visits.map((visit) => (
                        <tr
                            key={visit.id}
                            className={cn(
                                "border-b border-border/60 last:border-0",
                                visit.isStale && "bg-orange-500/[0.06]",
                            )}
                        >
                            <td className="px-3 py-1.5 align-middle font-medium tabular-nums">
                                <TimeCell visit={visit} tab={tab} />
                            </td>
                            <td className="px-3 py-1.5 align-middle">
                                <span className="font-medium">{visit.visitorName}</span>
                                {visit.company && (
                                    <span className="block text-xs text-muted-foreground">{visit.company}</span>
                                )}
                                <CompanionList visit={visit} className="mt-1.5" />
                            </td>
                            <td className="px-3 py-1.5 align-middle">
                                {personName(visit.host)}
                                {visit.host.team && (
                                    <span className="block text-xs text-muted-foreground">{visit.host.team}</span>
                                )}
                            </td>
                            <td className="px-3 py-1.5 align-middle">
                                <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium">
                                    {visit.purpose.name}
                                </span>
                            </td>
                            <td className="px-3 py-1.5 align-middle">
                                {visit.room?.name ?? <span className="text-muted-foreground">—</span>}
                            </td>
                            <td className="px-3 py-1.5 align-middle tabular-nums">
                                {visit.badgeNo ?? <span className="text-muted-foreground">—</span>}
                            </td>
                            <td className="px-3 py-1.5 align-middle text-muted-foreground tabular-nums">
                                {tab === "history" ? (
                                    <>
                                        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", VISIT_STATUS_STYLES[visit.status])}>
                                            {VISIT_STATUS_LABELS[visit.status]}
                                        </span>
                                        <AutoCheckoutBadge visit={visit} className="ml-1.5" />
                                    </>
                                ) : visit.status === "EXPECTED" && dayState === "past" ? (
                                    <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium">Gelmedi</span>
                                ) : visit.checkedInAt ? (
                                    visitDuration(visit.checkedInAt, visit.checkedOutAt ?? new Date())
                                ) : (
                                    "—"
                                )}
                            </td>
                            <td className="px-3 py-1.5 text-right align-middle whitespace-nowrap">
                                <div className="flex items-center justify-end gap-1.5">
                                    {visit.status === "EXPECTED" && tab === "expected" && dayState === "today" && onCheckIn && (
                                        <Button size="default" onClick={() => onCheckIn(visit)} disabled={busyId === visit.id}>
                                            <LogIn aria-hidden />
                                            Giriş ver
                                        </Button>
                                    )}
                                    {visit.status === "CHECKED_IN" && onCheckOut && (
                                        <Button
                                            variant="outline"
                                            size="default"
                                            onClick={() => onCheckOut(visit)}
                                            disabled={busyId === visit.id}
                                        >
                                            <LogOut aria-hidden />
                                            Çıkış ver
                                        </Button>
                                    )}
                                    {(visit.status === "EXPECTED" || visit.status === "CHECKED_IN") && (
                                        <Button
                                            variant="ghost"
                                            size="icon-lg"
                                            onClick={() => onEdit(visit)}
                                            aria-label={`${visit.visitorName} kaydını düzenle`}
                                        >
                                            <Pencil aria-hidden />
                                        </Button>
                                    )}
                                    {visit.status === "EXPECTED" && onCancel && (
                                        <Button
                                            variant="ghost"
                                            size="default"
                                            onClick={() => onCancel(visit)}
                                            className="text-destructive"
                                        >
                                            İptal
                                        </Button>
                                    )}
                                </div>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function TimeCell({ visit, tab }: { visit: Visit; tab: Tab }) {
    if (tab === "expected") {
        return <>{visit.expectedAt ? visitTime(visit.expectedAt) : "—"}</>;
    }
    if (tab === "left") {
        return (
            <>
                {visit.checkedInAt ? visitTime(visit.checkedInAt) : "—"}–
                {visit.checkedOutAt ? visitTime(visit.checkedOutAt) : ""}
                <AutoCheckoutBadge visit={visit} className="ml-1.5" />
            </>
        );
    }
    const at = visit.checkedInAt ?? visit.expectedAt ?? visit.createdAt;
    return (
        <>
            {visitDateTime(at)}
            {visit.isStale && (
                <span className="block text-[11px] font-semibold text-orange-700 dark:text-orange-300">
                    Çıkış verilmedi
                </span>
            )}
        </>
    );
}

/* ---------- Geçmiş ---------- */

function HistoryView({ onEdit }: { onEdit: (visit: Visit) => void }) {
    const today = todayInIstanbul();
    const [from, setFrom] = useState(addDays(today, -30));
    const [to, setTo] = useState(today);
    const [query, setQuery] = useState("");
    const [list, setList] = useState<Visit[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        const timer = window.setTimeout(() => {
            fetchVisitHistory({ from, to, q: query })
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
    }, [from, to, query]);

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
                <VisitTable visits={list} tab="history" busyId={null} onEdit={onEdit} />
            )}
        </div>
    );
}