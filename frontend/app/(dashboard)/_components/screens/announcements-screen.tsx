"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronRight, CircleAlert, Loader2, Megaphone, Paperclip, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import {
    fetchAnnouncements,
    fileUrl,
    formatAnnouncementDate,
    markAnnouncementRead,
    type Announcement,
    type AnnouncementFile,
} from "@/lib/announcements";
import { cn } from "@/lib/utils";

import {
    ANNOUNCEMENT_READ_EVENT,
    AnnouncementAttachments,
    AnnouncementBody,
    AnnouncementImage,
    isImageFile,
    PriorityBadge,
} from "../announcements";

type Filter = "all" | "unread";

const isUnread = (item: Announcement) => !item.readAt && item.status === "active";

/** Listede gösterilecek küçük görsel: üst görsel, yoksa eklerdeki ilk görsel */
function thumbnailOf(item: Announcement): AnnouncementFile | null {
    return item.image ?? item.attachments.find((file) => isImageFile(file.fileName)) ?? null;
}

/** Listedeki kısa özet: biçim işaretleri olmadan, tek paragraf */
function excerptOf(body: string): string {
    return body
        .replace(/\*\*/g, "")
        .replace(/^\s*-\s+/gm, "")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * Duyurular: yayına girmiş bütün duyurular, en yenisi üstte. Liste özet
 * gösterir (küçük görsel, başlık, ilk iki satır); tıklayınca duyurunun
 * tamamı ortada açılan pencerede görünür ve okundu olarak kaydedilir.
 */
export function AnnouncementsScreen() {
    const [items, setItems] = useState<Announcement[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [filter, setFilter] = useState<Filter>("all");
    const [openId, setOpenId] = useState<number | null>(null);

    const load = useCallback(async () => {
        setError(null);
        try {
            setItems(await fetchAnnouncements());
        } catch (err) {
            setError(err instanceof Error && err.message ? err.message : "Duyurular yüklenemedi.");
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);

    const setRead = useCallback((id: number) => {
        const now = new Date().toISOString();
        setItems((list) => list?.map((item) => (item.id === id ? { ...item, readAt: item.readAt ?? now } : item)) ?? null);
    }, []);

    // Açılır pencerede "Okudum" denince listede de okundu görünsün
    useEffect(() => {
        function onRead(event: Event) {
            setRead((event as CustomEvent<number>).detail);
        }
        window.addEventListener(ANNOUNCEMENT_READ_EVENT, onRead);
        return () => window.removeEventListener(ANNOUNCEMENT_READ_EVENT, onRead);
    }, [setRead]);

    // Ana sayfadan "/duyurular?duyuru=12" ile gelindiyse o duyuru açılır
    useEffect(() => {
        if (!items) return;
        const id = Number(new URLSearchParams(window.location.search).get("duyuru"));
        const target = id ? items.find((item) => item.id === id) : undefined;
        if (target) {
            open(target);
            window.history.replaceState(null, "", window.location.pathname);
        }
        // Yalnızca liste ilk yüklendiğinde
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [items === null]);

    const unreadCount = items?.filter(isUnread).length ?? 0;
    const visible = useMemo(
        () => (items ?? []).filter((item) => filter === "all" || isUnread(item)),
        [items, filter],
    );
    const opened = items?.find((item) => item.id === openId) ?? null;

    /** Duyuruyu açmak okumak demektir: yayındaki okunmamış duyuru kaydedilir */
    function open(item: Announcement) {
        setOpenId(item.id);
        if (isUnread(item)) {
            setRead(item.id);
            markAnnouncementRead(item.id)
                .then(() => window.dispatchEvent(new CustomEvent(ANNOUNCEMENT_READ_EVENT, { detail: item.id })))
                .catch(() => {
                    // Kaydedilemezse bir sonraki girişte pencerede yine çıkar
                });
        }
    }

    // Okunaklı satır uzunluğu: içerik ortada, en fazla ~900 px
    return (
        <div className="mx-auto flex w-full max-w-[900px] flex-col gap-5">
            <PageHeader
                title="Duyurular"
                description={
                    unreadCount > 0 ? `${unreadCount} okunmamış duyurun var.` : "Kokpit'te yayınlanan duyurular"
                }
            />

            {error && (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-warning-border border-l-4 bg-warning-muted px-4 py-3 text-sm text-warning"
                >
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span className="flex-1">{error}</span>
                    <Button size="sm" variant="outline" className="h-7" onClick={() => void load()}>
                        Tekrar dene
                    </Button>
                </div>
            )}

            <div role="radiogroup" aria-label="Filtre" className="flex w-fit rounded-md border border-border bg-popover p-0.5">
                {(
                    [
                        { value: "all", label: "Tümü" },
                        { value: "unread", label: `Okunmamış${unreadCount ? ` (${unreadCount})` : ""}` },
                    ] as const
                ).map((option) => (
                    <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={filter === option.value}
                        onClick={() => setFilter(option.value)}
                        className={cn(
                            "h-8 rounded px-3 text-[13px] transition-colors",
                            filter === option.value
                                ? "bg-accent font-medium text-accent-foreground"
                                : "text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {option.label}
                    </button>
                ))}
            </div>

            {!items && !error ? (
                <div className="flex min-h-[30vh] items-center justify-center text-sm text-muted-foreground">
                    <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                    Duyurular yükleniyor...
                </div>
            ) : visible.length === 0 ? (
                <div className="flex min-h-[30vh] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border text-sm text-muted-foreground">
                    <Megaphone className="size-6 text-subtle" aria-hidden />
                    {filter === "unread" ? "Okunmamış duyurun yok." : "Henüz duyuru yayınlanmadı."}
                </div>
            ) : (
                <ul className="flex flex-col gap-2.5">
                    {visible.map((item) => {
                        const unread = isUnread(item);
                        const thumb = thumbnailOf(item);
                        // Görseller zaten görünür; yalnızca PDF, Word, Excel, PowerPoint sayılır
                        const fileCount = item.attachments.filter((file) => !isImageFile(file.fileName)).length;
                        return (
                            <li key={item.id}>
                                <button
                                    type="button"
                                    onClick={() => open(item)}
                                    className={cn(
                                        "group flex w-full items-start gap-4 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-4",
                                        unread ? "border-primary/40" : "border-border",
                                    )}
                                >
                                    {/* Görseli olmayan duyuruda boş kutu gösterilmez, metin soldan başlar */}
                                    {thumb && (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={fileUrl(thumb)}
                                            alt=""
                                            className="h-[72px] w-24 shrink-0 rounded-lg border border-border object-cover sm:h-20 sm:w-[120px]"
                                        />
                                    )}
                                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                                        <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                                            {unread && (
                                                <span className="inline-flex items-center gap-1 font-medium text-primary">
                                                    <span className="size-2 rounded-full bg-primary" aria-hidden />
                                                    Yeni
                                                </span>
                                            )}
                                            <PriorityBadge priority={item.priority} />
                                            <span className="tabular-nums">{formatAnnouncementDate(item.publishAt)}</span>
                                            {item.createdByName && <span>· {item.createdByName}</span>}
                                            {item.status === "expired" && (
                                                <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px]">Süresi doldu</span>
                                            )}
                                        </span>
                                        <span className={cn("truncate text-[15px] leading-snug", unread ? "font-semibold" : "font-medium")}>
                                            {item.title}
                                        </span>
                                        <span className="line-clamp-2 text-[13px] text-muted-foreground">{excerptOf(item.body)}</span>
                                        {fileCount > 0 && (
                                            <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground">
                                                <Paperclip className="size-3" aria-hidden />
                                                {fileCount} ek
                                            </span>
                                        )}
                                    </span>
                                    <ChevronRight
                                        className="mt-1 size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5"
                                        aria-hidden
                                    />
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}

            {opened && <AnnouncementDetail item={opened} onClose={() => setOpenId(null)} />}
        </div>
    );
}

/**
 * Duyurunun tamamı: ekranın ortasında açılan pencere (girişteki duyuru
 * penceresiyle aynı görünüm). Çarpı, Kapat, Esc ya da boşluğa tıklama kapatır.
 */
function AnnouncementDetail({ item, onClose }: { item: Announcement; onClose: () => void }) {
    // Pencere açıkken arkadaki sayfa kaymasın; Esc kapatır (büyük görsel açıksa önce o kapanır)
    useEffect(() => {
        const previous = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape") onClose();
        }
        window.addEventListener("keydown", onKey);
        return () => {
            document.body.style.overflow = previous;
            window.removeEventListener("keydown", onKey);
        };
    }, [onClose]);

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="announcement-detail-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
        >
            <div aria-hidden className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
            <div className="relative flex max-h-[min(760px,calc(100vh-24px))] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl">
                <header className="flex items-start gap-3 border-b border-border px-5 py-4">
                    <span
                        className={cn(
                            "flex size-9 shrink-0 items-center justify-center rounded-lg",
                            item.priority === "IMPORTANT"
                                ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                                : "bg-primary text-sidebar-primary",
                        )}
                    >
                        <Megaphone className="size-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="mb-0.5 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                            <span className="font-medium uppercase tracking-wide">Duyuru</span>
                            <PriorityBadge priority={item.priority} />
                            {item.status === "expired" && (
                                <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px]">Süresi doldu</span>
                            )}
                        </p>
                        <h2 id="announcement-detail-title" className="text-[16px] font-semibold leading-snug">
                            {item.title}
                        </h2>
                        <p className="mt-0.5 text-[12px] text-muted-foreground">
                            {formatAnnouncementDate(item.publishAt)}
                            {item.createdByName && ` · ${item.createdByName}`}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Kapat"
                        className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    >
                        <X className="size-4" aria-hidden />
                    </button>
                </header>

                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 text-[14px] leading-relaxed">
                    {item.image && <AnnouncementImage image={item.image} />}
                    <AnnouncementBody text={item.body} />
                    <AnnouncementAttachments files={item.attachments} />
                </div>

                <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-secondary/30 px-5 py-3">
                    <p className="inline-flex items-center gap-1 text-[12px] text-muted-foreground">
                        {item.readAt && (
                            <>
                                <CheckCircle2 className="size-3.5 text-emerald-600" aria-hidden />
                                {formatAnnouncementDate(item.readAt)} tarihinde okudun
                            </>
                        )}
                    </p>
                    <Button type="button" size="sm" variant="outline" onClick={onClose}>
                        Kapat
                    </Button>
                </footer>
            </div>
        </div>
    );
}
