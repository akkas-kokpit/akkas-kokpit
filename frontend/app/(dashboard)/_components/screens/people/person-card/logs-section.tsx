"use client";

import { useEffect, useState } from "react";
import { History, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
    fetchSensitiveLogs,
    SENSITIVE_ACTION_LABELS,
    SENSITIVE_FIELD_LABELS,
    type SensitiveLog,
} from "@/lib/personnel";
import { formatDateTime } from "../person-card-ui";

const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;

/* ---------------------------- Erişim kaydı ------------------------- */

/** Evrak kayıtlarında "görüntüledi / güncelledi" yerine */
const DOCUMENT_ACTION_LABELS: Record<SensitiveLog["action"], string> = {
    VIEW: "açtı",
    UPDATE: "yükledi",
    CLEAR: "sildi",
    EXPORT: "dışa aktardı",
};

export function LogsSection({
    userId,
    defaultOpen = false,
}: {
    userId: number;
    defaultOpen?: boolean;
}) {
    const [open, setOpen] = useState(defaultOpen);
    const [logs, setLogs] = useState<SensitiveLog[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    async function load() {
        setError(null);
        try {
            setLogs(await fetchSensitiveLogs(userId));
        } catch (err) {
            setError(errMsg(err, "Kayıtlar yüklenemedi."));
        }
    }

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (defaultOpen) void load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <section id="pc-logs" className="scroll-mt-4 rounded-xl border border-border bg-card">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => {
                    const next = !open;
                    setOpen(next);
                    if (next) void load(); // her açılışta güncel liste
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left"
            >
                <span className="flex items-center gap-2">
                    <History className="size-4 text-subtle" aria-hidden />
                    <span className="flex flex-col">
                        <span className="text-sm font-semibold">Hassas bilgi erişim kaydı</span>
                        <span className="text-xs text-muted-foreground">
                            TC, IBAN, Gmail/Outlook şifreleri ve evraklar: kim, ne zaman görüntüledi veya değiştirdi
                        </span>
                    </span>
                </span>
                <span className="text-xs text-muted-foreground">{open ? "Gizle" : "Göster"}</span>
            </button>

            {open && (
                <div className="border-t border-secondary px-4 py-3">
                    {error ? (
                        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
                    ) : logs === null ? (
                        <p className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Loader2 className="size-4 animate-spin" aria-hidden /> Yükleniyor...
                        </p>
                    ) : logs.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Henüz kayıt yok.</p>
                    ) : (
                        <ol className="flex max-h-72 flex-col gap-1.5 overflow-y-auto text-[13px]">
                            {logs.map((l) => (
                                <li key={l.id} className="flex flex-wrap items-baseline gap-x-2">
                                    <span className="w-[120px] shrink-0 tabular-nums text-subtle">
                                        {formatDateTime(l.createdAt)}
                                    </span>
                                    <span>
                                        <span className="font-medium">{l.actor.fullName}</span>{" "}
                                        <span className="text-muted-foreground">
                                            {l.field === "DOCUMENT"
                                                ? "bir evrakı"
                                                : `${SENSITIVE_FIELD_LABELS[l.field]} bilgisini`}
                                        </span>{" "}
                                        <span
                                            className={cn(
                                                l.action === "VIEW" && "text-foreground",
                                                l.action === "UPDATE" && "text-amber-700 dark:text-amber-400",
                                                l.action === "CLEAR" && "text-red-600 dark:text-red-400",
                                            )}
                                        >
                                            {l.field === "DOCUMENT"
                                                ? DOCUMENT_ACTION_LABELS[l.action]
                                                : SENSITIVE_ACTION_LABELS[l.action]}
                                        </span>
                                    </span>
                                </li>
                            ))}
                        </ol>
                    )}
                </div>
            )}
        </section>
    );
}
