"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    CheckCheck,
    CircleAlert,
    FileSpreadsheet,
    History,
    MailCheck,
    PhoneIncoming,
    PhoneMissed,
    Phone,
    Plus,
    Pencil,
    Search,
    Trash2,
    X,
} from "lucide-react";

import { CallForm } from "@/app/(dashboard)/_components/calls/call-form";
import { CallbackDialog, OutcomeBadge } from "@/app/(dashboard)/_components/calls/call-parts";
import { downloadCallsExcel } from "@/app/(dashboard)/_components/calls/calls-excel";
import { CallDailyReports } from "@/app/(dashboard)/_components/calls/call-evening-reports";
import { CallWeekStrip } from "@/app/(dashboard)/_components/calls/week-strip";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { SidePanel } from "@/components/side-panel";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { todayInIstanbul } from "@/lib/assignments";
import {
    CALLS_CHANGED_EVENT,
    callerTitle,
    deleteCall,
    fetchCallEmployees,
    fetchCallHistory,
    fetchDayCalls,
    isCallEditable,
    personName,
    telHref,
    type CallEmployee,
    type CallOutcome,
    type SwitchboardCall,
} from "@/lib/calls";
import { addDays } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import { dayLabel, istanbulDate, visitDateTime, visitTime } from "@/lib/visitors";
import { formatPhone } from "@/lib/phone";

type Tab = "day" | "history" | "reports";

type Panel = { mode: "create" } | { mode: "edit"; call: SwitchboardCall };

/**
 * Gelen Aramalar (İletişim Merkezi, resepsiyon). Gelen dış aramalar kaydedilir: nereden aradı,
 * kim aradı (telefonuyla), kime aktarıldı, sonuç ve görüşme notu. Ulaşılamayan
 * kişiye düşen aramalar "Geri dönüş bekleyenler" kutusunda geri dönülene kadar
 * durur. Günün listesi hafta şeridiyle, tarih aralıklı geçmiş ayrı sekmede.
 */
export function IncomingCallsScreen() {
    const [tab, setTab] = useState<Tab>("day");
    const [employees, setEmployees] = useState<CallEmployee[]>([]);
    const [calls, setCalls] = useState<SwitchboardCall[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [panel, setPanel] = useState<Panel | null>(null);
    const [callbackTarget, setCallbackTarget] = useState<SwitchboardCall | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<SwitchboardCall | null>(null);
    const [today, setToday] = useState(todayInIstanbul);
    const [day, setDay] = useState(today);
    const [reloadKey, setReloadKey] = useState(0);
    const todayRef = useRef(today);

    const { toasts, showToast, dismissToast } = useToasts();

    const load = useCallback(async () => {
        try {
            setCalls(await fetchDayCalls(day));
            setError(null);
            setReloadKey((k) => k + 1);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Aramalar yüklenemedi.");
        }
    }, [day]);

    // Akşam bildirimi / e-postadaki bağlantı: ?sekme=raporlar
    useEffect(() => {
        if (new URLSearchParams(window.location.search).get("sekme") === "raporlar") {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setTab("reports");
        }
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchCallEmployees()
            .then((list) => {
                if (!cancelled) setEmployees(list);
            })
            .catch((err) => {
                if (!cancelled) setError(err instanceof Error ? err.message : "Çalışan listesi yüklenemedi.");
            });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        const reload = () => void load();
        window.addEventListener(CALLS_CHANGED_EVENT, reload);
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
            window.removeEventListener(CALLS_CHANGED_EVENT, reload);
            window.clearInterval(timer);
        };
    }, [load]);

    const { dayCalls, pending } = useMemo(() => {
        const list = calls ?? [];
        return {
            dayCalls: list.filter((c) => istanbulDate(c.calledAt) === day),
            // En eski bekleyen önce
            pending: list.filter((c) => c.isCallbackPending).sort((a, b) => a.calledAt.localeCompare(b.calledAt)),
        };
    }, [calls, day]);

    const shown = useMemo(() => {
        const q = search.trim().toLocaleLowerCase("tr-TR");
        return q ? dayCalls.filter((c) => searchText(c).includes(q)) : dayCalls;
    }, [dayCalls, search]);

    const summary = useMemo(() => {
        const callback = dayCalls.filter((c) => c.outcome === "CALLBACK").length;
        return { total: dayCalls.length, connected: dayCalls.length - callback, callback };
    }, [dayCalls]);

    const label = dayLabel(day, today);

    async function confirmDelete() {
        const target = deleteTarget;
        setDeleteTarget(null);
        if (!target) return;
        try {
            await deleteCall(target.id);
            showToast({ kind: "success", title: "Arama kaydı silindi." });
        } catch (err) {
            showToast({ kind: "error", title: err instanceof Error ? err.message : "Silinemedi." });
        }
        void load();
    }

    return (
        <div className="compact-scale flex flex-col gap-3">
            <Toaster toasts={toasts} onDismiss={dismissToast} />

            <CallbackDialog
                call={callbackTarget}
                onClose={() => setCallbackTarget(null)}
                onDone={() => {
                    setCallbackTarget(null);
                    showToast({ kind: "success", title: "Geri dönüldü olarak işaretlendi." });
                    void load();
                }}
                onError={(message) => {
                    setCallbackTarget(null);
                    showToast({ kind: "error", title: message });
                    void load();
                }}
            />

            <ConfirmDialog
                open={deleteTarget !== null}
                title="Arama kaydı silinsin mi?"
                description={
                    deleteTarget
                        ? `${callerTitle(deleteTarget)} (${visitDateTime(deleteTarget.calledAt)}) kaydı silinecek. Yanlış girilen kayıtlar için kullanın.`
                        : ""
                }
                confirmLabel="Sil"
                destructive
                onConfirm={() => void confirmDelete()}
                onCancel={() => setDeleteTarget(null)}
            />

            <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-2.5">
                <div className="flex flex-col gap-0.5">
                    <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Gelen Aramalar</h1>
                    <p className="text-sm text-muted-foreground">
                        Santrale gelen dış aramaları kaydet: nereden, kim aradı, kime aktarıldı ve görüşme notu.
                    </p>
                </div>
                <Button size="default" onClick={() => setPanel({ mode: "create" })}>
                    <Plus aria-hidden />
                    Yeni arama
                    <Phone aria-hidden />
                </Button>
            </header>

            {error && (
                <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {error}
                </p>
            )}

            {pending.length > 0 && (
                <PendingCallbacks
                    calls={pending}
                    onCallback={setCallbackTarget}
                    onEdit={(call) => setPanel({ mode: "edit", call })}
                />
            )}

            {tab === "day" && (
                <CallWeekStrip day={day} today={today} reloadKey={reloadKey} onChange={setDay} />
            )}

            <section className="flex flex-col rounded-2xl border border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
                    <div role="tablist" aria-label="Gelen aramalar" className="flex flex-wrap gap-1 rounded-lg bg-secondary/60 p-1">
                        {(
                            [
                                { value: "day", label: `${label} gelen aramalar`, icon: PhoneIncoming, count: dayCalls.length },
                                { value: "history", label: "Geçmiş", icon: History },
                                { value: "reports", label: "Akşam raporları", icon: MailCheck },
                            ] as const
                        ).map((item) => (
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
                                {"count" in item && item.count > 0 && (
                                    <span className="rounded-full bg-sky-500/15 px-1.5 text-[11px] font-semibold text-sky-700 tabular-nums dark:text-sky-300">
                                        {item.count}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                    {tab === "day" && (
                        <div className="flex flex-wrap items-center gap-2">
                            <SearchBox value={search} onChange={setSearch} />
                            <Button
                                variant="outline"
                                size="default"
                                disabled={dayCalls.length === 0}
                                onClick={() => void downloadCallsExcel(dayCalls, `Gelen aramalar ${day}`)}
                            >
                                <FileSpreadsheet aria-hidden />
                                Excel
                            </Button>
                        </div>
                    )}
                </div>

                {tab === "reports" ? (
                    <CallDailyReports />
                ) : tab === "history" ? (
                    <HistoryView
                        employees={employees}
                        onEdit={(call) => setPanel({ mode: "edit", call })}
                        onCallback={setCallbackTarget}
                    />
                ) : calls === null ? (
                    <p className="px-4 py-6 text-sm text-muted-foreground">Yükleniyor...</p>
                ) : (
                    <>
                        {dayCalls.length > 0 && (
                            <div className="flex flex-wrap gap-x-4 gap-y-1 border-b border-border px-3 py-2 text-xs text-muted-foreground">
                                <span>
                                    Toplam <b className="text-foreground tabular-nums">{summary.total}</b>
                                </span>
                                <span>
                                    Aktarıldı <b className="text-foreground tabular-nums">{summary.connected}</b>
                                </span>
                                <span>
                                    Geri aranacak <b className="text-foreground tabular-nums">{summary.callback}</b>
                                </span>
                            </div>
                        )}
                        {shown.length === 0 ? (
                            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                                <p className="text-sm text-muted-foreground">
                                    {search ? "Aramaya uyan kayıt yok." : `${label} kaydedilmiş arama yok.`}
                                </p>
                                {!search && day === today && (
                                    <Button variant="outline" size="default" onClick={() => setPanel({ mode: "create" })}>
                                        <Plus aria-hidden />
                                        İlk aramayı kaydet
                                        <Phone aria-hidden />
                                    </Button>
                                )}
                            </div>
                        ) : (
                            <CallsTable
                                calls={shown}
                                showDate={false}
                                onEdit={(call) => setPanel({ mode: "edit", call })}
                                onDelete={setDeleteTarget}
                                onCallback={setCallbackTarget}
                            />
                        )}
                    </>
                )}
            </section>

            {panel && (
                <SidePanel compact label={panel.mode === "edit" ? "Aramayı düzenle" : "Yeni arama"} onClose={() => setPanel(null)}>
                    <CallForm
                        key={panel.mode === "edit" ? panel.call.id : "create"}
                        employees={employees}
                        editing={panel.mode === "edit" ? panel.call : null}
                        onCancel={() => setPanel(null)}
                        onSaved={async (call, kind) => {
                            setPanel(null);
                            showToast({
                                kind: "success",
                                title:
                                    kind === "updated"
                                        ? "Arama kaydı güncellendi."
                                        : call.outcome === "CALLBACK"
                                            ? call.employee
                                                ? `Arama kaydedildi. ${personName(call.employee)} menüsünde geri dönüş bildirimi görecek.`
                                                : "Arama kaydedildi. Geri aranana kadar listenin üstünde bekleyecek."
                                            : "Arama kaydedildi.",
                            });
                            if (kind === "created") {
                                setTab("day");
                                setDay(istanbulDate(call.calledAt));
                            }
                            await load();
                        }}
                    />
                </SidePanel>
            )}
        </div>
    );
}

/** Geri dönüldüyse rozetin üzerine gelince: "Geri dönüldü: 08.12 14:05 · Onur Başkurt · not" */
function callbackTitle(call: SwitchboardCall): string | undefined {
    if (!call.callbackAt) return undefined;
    return [
        `Geri dönüldü: ${visitDateTime(call.callbackAt)}`,
        call.callbackBy ? personName(call.callbackBy) : null,
        call.callbackNote,
    ]
        .filter(Boolean)
        .join(" · ");
}

function searchText(c: SwitchboardCall): string {
    return [c.companyName, c.callerName, c.callerPhone, c.note, c.employee ? personName(c.employee) : null]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("tr-TR");
}

/* ---------- Parçalar ---------- */

function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    return (
        <label className="relative flex items-center">
            <span className="sr-only">Arama kaydı ara</span>
            <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" aria-hidden />
            <input
                type="search"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder="Firma, kişi, telefon veya not"
                className="h-8 w-64 max-w-full md:w-72 rounded-lg border border-input bg-background pr-8 pl-8 text-sm placeholder:text-subtle"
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

/** Günden bağımsız: ulaşılamayan kişiye düşmüş, henüz geri dönülmemiş aramalar */
function PendingCallbacks({
    calls,
    onCallback,
    onEdit,
}: {
    calls: SwitchboardCall[];
    onCallback: (call: SwitchboardCall) => void;
    onEdit: (call: SwitchboardCall) => void;
}) {
    return (
        <section
            aria-label="Geri dönüş bekleyen aramalar"
            className="flex flex-col gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/[0.06] p-3"
        >
            <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
                <PhoneMissed className="size-4" aria-hidden />
                Geri dönüş bekleyen aramalar
                <span className="rounded-full bg-amber-500/20 px-1.5 text-[11px] tabular-nums">{calls.length}</span>
            </h2>
            <ul className="flex flex-col gap-1.5">
                {calls.map((call) => (
                    <li
                        key={call.id}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card px-3 py-2 text-sm"
                    >
                        <span className="w-28 shrink-0 text-xs text-muted-foreground tabular-nums">
                            {visitDateTime(call.calledAt)}
                        </span>
                        <div className="flex min-w-[200px] flex-1 flex-col">
                            <span className="font-medium">{callerTitle(call)}</span>
                            <span className="text-xs text-muted-foreground">
                                {[call.callerName || call.companyName ? formatPhone(call.callerPhone) : null, call.note]
                                    .filter(Boolean)
                                    .join(" · ") || "Not yok"}
                            </span>
                        </div>
                        <span className="text-xs">
                            <span className="text-muted-foreground">Arayacak: </span>
                            <span className="font-medium">{call.employee ? personName(call.employee) : "Resepsiyon"}</span>
                            {call.isUnseen && call.employee && (
                                <span className="block text-[11px] text-muted-foreground">Henüz görmedi</span>
                            )}
                        </span>
                        <div className="ml-auto flex items-center gap-1">
                            <Button size="default" variant="outline" onClick={() => onCallback(call)}>
                                <CheckCheck aria-hidden />
                                Geri dönüldü
                            </Button>
                            {isCallEditable(call) && (
                                <Button variant="ghost" size="icon-lg" onClick={() => onEdit(call)} aria-label="Kaydı düzenle">
                                    <Pencil aria-hidden />
                                </Button>
                            )}
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}

const th = "sticky top-0 z-10 bg-card px-3 py-1.5 font-medium whitespace-nowrap shadow-[inset_0_-1px_0_var(--color-border)]";
const td = "px-3 py-1 align-middle text-[13px]";
const scrollBox = "relative max-h-[calc(100dvh-18rem)] min-h-64 overflow-auto";

function CallsTable({
    calls,
    showDate,
    onEdit,
    onDelete,
    onCallback,
}: {
    calls: SwitchboardCall[];
    showDate: boolean;
    onEdit: (call: SwitchboardCall) => void;
    onDelete?: (call: SwitchboardCall) => void;
    onCallback: (call: SwitchboardCall) => void;
}) {
    return (
        <div className={scrollBox}>
            <table className="w-full min-w-[960px] border-collapse text-sm">
                <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                        <th className={cn(th, "w-24")}>{showDate ? "Tarih" : "Saat"}</th>
                        <th className={th}>Nereden / kim aradı</th>
                        <th className={th}>Telefon</th>
                        <th className={th}>Kime aktarıldı</th>
                        <th className={th}>Sonuç</th>
                        <th className={cn(th, "w-[28%]")}>Görüşme notu</th>
                        <th className={th}>
                            <span className="sr-only">İşlemler</span>
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {calls.map((call) => (
                        <tr
                            key={call.id}
                            className={cn(
                                "border-b border-border/60 last:border-0",
                                call.isCallbackPending && "bg-amber-500/[0.05]",
                            )}
                        >
                            <td className={cn(td, "font-medium tabular-nums")}>
                                {showDate ? visitDateTime(call.calledAt) : visitTime(call.calledAt)}
                            </td>
                            <td className={td}>
                                {/* Tek satır: "Firma · Kişi" */}
                                <span className="font-medium">{call.companyName ?? call.callerName ?? "—"}</span>
                                {call.companyName && call.callerName && (
                                    <span className="text-muted-foreground"> · {call.callerName}</span>
                                )}
                            </td>
                            <td className={cn(td, "tabular-nums whitespace-nowrap")}>
                                {call.callerPhone ? (
                                    <a href={telHref(call.callerPhone)} className="hover:underline">
                                        {formatPhone(call.callerPhone)}
                                    </a>
                                ) : (
                                    <span className="text-muted-foreground">—</span>
                                )}
                            </td>
                            <td className={td}>
                                {call.employee ? (
                                    // Ekip, üzerine gelince görünür
                                    <span className="whitespace-nowrap" title={call.employee.team ?? undefined}>
                                        {personName(call.employee)}
                                    </span>
                                ) : (
                                    <span className="text-muted-foreground">—</span>
                                )}
                            </td>
                            <td className={td}>
                                {/* Geri dönüş bilgisi (kim, ne zaman, not) üzerine gelince görünür */}
                                <span title={callbackTitle(call)}>
                                    <OutcomeBadge call={call} />
                                </span>
                            </td>
                            <td className={td}>
                                {/* Uzun not tek satırda kısalır, tamamı üzerine gelince görünür */}
                                {call.note ? (
                                    <span className="line-clamp-1" title={call.note}>
                                        {call.note}
                                    </span>
                                ) : (
                                    <span className="text-muted-foreground">—</span>
                                )}
                            </td>
                            <td className={cn(td, "text-right whitespace-nowrap")}>
                                <div className="flex items-center justify-end gap-1">
                                    {call.isCallbackPending && (
                                        <Button variant="outline" size="sm" onClick={() => onCallback(call)}>
                                            <CheckCheck aria-hidden />
                                            Geri dönüldü
                                        </Button>
                                    )}
                                    {isCallEditable(call) && (
                                        <Button variant="ghost" size="icon-sm" onClick={() => onEdit(call)} aria-label="Kaydı düzenle">
                                            <Pencil aria-hidden />
                                        </Button>
                                    )}
                                    {onDelete && (
                                        <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            className="text-muted-foreground hover:text-destructive"
                                            onClick={() => onDelete(call)}
                                            aria-label="Kaydı sil"
                                        >
                                            <Trash2 aria-hidden />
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

/* ---------- Geçmiş ---------- */

function HistoryView({
    employees,
    onEdit,
    onCallback,
}: {
    employees: CallEmployee[];
    onEdit: (call: SwitchboardCall) => void;
    onCallback: (call: SwitchboardCall) => void;
}) {
    const today = todayInIstanbul();
    const [from, setFrom] = useState(addDays(today, -30));
    const [to, setTo] = useState(today);
    const [outcome, setOutcome] = useState<CallOutcome | "">("");
    const [employeeId, setEmployeeId] = useState<number | "">("");
    const [query, setQuery] = useState("");
    const [list, setList] = useState<SwitchboardCall[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [eventKey, setEventKey] = useState(0);

    useEffect(() => {
        const reload = () => setEventKey((k) => k + 1);
        window.addEventListener(CALLS_CHANGED_EVENT, reload);
        return () => window.removeEventListener(CALLS_CHANGED_EVENT, reload);
    }, []);

    useEffect(() => {
        let cancelled = false;
        const timer = window.setTimeout(() => {
            fetchCallHistory({
                from,
                to,
                q: query,
                outcome: outcome || undefined,
                employeeId: employeeId || undefined,
            })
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
    }, [from, to, query, outcome, employeeId, eventKey]);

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
                    Sonuç
                    <select value={outcome} onChange={(e) => setOutcome(e.target.value as CallOutcome | "")} className={inputClass}>
                        <option value="">Hepsi</option>
                        <option value="CONNECTED">Aktarıldı</option>
                        <option value="CALLBACK">Geri aranacak</option>
                    </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    Kişi
                    <select
                        value={employeeId}
                        onChange={(e) => setEmployeeId(e.target.value ? Number(e.target.value) : "")}
                        className={cn(inputClass, "max-w-52")}
                    >
                        <option value="">Herkes</option>
                        {employees.map((person) => (
                            <option key={person.id} value={person.id}>
                                {personName(person)}
                            </option>
                        ))}
                    </select>
                </label>
                <SearchBox value={query} onChange={setQuery} />
                <div className="ml-auto flex items-center gap-2">
                    {list && <span className="text-xs text-muted-foreground">{list.length} kayıt</span>}
                    <Button
                        variant="outline"
                        size="default"
                        disabled={!list || list.length === 0}
                        onClick={() => list && void downloadCallsExcel(list, `Gelen aramalar ${from} - ${to}`)}
                    >
                        <FileSpreadsheet aria-hidden />
                        Excel
                    </Button>
                </div>
            </div>
            {error ? (
                <p className="px-4 py-6 text-sm text-destructive">{error}</p>
            ) : list === null ? (
                <p className="px-4 py-6 text-sm text-muted-foreground">Yükleniyor...</p>
            ) : list.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-muted-foreground">Bu aralıkta kayıt yok.</p>
            ) : (
                <CallsTable calls={list} showDate onEdit={onEdit} onCallback={onCallback} />
            )}
        </div>
    );
}