"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCheck, CircleAlert, History, PhoneMissed } from "lucide-react";

import { CallbackDialog, CallbackInfo, OutcomeBadge } from "@/app/(dashboard)/_components/calls/call-parts";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
    CALLS_CHANGED_EVENT,
    callerTitle,
    fetchMyCalls,
    markMyCallsSeen,
    telHref,
    type SwitchboardCall,
} from "@/lib/calls";
import { visitDateTime } from "@/lib/visitors";
import { formatPhone } from "@/lib/phone";

/**
 * Aramalarım (çalışan). Resepsiyonun kendisine aktardığı aramalar.
 * Ulaşılamadığında bırakılan mesajlar en üstte "geri dönmen bekleniyor"
 * olarak durur; geri dönünce "Geri döndüm" ile kapatılır. Altında son 90 gün.
 */
export function MyCallsScreen() {
    const [calls, setCalls] = useState<SwitchboardCall[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [callbackTarget, setCallbackTarget] = useState<SwitchboardCall | null>(null);
    const { toasts, showToast, dismissToast } = useToasts();

    const load = useCallback(async () => {
        try {
            const result = await fetchMyCalls();
            setCalls(result.calls);
            setError(null);
            if (result.unseenCount > 0) await markMyCallsSeen();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Aramalar yüklenemedi.");
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        const timer = window.setInterval(() => void load(), 60_000);
        const reload = () => void load();
        window.addEventListener(CALLS_CHANGED_EVENT, reload);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener(CALLS_CHANGED_EVENT, reload);
        };
    }, [load]);

    const { pending, past } = useMemo(() => {
        const list = calls ?? [];
        return {
            pending: list.filter((c) => c.isCallbackPending).sort((a, b) => a.calledAt.localeCompare(b.calledAt)),
            past: list.filter((c) => !c.isCallbackPending),
        };
    }, [calls]);

    return (
        <div className="compact-scale flex flex-col gap-3">
            <Toaster toasts={toasts} onDismiss={dismissToast} />
            <CallbackDialog
                call={callbackTarget}
                onClose={() => setCallbackTarget(null)}
                onDone={() => {
                    setCallbackTarget(null);
                    showToast({ kind: "success", title: "Geri döndün olarak işaretlendi." });
                    void load();
                }}
                onError={(message) => {
                    setCallbackTarget(null);
                    showToast({ kind: "error", title: message });
                    void load();
                }}
            />

            <header className="flex flex-col gap-0.5 rounded-2xl border border-border bg-card px-4 py-2.5">
                <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Aramalarım</h1>
                <p className="text-sm text-muted-foreground">
                    Santralden sana aktarılan aramalar. Ulaşılamadığında bırakılan mesajlar için menüde bildirim yanar.
                </p>
            </header>

            {error && (
                <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {error}
                </p>
            )}

            {pending.length > 0 && (
                <section aria-label="Geri dönmen gereken aramalar" className="flex flex-col gap-2">
                    {pending.map((call) => (
                        <div
                            key={call.id}
                            className="flex flex-wrap items-center gap-3 rounded-xl bg-sidebar px-4 py-2.5 text-sidebar-foreground"
                        >
                            <PhoneMissed className="size-5 shrink-0 opacity-80" aria-hidden />
                            <div className="flex min-w-[220px] flex-1 flex-col">
                                <span className="text-xs font-semibold tracking-wide uppercase opacity-80">
                                    Seni aradı, geri dönmen bekleniyor
                                </span>
                                <span className="text-sm font-semibold">
                                    {callerTitle(call)}
                                    {call.callerPhone && (call.callerName || call.companyName) && (
                                        <a href={telHref(call.callerPhone)} className="font-normal underline-offset-2 opacity-90 hover:underline">
                                            {" "}
                                            · {formatPhone(call.callerPhone)}
                                        </a>
                                    )}
                                </span>
                                <span className="text-xs opacity-80">
                                    {visitDateTime(call.calledAt)}
                                    {call.note && <> · {call.note}</>}
                                </span>
                            </div>
                            <Button size="default" variant="secondary" onClick={() => setCallbackTarget(call)}>
                                <CheckCheck aria-hidden />
                                Geri döndüm
                            </Button>
                        </div>
                    ))}
                </section>
            )}

            <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 sm:p-4">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <History className="size-4 text-muted-foreground" aria-hidden />
                    Sana aktarılan aramalar
                    <span className="text-xs font-normal text-muted-foreground">son 90 gün</span>
                </h2>
                {calls === null ? (
                    <p className="text-sm text-muted-foreground">Yükleniyor...</p>
                ) : past.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                        {pending.length > 0 ? "Başka kayıt yok." : "Henüz sana aktarılan arama yok."}
                    </p>
                ) : (
                    <div className="relative max-h-[60vh] overflow-auto">
                        <table className="w-full min-w-[680px] border-collapse text-sm">
                            <thead>
                                <tr className="text-left text-xs text-muted-foreground">
                                    {["Tarih", "Nereden / kim", "Telefon", "Sonuç", "Not"].map((label) => (
                                        <th
                                            key={label}
                                            className="sticky top-0 z-10 bg-card py-1.5 pr-3 font-medium shadow-[inset_0_-1px_0_var(--color-border)]"
                                        >
                                            {label}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {past.map((call) => (
                                    <tr key={call.id} className="border-b border-border/60 last:border-0">
                                        <td className="py-1.5 pr-3 align-top whitespace-nowrap tabular-nums">
                                            {visitDateTime(call.calledAt)}
                                        </td>
                                        <td className="py-1.5 pr-3 align-top">
                                            <span className="font-medium">{call.companyName ?? call.callerName ?? "—"}</span>
                                            {call.companyName && call.callerName && (
                                                <span className="block text-xs text-muted-foreground">{call.callerName}</span>
                                            )}
                                        </td>
                                        <td className="py-1.5 pr-3 align-top whitespace-nowrap tabular-nums">
                                            {call.callerPhone ? (
                                                <a href={telHref(call.callerPhone)} className="hover:underline">
                                                    {formatPhone(call.callerPhone)}
                                                </a>
                                            ) : (
                                                "—"
                                            )}
                                        </td>
                                        <td className="py-1.5 pr-3 align-top">
                                            <OutcomeBadge call={call} />
                                            <CallbackInfo call={call} />
                                        </td>
                                        <td className="py-1.5 align-top text-[13px] whitespace-pre-line">{call.note ?? "—"}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </div>
    );
}