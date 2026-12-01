"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Loader2, LogOut, ShieldCheck, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { logout } from "@/lib/auth";
import {
    acknowledgeDisclosure,
    fetchMyDisclosure,
    type DisclosureStatus,
} from "@/lib/disclosure";

/* ------------------------------------------------------------------ */
/* Girişte: okunmamış sürüm varsa kapatılamayan pencere                 */
/* ------------------------------------------------------------------ */

/**
 * Panelin her sayfasında çalışır. Kişi güncel aydınlatma metnini okumadıysa
 * pencere açılır; "Okudum ve anladım" demeden kapanmaz.
 * Metin yüklenemezse kişi engellenmez (bir sonraki girişte tekrar sorulur).
 */
export function DisclosureGate() {
    const [status, setStatus] = useState<DisclosureStatus | null>(null);

    useEffect(() => {
        let cancelled = false;
        fetchMyDisclosure()
            .then((next) => {
                if (!cancelled) setStatus(next);
            })
            .catch(() => {
                /* yüklenemezse engelleme yok */
            });
        return () => {
            cancelled = true;
        };
    }, []);

    if (!status || status.acknowledgedAt) return null;

    return <DisclosureDialog status={status} onChange={setStatus} />;
}

/* ------------------------------------------------------------------ */
/* Profilim: metni tekrar açma ve okunma tarihi                         */
/* ------------------------------------------------------------------ */

export function DisclosureCard() {
    const [status, setStatus] = useState<DisclosureStatus | null>(null);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        let cancelled = false;
        fetchMyDisclosure()
            .then((next) => {
                if (!cancelled) setStatus(next);
            })
            .catch(() => { });
        return () => {
            cancelled = true;
        };
    }, []);

    if (!status) return null;

    return (
        <div className="rounded-2xl border border-border bg-card p-4 text-[13px]">
            <p className="mb-1 flex items-center gap-2 font-semibold text-foreground">
                <ShieldCheck className="size-4 text-subtle" aria-hidden />
                Aydınlatma metni
            </p>
            <p className="mb-3 text-muted-foreground">
                {status.acknowledgedAt
                    ? `${formatDateTime(status.acknowledgedAt)} tarihinde okudun.`
                    : "Henüz okumadın."}
            </p>
            <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setOpen(true)}>
                <FileText className="size-3.5" aria-hidden />
                Metni aç
            </Button>
            {open && (
                <DisclosureDialog
                    status={status}
                    onChange={setStatus}
                    onClose={() => setOpen(false)}
                />
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Pencere                                                              */
/* ------------------------------------------------------------------ */

/**
 * onClose verilirse pencere kapatılabilir (Profilim'den açıldığında).
 * Verilmezse kişi okuduğunu belirtmeden kapanmaz (girişte).
 */
function DisclosureDialog({
    status,
    onChange,
    onClose,
}: {
    status: DisclosureStatus;
    onChange: (status: DisclosureStatus) => void;
    onClose?: () => void;
}) {
    const { disclosure, acknowledgedAt } = status;
    const scrollRef = useRef<HTMLDivElement>(null);
    const [reachedEnd, setReachedEnd] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    /** Metin sonuna kadar kaydırıldı mı (kısa metinde hemen evet) */
    const checkEnd = useCallback(() => {
        const el = scrollRef.current;
        if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 8) setReachedEnd(true);
    }, []);

    useEffect(() => {
        const frame = requestAnimationFrame(checkEnd);
        return () => cancelAnimationFrame(frame);
    }, [checkEnd, disclosure.version]);

    // Pencere açıkken arkadaki sayfa kaymasın; Profilim'den açıldıysa Esc kapatır
    useEffect(() => {
        const previous = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape" && onClose) onClose();
        }
        window.addEventListener("keydown", onKey);
        return () => {
            document.body.style.overflow = previous;
            window.removeEventListener("keydown", onKey);
        };
    }, [onClose]);

    async function acknowledge() {
        setSaving(true);
        setError(null);
        try {
            onChange(await acknowledgeDisclosure(disclosure.version));
            onClose?.();
        } catch (err) {
            if (err instanceof ApiError && err.code === "DISCLOSURE_VERSION_CHANGED") {
                // Bu arada metin güncellendi: yenisini göster, baştan okunsun
                try {
                    onChange(await fetchMyDisclosure());
                    setReachedEnd(false);
                    scrollRef.current?.scrollTo({ top: 0 });
                } catch {
                    /* aşağıdaki mesaj yeterli */
                }
            }
            setError(err instanceof Error && err.message ? err.message : "Kaydedilemedi. Tekrar dene.");
        } finally {
            setSaving(false);
        }
    }

    async function signOut() {
        await logout();
        window.location.replace("/login");
    }

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="disclosure-title"
            className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-6"
        >
            <div
                aria-hidden
                className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
                onClick={onClose}
            />
            <div className="relative flex max-h-[min(720px,calc(100vh-24px))] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl">
                <header className="flex items-start gap-3 border-b border-border px-5 py-4">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-sidebar-primary">
                        <ShieldCheck className="size-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                        <h2 id="disclosure-title" className="text-[15px] font-semibold leading-snug">
                            {disclosure.title}
                        </h2>
                        <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                            <span>Sürüm {disclosure.version}</span>
                            {disclosure.draft && (
                                <span className="rounded bg-amber-100 px-1.5 font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                    Taslak
                                </span>
                            )}
                        </p>
                    </div>
                    {onClose && (
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Kapat"
                            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        >
                            <X className="size-4" aria-hidden />
                        </button>
                    )}
                </header>

                <div
                    ref={scrollRef}
                    onScroll={checkEnd}
                    className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-[14px] leading-relaxed"
                >
                    <DisclosureBody text={disclosure.body} />
                </div>

                <footer className="flex flex-col gap-2 border-t border-border bg-secondary/30 px-5 py-3">
                    {error && <p className="text-[13px] text-red-600 dark:text-red-400">{error}</p>}
                    {acknowledgedAt ? (
                        <div className="flex items-center justify-between gap-3">
                            <p className="text-[13px] text-muted-foreground">
                                {formatDateTime(acknowledgedAt)} tarihinde okudun.
                            </p>
                            <Button type="button" variant="outline" size="sm" onClick={onClose}>
                                Kapat
                            </Button>
                        </div>
                    ) : (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <p className="text-[12px] text-muted-foreground">
                                {reachedEnd
                                    ? "Bu bir onay değildir; metni okuduğun kayda geçer."
                                    : "Devam etmek için metni sonuna kadar kaydır."}
                            </p>
                            <div className="flex items-center gap-2">
                                {!onClose && (
                                    <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={() => void signOut()}>
                                        <LogOut className="size-3.5" aria-hidden />
                                        Çıkış yap
                                    </Button>
                                )}
                                <Button
                                    type="button"
                                    size="sm"
                                    className="gap-1.5"
                                    disabled={!reachedEnd || saving}
                                    onClick={() => void acknowledge()}
                                >
                                    {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                                    Okudum ve anladım
                                </Button>
                            </div>
                        </div>
                    )}
                </footer>
            </div>
        </div>
    );
}

/** Satır içi **kalın** yazı */
function Inline({ text }: { text: string }) {
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    return (
        <>
            {parts.map((part, i) =>
                part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
                    <strong key={i} className="font-semibold">
                        {part.slice(2, -2)}
                    </strong>
                ) : (
                    part
                ),
            )}
        </>
    );
}

/** Sade biçim: "## " alt başlık, "- " madde, boş satır paragraf, **kalın** */
function DisclosureBody({ text }: { text: string }) {
    const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    return (
        <div className="flex flex-col gap-3">
            {blocks.map((block, i) => {
                if (block.startsWith("## ")) {
                    return (
                        <h3 key={i} className="mt-2 text-[14px] font-semibold">
                            <Inline text={block.slice(3)} />
                        </h3>
                    );
                }
                const lines = block.split("\n");
                if (lines.every((l) => l.trim().startsWith("- "))) {
                    return (
                        <ul key={i} className="list-disc space-y-1 pl-5">
                            {lines.map((l, j) => (
                                <li key={j}>
                                    <Inline text={l.trim().slice(2)} />
                                </li>
                            ))}
                        </ul>
                    );
                }
                return (
                    <p key={i}>
                        <Inline text={block} />
                    </p>
                );
            })}
        </div>
    );
}

function formatDateTime(iso: string): string {
    return new Date(iso).toLocaleString("tr-TR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}