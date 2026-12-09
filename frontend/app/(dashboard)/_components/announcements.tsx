"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
    ChevronLeft,
    ChevronRight,
    ChevronRight as ArrowRight,
    Download,
    FileImage,
    FileSpreadsheet,
    FileText,
    Info,
    Loader2,
    Megaphone,
    Paperclip,
    Presentation,
    TriangleAlert,
    X,
    type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    ANNOUNCEMENTS_CHANGED_EVENT,
    fetchAnnouncements,
    fetchUnreadAnnouncements,
    fileExtension,
    fileUrl,
    formatAnnouncementDate,
    formatFileSize,
    markAnnouncementRead,
    PRIORITY_LABELS,
    type Announcement,
    type AnnouncementAttachment,
    type AnnouncementFile,
    type AnnouncementPriority,
} from "@/lib/announcements";
import { cn } from "@/lib/utils";

/** Duyurular sayfası, menü rozeti ve zil, "Okudum" denince yenilensin diye */
export const ANNOUNCEMENT_READ_EVENT = ANNOUNCEMENTS_CHANGED_EVENT;

/**
 * "Sonra oku" denen duyurular: tarayıcı sekmesi açık kaldıkça (sayfa yenilense
 * de) pencerede yeniden çıkmaz; Kokpit bir sonraki açılışta yine gösterir.
 * Okunma kaydı değildir, yalnızca bu tarayıcıda tutulur.
 */
const POSTPONED_KEY = "kokpit:announcements-postponed";

function readPostponed(): number[] {
    try {
        const raw = window.sessionStorage.getItem(POSTPONED_KEY);
        const value: unknown = raw ? JSON.parse(raw) : [];
        return Array.isArray(value) ? value.filter((id): id is number => typeof id === "number") : [];
    } catch {
        return [];
    }
}

function writePostponed(ids: number[]): void {
    try {
        window.sessionStorage.setItem(POSTPONED_KEY, JSON.stringify(ids));
    } catch {
        // Tarayıcı izin vermezse yalnızca bu sayfada ertelenir
    }
}

/* ------------------------------------------------------------------ */
/* Girişte: okunmamış duyurular açılır pencerede                        */
/* ------------------------------------------------------------------ */

/**
 * Panelin her sayfasında çalışır. Kişinin okumadığı, yayındaki duyurular
 * sırayla açılır pencerede gösterilir:
 * - "Okudum" denince kaydedilir, bir daha açılmaz.
 * - Bilgi duyurusu "Sonra oku" ile ertelenebilir: okunmamış kalır, Duyurular
 *   sayfasının "Okunmamış" sekmesinde görünür, Kokpit bir sonraki açılışta yine çıkar.
 * - Önemli duyuru "Okudum" denmeden kapanmaz.
 * Duyurular yüklenemezse kişi engellenmez.
 * Aydınlatma metni penceresi (z-60) açıksa bu pencere onun arkasında kalır.
 */
export function AnnouncementGate() {
    const [queue, setQueue] = useState<Announcement[]>([]);
    /** "Sonra oku" denince pencere kapanır */
    const [dismissed, setDismissed] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** Pencere açıldığındaki toplam (1 / 3 sayacı için) */
    const [total, setTotal] = useState(0);
    /** Esc dinleyicisi her zaman güncel "Sonra oku" işlevini çağırsın */
    const postponeRef = useRef<() => void>(() => setDismissed(true));

    useEffect(() => {
        let cancelled = false;
        fetchUnreadAnnouncements()
            .then((items) => {
                if (cancelled) return;
                // Bu oturumda "Sonra oku" denen bilgi duyuruları atlanır (önemliler her zaman çıkar)
                const postponed = new Set(readPostponed());
                const pending = items.filter((item) => item.priority === "IMPORTANT" || !postponed.has(item.id));
                setQueue(pending);
                setTotal(pending.length);
            })
            .catch(() => {
                /* yüklenemezse engelleme yok */
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const current = queue[0];
    const open = Boolean(current) && !dismissed;
    const canPostpone = current?.priority === "INFO";

    // Pencere açıkken arkadaki sayfa kaymasın; bilgi duyurusunda Esc "Sonra oku" demektir
    useEffect(() => {
        if (!open) return;
        const previous = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape" && canPostpone) postponeRef.current();
        }
        window.addEventListener("keydown", onKey);
        return () => {
            document.body.style.overflow = previous;
            window.removeEventListener("keydown", onKey);
        };
    }, [open, canPostpone]);

    /** "Sonra oku": sıradaki bilgi duyurularının hepsi bu oturum için ertelenir */
    function postpone() {
        const ids = queue.filter((item) => item.priority === "INFO").map((item) => item.id);
        writePostponed([...new Set([...readPostponed(), ...ids])]);
        setDismissed(true);
    }
    useEffect(() => {
        postponeRef.current = postpone;
    });

    if (!open || !current) return null;

    async function acknowledge() {
        if (!current) return;
        setSaving(true);
        setError(null);
        try {
            await markAnnouncementRead(current.id);
            setQueue((list) => list.slice(1));
            window.dispatchEvent(new CustomEvent(ANNOUNCEMENT_READ_EVENT, { detail: current.id }));
        } catch (err) {
            setError(err instanceof Error && err.message ? err.message : "Kaydedilemedi. Tekrar dene.");
        } finally {
            setSaving(false);
        }
    }

    const position = total - queue.length + 1;

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="announcement-title"
            className="fixed inset-0 z-[55] flex items-center justify-center p-3 sm:p-6"
        >
            <div
                aria-hidden
                className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
                onClick={canPostpone ? postpone : undefined}
            />
            <div className="relative flex max-h-[min(640px,calc(100vh-24px))] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl">
                <header className="flex items-start gap-3 border-b border-border px-5 py-4">
                    <span
                        className={cn(
                            "flex size-9 shrink-0 items-center justify-center rounded-lg",
                            current.priority === "IMPORTANT"
                                ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                                : "bg-primary text-sidebar-primary",
                        )}
                    >
                        <Megaphone className="size-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="mb-0.5 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                            <span className="font-medium uppercase tracking-wide">Duyuru</span>
                            <PriorityBadge priority={current.priority} />
                            {total > 1 && (
                                <span className="tabular-nums">
                                    {position} / {total}
                                </span>
                            )}
                        </p>
                        <h2 id="announcement-title" className="text-[16px] font-semibold leading-snug">
                            {current.title}
                        </h2>
                        <p className="mt-0.5 text-[12px] text-muted-foreground">
                            {formatAnnouncementDate(current.publishAt)}
                            {current.createdByName && ` · ${current.createdByName}`}
                        </p>
                    </div>
                    {canPostpone && (
                        <button
                            type="button"
                            onClick={postpone}
                            aria-label="Sonra oku"
                            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        >
                            <X className="size-4" aria-hidden />
                        </button>
                    )}
                </header>

                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 text-[14px] leading-relaxed">
                    {current.image && <AnnouncementImage image={current.image} />}
                    <AnnouncementBody text={current.body} />
                    <AnnouncementAttachments files={current.attachments} />
                </div>

                <footer className="flex flex-col gap-2 border-t border-border bg-secondary/30 px-5 py-3">
                    {error && <p className="text-[13px] text-red-600 dark:text-red-400">{error}</p>}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-[12px] text-muted-foreground">
                            {canPostpone
                                ? "Okudum dediğinde bu duyuru bir daha açılmaz. Sonra okumak istersen Duyurular sayfasında bekler."
                                : "Önemli duyuru: devam etmek için okuduğunu onayla."}
                        </p>
                        <div className="flex items-center gap-2">
                            {canPostpone && (
                                <Button type="button" variant="ghost" size="sm" onClick={postpone}>
                                    Sonra oku
                                </Button>
                            )}
                            <Button
                                type="button"
                                size="sm"
                                className="gap-1.5"
                                disabled={saving}
                                onClick={() => void acknowledge()}
                            >
                                {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                                Okudum
                            </Button>
                        </div>
                    </div>
                </footer>
            </div>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Ortak parçalar                                                       */
/* ------------------------------------------------------------------ */

export function PriorityBadge({ priority }: { priority: AnnouncementPriority }) {
    const important = priority === "IMPORTANT";
    const Icon = important ? TriangleAlert : Info;
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium",
                important
                    ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                    : "bg-secondary text-muted-foreground",
            )}
        >
            <Icon className="size-3" aria-hidden />
            {PRIORITY_LABELS[priority]}
        </span>
    );
}

/**
 * Duyuru görseli: kendi oranında, çerçeve kutusu olmadan; içerik genişliğini
 * aşmaz, çok uzun görseller 520 px'e küçülür. Tıklayınca sayfanın içinde büyük açılır.
 */
export function AnnouncementImage({ image }: { image: AnnouncementFile }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className="block w-fit max-w-full cursor-zoom-in rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`${image.fileName} görselini büyüt`}
            >
                {/* Süreli bağlantı: next/image optimizasyonu kullanılmaz */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src={fileUrl(image)}
                    alt={image.fileName}
                    className="block h-auto max-h-[520px] w-auto max-w-full rounded-lg border border-border shadow-sm"
                />
            </button>
            {open && <ImageViewer images={[image]} startIndex={0} onClose={() => setOpen(false)} />}
        </>
    );
}

/**
 * Görseli sayfanın içinde büyük gösterir: arka plan kararır, Esc, çarpı ya da
 * boşluğa tıklama kapatır; birden fazla görselde ok tuşlarıyla geçilir.
 * Duyuru penceresinin (z-55) ve aydınlatma metninin (z-60) üstünde açılır.
 */
export function ImageViewer({
    images,
    startIndex,
    onClose,
}: {
    images: AnnouncementFile[];
    startIndex: number;
    onClose: () => void;
}) {
    const [index, setIndex] = useState(startIndex);
    const image = images[index];
    const many = images.length > 1;

    useEffect(() => {
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape") {
                // Sağ panel (<dialog>) ya da duyuru penceresi de kapanmasın: yalnızca büyük görünüm kapanır
                event.preventDefault();
                event.stopPropagation();
                onClose();
            } else if (many && event.key === "ArrowRight") {
                setIndex((i) => (i + 1) % images.length);
            } else if (many && event.key === "ArrowLeft") {
                setIndex((i) => (i - 1 + images.length) % images.length);
            }
        }
        // capture: duyuru penceresinin Esc'i ("Sonra") tetiklenmesin
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [images.length, many, onClose]);

    if (!image) return null;

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={image.fileName}
            className="fixed inset-0 z-[70] flex flex-col bg-black/85"
            onClick={onClose}
        >
            <div className="flex items-center gap-3 px-4 py-3 text-white" onClick={(event) => event.stopPropagation()}>
                <span className="min-w-0 flex-1 truncate text-[13px] text-white/80">
                    {image.fileName}
                    {many && (
                        <span className="ml-2 tabular-nums text-white/60">
                            {index + 1} / {images.length}
                        </span>
                    )}
                </span>
                <a
                    href={fileUrl(image, true)}
                    className="rounded-md p-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white"
                    aria-label="İndir"
                    title="İndir"
                >
                    <Download className="size-5" aria-hidden />
                </a>
                <button
                    type="button"
                    onClick={onClose}
                    className="rounded-md p-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white"
                    aria-label="Kapat"
                    title="Kapat (Esc)"
                >
                    <X className="size-5" aria-hidden />
                </button>
            </div>
            <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-6">
                {many && (
                    <button
                        type="button"
                        onClick={(event) => {
                            event.stopPropagation();
                            setIndex((i) => (i - 1 + images.length) % images.length);
                        }}
                        className="absolute left-3 rounded-full bg-white/10 p-2 text-white transition-colors hover:bg-white/20"
                        aria-label="Önceki görsel"
                    >
                        <ChevronLeft className="size-6" aria-hidden />
                    </button>
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src={fileUrl(image)}
                    alt={image.fileName}
                    onClick={(event) => event.stopPropagation()}
                    className="max-h-full max-w-full rounded-md object-contain shadow-2xl"
                />
                {many && (
                    <button
                        type="button"
                        onClick={(event) => {
                            event.stopPropagation();
                            setIndex((i) => (i + 1) % images.length);
                        }}
                        className="absolute right-3 rounded-full bg-white/10 p-2 text-white transition-colors hover:bg-white/20"
                        aria-label="Sonraki görsel"
                    >
                        <ChevronRight className="size-6" aria-hidden />
                    </button>
                )}
            </div>
        </div>
    );
}

const FILE_ICONS: Record<string, LucideIcon> = {
    pdf: FileText,
    doc: FileText,
    docx: FileText,
    xls: FileSpreadsheet,
    xlsx: FileSpreadsheet,
    ppt: Presentation,
    pptx: Presentation,
    png: FileImage,
    jpg: FileImage,
    jpeg: FileImage,
    webp: FileImage,
};

export function fileIcon(fileName: string): LucideIcon {
    return FILE_ICONS[fileExtension(fileName)] ?? FileText;
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp"]);

export function isImageFile(fileName: string): boolean {
    return IMAGE_EXTENSIONS.has(fileExtension(fileName));
}

/**
 * Duyurunun görselleri ve ekleri. Görsel olan ekler doğrudan görünür (tek
 * görsel tam genişlikte, birden fazlası iki sütunda); PDF, Word, Excel ve
 * PowerPoint "Ekler" listesinde açılır ya da iner.
 */
export function AnnouncementAttachments({ files }: { files: AnnouncementAttachment[] }) {
    const [viewerIndex, setViewerIndex] = useState<number | null>(null);
    const images = files.filter((file) => isImageFile(file.fileName));
    const documents = files.filter((file) => !isImageFile(file.fileName));
    if (files.length === 0) return null;

    return (
        <div className="flex flex-col gap-4">
            {images.length === 1 && <AnnouncementImage image={images[0]} />}
            {images.length > 1 && (
                <div className="grid grid-cols-2 gap-2">
                    {images.map((image, i) => (
                        <button
                            key={image.id}
                            type="button"
                            onClick={() => setViewerIndex(i)}
                            className="block cursor-zoom-in overflow-hidden rounded-lg border border-border shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={`${image.fileName} görselini büyüt`}
                        >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={fileUrl(image)}
                                alt={image.fileName}
                                className="aspect-[4/3] w-full object-cover transition-opacity hover:opacity-90"
                            />
                        </button>
                    ))}
                </div>
            )}
            {viewerIndex !== null && (
                <ImageViewer images={images} startIndex={viewerIndex} onClose={() => setViewerIndex(null)} />
            )}

            {documents.length > 0 && (
                <div className="flex flex-col gap-2">
                    <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                        <Paperclip className="size-3.5" aria-hidden />
                        Ekler ({documents.length})
                    </p>
                    <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border">
                        {documents.map((file) => {
                            const Icon = fileIcon(file.fileName);
                            return (
                                <li key={file.id} className="flex items-center gap-3 bg-card px-3 py-2">
                                    <Icon className="size-4 shrink-0 text-subtle" aria-hidden />
                                    <a
                                        href={fileUrl(file)}
                                        target={file.inline ? "_blank" : undefined}
                                        rel="noopener noreferrer"
                                        className="min-w-0 flex-1 truncate text-[13px] font-medium hover:underline"
                                        title={file.inline ? "Aç" : "İndir"}
                                    >
                                        {file.fileName}
                                    </a>
                                    <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">
                                        {formatFileSize(file.size)}
                                    </span>
                                    <a
                                        href={fileUrl(file, true)}
                                        className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                                        aria-label={`${file.fileName} indir`}
                                        title="İndir"
                                    >
                                        <Download className="size-4" aria-hidden />
                                    </a>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </div>
    );
}

/** Satır içi **kalın** yazı */
/** Metindeki web adresleri: https://… , http://… ve www.… */
const URL_PATTERN = /((?:https?:\/\/|www\.)[^\s<>"]+)/gi;
/** Adresin sonuna yapışan noktalama (cümle sonu, parantez) linke dahil edilmez */
const URL_TRAILING = /[.,;:!?)\]'"»]+$/;

/** Düz metindeki adresleri yeni sekmede açılan bağlantıya çevirir */
function Linkify({ text }: { text: string }) {
    const parts = text.split(URL_PATTERN);
    return (
        <>
            {parts.map((part, i) => {
                if (i % 2 === 0) return part;
                const trailing = part.match(URL_TRAILING)?.[0] ?? "";
                const url = trailing ? part.slice(0, -trailing.length) : part;
                if (!url) return part;
                const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
                return (
                    <span key={i}>
                        <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(event) => event.stopPropagation()}
                            className="break-all font-medium text-primary underline underline-offset-2 hover:opacity-80"
                        >
                            {url}
                        </a>
                        {trailing}
                    </span>
                );
            })}
        </>
    );
}

function Inline({ text }: { text: string }) {
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    return (
        <>
            {parts.map((part, i) =>
                part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
                    <strong key={i} className="font-semibold">
                        <Linkify text={part.slice(2, -2)} />
                    </strong>
                ) : (
                    <Linkify key={i} text={part} />
                ),
            )}
        </>
    );
}

/** Sade biçim: boş satır paragraf, "- " madde, **kalın**, web adresleri bağlantı; tek satır sonu korunur */
export function AnnouncementBody({ text }: { text: string }) {
    const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    return (
        <div className="flex flex-col gap-3">
            {blocks.map((block, i) => {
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
                    <p key={i} className="whitespace-pre-line">
                        <Inline text={block} />
                    </p>
                );
            })}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Ana sayfa: son duyurular                                             */
/* ------------------------------------------------------------------ */

/** Ana sayfada gösterilen en fazla duyuru */
const HOME_LIMIT = 3;

/**
 * Ana sayfadaki "Yeni duyurular" bölümü: yalnızca okunmamış duyurular (en
 * fazla 3, önemliler önce). Tıklayınca Duyurular sayfasında o duyuru açılır
 * ve okundu sayılır. Okunmamış duyuru yoksa bölüm görünmez.
 */
export function HomeAnnouncements() {
    const [items, setItems] = useState<Announcement[] | null>(null);

    useEffect(() => {
        let cancelled = false;
        function load() {
            fetchAnnouncements()
                .then((list) => {
                    if (!cancelled) setItems(list);
                })
                .catch(() => {
                    if (!cancelled) setItems([]);
                });
        }
        load();
        window.addEventListener(ANNOUNCEMENT_READ_EVENT, load);
        return () => {
            cancelled = true;
            window.removeEventListener(ANNOUNCEMENT_READ_EVENT, load);
        };
    }, []);

    const isUnread = (item: Announcement) => !item.readAt && item.status === "active";
    // Ana sayfa yalnızca okunmamışları gösterir; hepsi okununca bölüm kaybolur
    const unread = (items ?? []).filter(isUnread);
    if (unread.length === 0) return null;

    const unreadCount = unread.length;
    // Önemliler önce, sonra en yeniler
    const shown = [...unread]
        .sort((a, b) => Number(b.priority === "IMPORTANT") - Number(a.priority === "IMPORTANT"))
        .slice(0, HOME_LIMIT);
    const more = unreadCount - shown.length;

    return (
        <section aria-labelledby="home-announcements" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
                <h2 id="home-announcements" className="flex items-center gap-2 text-base font-semibold text-primary dark:text-foreground">
                    Yeni duyurular
                    {unreadCount > 0 && (
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-semibold text-white tabular-nums">
                            {unreadCount}
                        </span>
                    )}
                </h2>
                <Link href="/duyurular" className="inline-flex items-center gap-0.5 text-[13px] font-medium text-muted-foreground hover:text-foreground">
                    {more > 0 ? `${more} duyuru daha` : "Tüm duyurular"}
                    <ArrowRight className="size-4" aria-hidden />
                </Link>
            </div>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                {shown.map((item) => {
                    return (
                        <li key={item.id}>
                            <Link
                                href={`/duyurular?duyuru=${item.id}`}
                                className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none dark:hover:bg-accent"
                            >
                                <Megaphone
                                    className={cn(
                                        "size-[18px] shrink-0",
                                        item.priority === "IMPORTANT" ? "text-amber-600" : "text-teal-700 dark:text-primary",
                                    )}
                                    aria-hidden
                                />
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="truncate text-sm font-semibold text-foreground">
                                        {item.title}
                                    </span>
                                    <span className="text-[12px] text-muted-foreground">
                                        {formatAnnouncementDate(item.publishAt)}
                                        {item.createdByName && ` · ${item.createdByName}`}
                                    </span>
                                </span>
                                {item.priority === "IMPORTANT" ? (
                                    <PriorityBadge priority="IMPORTANT" />
                                ) : (
                                    <span className="inline-flex items-center gap-1 text-[12px] font-medium text-primary">
                                        <span className="size-2 rounded-full bg-primary" aria-hidden />
                                        Yeni
                                    </span>
                                )}
                                <ChevronRight
                                    className="size-4 shrink-0 text-subtle/70 transition-colors group-hover:text-teal-700 dark:text-muted-foreground dark:group-hover:text-primary"
                                    aria-hidden
                                />
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
