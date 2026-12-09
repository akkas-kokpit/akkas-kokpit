"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, ImagePlus, Loader2, Paperclip, Pencil, Plus, Search, Trash2, Users, X } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import {
    ANNOUNCEMENT_FILE_ACCEPT,
    ANNOUNCEMENT_IMAGE_ACCEPT,
    ANNOUNCEMENT_MAX_ATTACHMENTS,
    checkAnnouncementFile,
    createAnnouncement,
    deleteAnnouncement,
    deleteAnnouncementAttachment,
    deleteAnnouncementImage,
    fetchAllAnnouncements,
    fetchAnnouncementReaders,
    fileUrl,
    formatAnnouncementDate,
    formatFileSize,
    fromLocalInput,
    STATUS_LABELS,
    toLocalInput,
    updateAnnouncement,
    uploadAnnouncementAttachment,
    uploadAnnouncementImage,
    type AnnouncementAdmin,
    type AnnouncementAttachment,
    type AnnouncementFile,
    type AnnouncementPriority,
    type AnnouncementReader,
    type AnnouncementStatus,
} from "@/lib/announcements";
import { cn } from "@/lib/utils";

import { AnnouncementBody, fileIcon, PriorityBadge } from "../announcements";
import { ConfirmDialog } from "../confirm-dialog";

const fieldClass =
    "w-full rounded-lg border border-input bg-background px-3 text-sm outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70";

const STATUS_CLASSES: Record<AnnouncementStatus, string> = {
    active: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
    scheduled: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
    draft: "bg-secondary text-muted-foreground",
    expired: "bg-secondary text-muted-foreground",
};

function StatusBadge({ status }: { status: AnnouncementStatus }) {
    return (
        <span className={cn("inline-flex rounded px-1.5 py-0.5 text-[11px] font-medium", STATUS_CLASSES[status])}>
            {STATUS_LABELS[status]}
        </span>
    );
}

/**
 * Duyuru Yönetimi: duyuru ekleme, düzenleme, yayından kaldırma ve kimin
 * okuduğunu görme. Yayındaki duyuru, okumayan herkese girişte açılır.
 */
export function AnnouncementAdminScreen() {
    const [items, setItems] = useState<AnnouncementAdmin[] | null>(null);
    const [activeUserCount, setActiveUserCount] = useState(0);
    const [error, setError] = useState<string | null>(null);
    /** null: kapalı · "new": yeni duyuru · kayıt: düzenleme */
    const [editing, setEditing] = useState<AnnouncementAdmin | "new" | null>(null);
    const [readersOf, setReadersOf] = useState<AnnouncementAdmin | null>(null);
    const [deleting, setDeleting] = useState<AnnouncementAdmin | null>(null);
    const [deleteBusy, setDeleteBusy] = useState(false);

    const load = useCallback(async () => {
        setError(null);
        try {
            const result = await fetchAllAnnouncements();
            setItems(result.announcements);
            setActiveUserCount(result.activeUserCount);
        } catch (err) {
            setError(err instanceof Error && err.message ? err.message : "Duyurular yüklenemedi.");
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);

    async function confirmDelete() {
        if (!deleting) return;
        setDeleteBusy(true);
        try {
            await deleteAnnouncement(deleting.id);
            setItems((list) => list?.filter((item) => item.id !== deleting.id) ?? null);
            setDeleting(null);
        } catch (err) {
            setError(err instanceof Error && err.message ? err.message : "Silinemedi.");
            setDeleting(null);
        } finally {
            setDeleteBusy(false);
        }
    }

    return (
        <div className="flex flex-col gap-5">
            <PageHeader
                title="Duyuru Yönetimi"
                description="Yayındaki duyuru, okumayan herkese Kokpit'e girişte açılır pencerede gösterilir."
                actions={
                    <Button className="h-9 gap-2" onClick={() => setEditing("new")}>
                        <Plus className="size-4" aria-hidden />
                        Yeni duyuru
                    </Button>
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

            <div className="overflow-hidden rounded-lg border border-border bg-card">
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] border-collapse text-[13px]">
                        <thead>
                            <tr className="border-b border-border text-left text-xs text-subtle">
                                <th className="px-4 py-2.5 font-medium">Duyuru</th>
                                <th className="w-[110px] px-4 py-2.5 font-medium">Durum</th>
                                <th className="w-[170px] px-4 py-2.5 font-medium">Yayın</th>
                                <th className="w-[170px] px-4 py-2.5 font-medium">Okunma</th>
                                <th className="w-[120px] px-4 py-2.5 font-medium">
                                    <span className="sr-only">İşlemler</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {!items && !error ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-16 text-center text-muted-foreground">
                                        <Loader2 className="mx-auto mb-2 size-5 animate-spin" aria-hidden />
                                        Duyurular yükleniyor...
                                    </td>
                                </tr>
                            ) : items && items.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-16 text-center text-muted-foreground">
                                        Henüz duyuru yok. &quot;Yeni duyuru&quot; ile ilkini ekleyebilirsin.
                                    </td>
                                </tr>
                            ) : (
                                items?.map((item) => {
                                    const percent = activeUserCount
                                        ? Math.min(100, Math.round((item.readCount / activeUserCount) * 100))
                                        : 0;
                                    return (
                                        <tr key={item.id} className="border-b border-border align-top last:border-0">
                                            <td className="px-4 py-3">
                                                <button
                                                    type="button"
                                                    onClick={() => setEditing(item)}
                                                    className="text-left font-medium hover:underline"
                                                >
                                                    {item.title}
                                                </button>
                                                <p className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                                                    <PriorityBadge priority={item.priority} />
                                                    {item.createdByName && <span>{item.createdByName}</span>}
                                                    {(item.image || item.attachments.length > 0) && (
                                                        <span className="inline-flex items-center gap-1" title="Görsel ve ekler">
                                                            <Paperclip className="size-3" aria-hidden />
                                                            {item.attachments.length + (item.image ? 1 : 0)}
                                                        </span>
                                                    )}
                                                </p>
                                            </td>
                                            <td className="px-4 py-3">
                                                <StatusBadge status={item.status} />
                                            </td>
                                            <td className="px-4 py-3 text-[12px] tabular-nums text-muted-foreground">
                                                <p>{formatAnnouncementDate(item.publishAt)}</p>
                                                {item.expiresAt && <p>Bitiş: {formatAnnouncementDate(item.expiresAt)}</p>}
                                            </td>
                                            <td className="px-4 py-3">
                                                {item.status === "draft" || item.status === "scheduled" ? (
                                                    <span className="text-[12px] text-muted-foreground">—</span>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => setReadersOf(item)}
                                                        className="w-full text-left"
                                                        aria-label={`${item.title}: okuyanları gör`}
                                                    >
                                                        <span className="text-[12px] tabular-nums">
                                                            <span className="font-semibold">{item.readCount}</span>
                                                            <span className="text-muted-foreground"> / {activeUserCount} kişi</span>
                                                        </span>
                                                        <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-secondary">
                                                            <span
                                                                className="block h-full rounded-full bg-primary"
                                                                style={{ width: `${percent}%` }}
                                                            />
                                                        </span>
                                                    </button>
                                                )}
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="flex justify-end gap-1">
                                                    {(item.status === "active" || item.status === "expired") && (
                                                        <Button
                                                            variant="ghost"
                                                            className="size-8 p-0"
                                                            aria-label="Okuyanlar"
                                                            title="Okuyanlar"
                                                            onClick={() => setReadersOf(item)}
                                                        >
                                                            <Users className="size-4" aria-hidden />
                                                        </Button>
                                                    )}
                                                    <Button
                                                        variant="ghost"
                                                        className="size-8 p-0"
                                                        aria-label="Düzenle"
                                                        title="Düzenle"
                                                        onClick={() => setEditing(item)}
                                                    >
                                                        <Pencil className="size-4" aria-hidden />
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        className="size-8 p-0 text-red-600 hover:text-red-700 dark:text-red-400"
                                                        aria-label="Sil"
                                                        title="Sil"
                                                        onClick={() => setDeleting(item)}
                                                    >
                                                        <Trash2 className="size-4" aria-hidden />
                                                    </Button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {editing && (
                <AnnouncementForm
                    item={editing === "new" ? null : editing}
                    onClose={() => setEditing(null)}
                    onSaved={() => {
                        setEditing(null);
                        void load();
                    }}
                />
            )}

            {readersOf && <ReadersPanel item={readersOf} onClose={() => setReadersOf(null)} />}

            <ConfirmDialog
                open={deleting !== null}
                title="Duyuru silinsin mi?"
                confirmLabel="Sil"
                busyLabel="Siliniyor..."
                isBusy={deleteBusy}
                onConfirm={() => void confirmDelete()}
                onCancel={() => setDeleting(null)}
            >
                &quot;{deleting?.title}&quot; duyurusu ve okunma kayıtları silinir. Bu işlem geri alınamaz.
                Yalnızca gösterimden kaldırmak istiyorsan düzenleyip &quot;Taslak&quot; yapabilirsin.
            </ConfirmDialog>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Ekleme ve düzenleme                                                  */
/* ------------------------------------------------------------------ */

function AnnouncementForm({
    item,
    onClose,
    onSaved,
}: {
    item: AnnouncementAdmin | null;
    onClose: () => void;
    onSaved: () => void;
}) {
    /** Yeni duyuru kaydedildikten sonra bir dosya yüklenemezse panel düzenlemeye geçer */
    const [savedId, setSavedId] = useState<number | null>(item?.id ?? null);
    const isNew = item === null;
    const [title, setTitle] = useState(item?.title ?? "");
    const [body, setBody] = useState(item?.body ?? "");
    const [priority, setPriority] = useState<AnnouncementPriority>(item?.priority ?? "INFO");
    const [isPublished, setIsPublished] = useState(item?.isPublished ?? true);
    /** Yeni duyuruda boş: hemen yayınlanır */
    const [publishAt, setPublishAt] = useState(isNew ? "" : toLocalInput(item.publishAt));
    const [expiresAt, setExpiresAt] = useState(toLocalInput(item?.expiresAt ?? null));
    const [preview, setPreview] = useState(false);
    const [saving, setSaving] = useState(false);
    const [progress, setProgress] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    /* Görsel: mevcut (kaldırılabilir) ya da yeni seçilen */
    const [currentImage, setCurrentImage] = useState<AnnouncementFile | null>(item?.image ?? null);
    const [removeImage, setRemoveImage] = useState(false);
    const [newImage, setNewImage] = useState<File | null>(null);
    const newImageUrl = useMemo(() => (newImage ? URL.createObjectURL(newImage) : null), [newImage]);
    useEffect(() => () => {
        if (newImageUrl) URL.revokeObjectURL(newImageUrl);
    }, [newImageUrl]);

    /* Ekler: mevcutlar (silinecek olanlar işaretlenir) ve yeni seçilenler */
    const [currentFiles, setCurrentFiles] = useState<AnnouncementAttachment[]>(item?.attachments ?? []);
    const [removedFileIds, setRemovedFileIds] = useState<number[]>([]);
    const [newFiles, setNewFiles] = useState<File[]>([]);

    const keptFiles = currentFiles.filter((file) => !removedFileIds.includes(file.id));
    const fileCount = keptFiles.length + newFiles.length;
    const alreadyRead = (item?.readCount ?? 0) > 0;
    const shownImage = newImageUrl ?? (currentImage && !removeImage ? fileUrl(currentImage) : null);

    function pickImage(file: File | undefined) {
        if (!file) return;
        const problem = checkAnnouncementFile(file, "image");
        if (problem) {
            setError(problem);
            return;
        }
        setError(null);
        setNewImage(file);
    }

    function pickFiles(list: FileList | null) {
        if (!list) return;
        const picked = Array.from(list);
        const problems = picked.map((file) => checkAnnouncementFile(file, "attachment")).filter(Boolean);
        if (problems.length > 0) {
            setError(problems.join(" "));
            return;
        }
        if (fileCount + picked.length > ANNOUNCEMENT_MAX_ATTACHMENTS) {
            setError(`Bir duyuruya en fazla ${ANNOUNCEMENT_MAX_ATTACHMENTS} dosya eklenebilir.`);
            return;
        }
        setError(null);
        setNewFiles((list) => [...list, ...picked]);
    }

    async function save() {
        setError(null);
        if (!title.trim() || !body.trim()) {
            setError("Başlık ve duyuru metni zorunludur.");
            return;
        }
        const publishIso = fromLocalInput(publishAt);
        const expiresIso = fromLocalInput(expiresAt);
        if (expiresIso && new Date(expiresIso) <= new Date(publishIso ?? Date.now())) {
            setError("Bitiş tarihi, yayın tarihinden sonra olmalıdır.");
            return;
        }

        const hasUploads = newImage !== null || newFiles.length > 0;
        const fields = {
            title: title.trim(),
            body: body.trim(),
            priority,
            expiresAt: expiresIso,
            ...(publishIso ? { publishAt: publishIso } : {}),
        };

        setSaving(true);
        let id = savedId;
        try {
            if (id === null) {
                // Dosyalar yüklenmeden kimseye açılmasın: önce taslak, dosyalardan sonra yayın
                setProgress("Duyuru kaydediliyor...");
                const created = await createAnnouncement({
                    ...fields,
                    isPublished: hasUploads ? false : isPublished,
                });
                id = created.id;
                setSavedId(id);
            } else {
                setProgress("Duyuru kaydediliyor...");
                await updateAnnouncement(id, {
                    ...fields,
                    // Yayındaki duyuruya dosya eklenirken yayın kapatılmaz (okuyanlar zaten gördü)
                    isPublished,
                });
            }

            // Kaldırılanlar
            if (removeImage && currentImage && !newImage) {
                await deleteAnnouncementImage(id);
                setCurrentImage(null);
                setRemoveImage(false);
            }
            for (const fileId of removedFileIds) {
                await deleteAnnouncementAttachment(id, fileId);
            }
            if (removedFileIds.length > 0) {
                setCurrentFiles((list) => list.filter((file) => !removedFileIds.includes(file.id)));
                setRemovedFileIds([]);
            }

            // Yeni görsel ve ekler (biri yüklenemezse kalanlar listede bekler)
            if (newImage) {
                setProgress("Görsel yükleniyor...");
                const updated = await uploadAnnouncementImage(id, newImage);
                setCurrentImage(updated.image);
                setRemoveImage(false);
                setNewImage(null);
            }
            const queue = [...newFiles];
            for (let index = 0; index < queue.length; index += 1) {
                setProgress(`Ekler yükleniyor (${index + 1} / ${queue.length})...`);
                const updated = await uploadAnnouncementAttachment(id, queue[index]);
                setCurrentFiles(updated.attachments);
                setNewFiles((list) => list.slice(1));
            }

            // Yeni duyuru dosyalarla birlikte hazır: şimdi yayına al
            if (savedId === null && hasUploads && isPublished) {
                setProgress("Yayınlanıyor...");
                await updateAnnouncement(id, { isPublished: true });
            }

            onSaved();
        } catch (err) {
            const message = err instanceof Error && err.message ? err.message : "Kaydedilemedi.";
            setError(
                savedId === null && id !== null
                    ? `${message} Duyuru taslak olarak kaydedildi; sorunu düzeltip tekrar Kaydet'e bas.`
                    : message,
            );
        } finally {
            setSaving(false);
            setProgress(null);
        }
    }

    const saveLabel = savedId === null ? (isPublished ? "Yayınla" : "Taslak kaydet") : "Kaydet";

    return (
        <SidePanel
            label={isNew ? "Yeni duyuru" : "Duyuruyu düzenle"}
            onClose={() => {
                if (!saving) onClose();
            }}
            size="lg"
            showClose={false}
        >
            <div className="flex flex-col">
                <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-card px-4 py-2.5 sm:px-5">
                    <div className="flex min-w-0 flex-1 flex-col">
                        <h2 className="truncate text-base font-semibold">{isNew ? "Yeni duyuru" : item.title}</h2>
                        {progress && (
                            <span role="status" className="text-[12px] text-muted-foreground">
                                {progress}
                            </span>
                        )}
                    </div>
                    <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
                        Vazgeç
                    </Button>
                    <Button size="sm" className="gap-1.5" onClick={() => void save()} disabled={saving}>
                        {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                        {saveLabel}
                    </Button>
                </div>

                <div className="flex flex-col gap-5 px-4 py-5 sm:px-5">
                    {error && (
                        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
                            {error}
                        </p>
                    )}

                    <label className="flex flex-col gap-1.5">
                        <span className="text-sm font-semibold">Başlık</span>
                        <input
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            maxLength={120}
                            placeholder="Örn. Yeni izin talep ekranı yayında"
                            className={cn(fieldClass, "h-9")}
                        />
                    </label>

                    <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold">Duyuru metni</span>
                            <button
                                type="button"
                                onClick={() => setPreview((value) => !value)}
                                className="text-[12px] font-medium text-primary hover:underline"
                            >
                                {preview ? "Düzenle" : "Önizleme"}
                            </button>
                        </div>
                        {preview ? (
                            <div className="flex min-h-[200px] flex-col gap-4 rounded-lg border border-border bg-background px-3 py-2.5 text-[14px] leading-relaxed">
                                {shownImage && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={shownImage} alt="" className="mx-auto max-h-[240px] w-auto rounded-lg object-contain" />
                                )}
                                {body.trim() ? (
                                    <AnnouncementBody text={body} />
                                ) : (
                                    <span className="text-muted-foreground">Metin boş.</span>
                                )}
                                {fileCount > 0 && (
                                    <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                                        <Paperclip className="size-3.5" aria-hidden />
                                        {fileCount} ek
                                    </p>
                                )}
                            </div>
                        ) : (
                            <textarea
                                value={body}
                                onChange={(event) => setBody(event.target.value)}
                                rows={10}
                                maxLength={5000}
                                placeholder="Duyurunun metni"
                                className={cn(fieldClass, "resize-y py-2 leading-relaxed")}
                            />
                        )}
                        <span className="text-[12px] text-muted-foreground">
                            Boş satır yeni paragraf, satır başında &quot;- &quot; madde işareti, **iki yıldız** arası kalın yazar. https:// ile başlayan adresler tıklanabilir bağlantı olur.
                        </span>
                    </div>

                    {/* Görsel */}
                    <div className="flex flex-col gap-1.5">
                        <span className="text-sm font-semibold">Görsel (isteğe bağlı)</span>
                        {shownImage ? (
                            <div className="flex items-start gap-3 rounded-lg border border-border p-2">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={shownImage} alt="" className="h-20 w-32 shrink-0 rounded-md bg-secondary object-contain" />
                                <div className="flex min-w-0 flex-1 flex-col gap-1 text-[13px]">
                                    <span className="truncate font-medium">
                                        {newImage?.name ?? currentImage?.fileName}
                                    </span>
                                    <span className="text-[12px] text-muted-foreground">
                                        {formatFileSize(newImage?.size ?? currentImage?.size ?? 0)}
                                        {newImage && " · kaydedince yüklenecek"}
                                    </span>
                                    <div className="flex gap-2">
                                        <label className="cursor-pointer text-[12px] font-medium text-primary hover:underline">
                                            Değiştir
                                            <input
                                                type="file"
                                                accept={ANNOUNCEMENT_IMAGE_ACCEPT}
                                                className="sr-only"
                                                disabled={saving}
                                                onChange={(event) => {
                                                    pickImage(event.target.files?.[0]);
                                                    event.target.value = "";
                                                }}
                                            />
                                        </label>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            className="text-[12px] font-medium text-red-600 hover:underline dark:text-red-400"
                                            onClick={() => {
                                                if (newImage) setNewImage(null);
                                                else setRemoveImage(true);
                                            }}
                                        >
                                            Kaldır
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border px-3 py-5 text-[13px] text-muted-foreground transition-colors hover:border-ring hover:text-foreground">
                                <ImagePlus className="size-4" aria-hidden />
                                Görsel seç (PNG, JPG, WebP · en fazla 5 MB)
                                <input
                                    type="file"
                                    accept={ANNOUNCEMENT_IMAGE_ACCEPT}
                                    className="sr-only"
                                    disabled={saving}
                                    onChange={(event) => {
                                        pickImage(event.target.files?.[0]);
                                        event.target.value = "";
                                    }}
                                />
                            </label>
                        )}
                        <span className="text-[12px] text-muted-foreground">
                            Metnin üstünde görünür. Afiş, ekran görüntüsü ya da duyuru görseli için.
                        </span>
                    </div>

                    {/* Ekler */}
                    <div className="flex flex-col gap-1.5">
                        <span className="text-sm font-semibold">
                            Ekler (isteğe bağlı) · {fileCount} / {ANNOUNCEMENT_MAX_ATTACHMENTS}
                        </span>
                        {fileCount > 0 && (
                            <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border">
                                {keptFiles.map((file) => {
                                    const Icon = fileIcon(file.fileName);
                                    return (
                                        <li key={`f-${file.id}`} className="flex items-center gap-3 px-3 py-2 text-[13px]">
                                            <Icon className="size-4 shrink-0 text-subtle" aria-hidden />
                                            <a
                                                href={fileUrl(file)}
                                                target={file.inline ? "_blank" : undefined}
                                                rel="noopener noreferrer"
                                                className="min-w-0 flex-1 truncate font-medium hover:underline"
                                            >
                                                {file.fileName}
                                            </a>
                                            <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">
                                                {formatFileSize(file.size)}
                                            </span>
                                            <button
                                                type="button"
                                                disabled={saving}
                                                aria-label={`${file.fileName} kaldır`}
                                                className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-red-600"
                                                onClick={() => setRemovedFileIds((list) => [...list, file.id])}
                                            >
                                                <X className="size-4" aria-hidden />
                                            </button>
                                        </li>
                                    );
                                })}
                                {newFiles.map((file, index) => {
                                    const Icon = fileIcon(file.name);
                                    return (
                                        <li key={`n-${index}-${file.name}`} className="flex items-center gap-3 px-3 py-2 text-[13px]">
                                            <Icon className="size-4 shrink-0 text-subtle" aria-hidden />
                                            <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
                                            <span className="shrink-0 text-[12px] text-muted-foreground">
                                                {formatFileSize(file.size)} · yüklenecek
                                            </span>
                                            <button
                                                type="button"
                                                disabled={saving}
                                                aria-label={`${file.name} kaldır`}
                                                className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-red-600"
                                                onClick={() => setNewFiles((list) => list.filter((_, i) => i !== index))}
                                            >
                                                <X className="size-4" aria-hidden />
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                        {fileCount < ANNOUNCEMENT_MAX_ATTACHMENTS && (
                            <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-[13px] font-medium transition-colors hover:bg-secondary/60">
                                <Paperclip className="size-4" aria-hidden />
                                Dosya ekle
                                <input
                                    type="file"
                                    multiple
                                    accept={ANNOUNCEMENT_FILE_ACCEPT}
                                    className="sr-only"
                                    disabled={saving}
                                    onChange={(event) => {
                                        pickFiles(event.target.files);
                                        event.target.value = "";
                                    }}
                                />
                            </label>
                        )}
                        <span className="text-[12px] text-muted-foreground">
                            PDF, Word, Excel, PowerPoint ya da görsel · dosya başına en fazla 20 MB. Eklenen görseller
                            duyuruda doğrudan görünür; diğer dosyalar &quot;Ekler&quot; listesinde açılır ya da iner.
                        </span>
                    </div>

                    <fieldset className="flex flex-col gap-2">
                        <legend className="mb-1.5 text-sm font-semibold">Önem derecesi</legend>
                        {(
                            [
                                {
                                    value: "INFO",
                                    label: "Bilgi",
                                    note: "Kişi \"Sonra oku\" diyerek erteleyebilir; okudum diyene kadar her girişte yeniden açılır.",
                                },
                                {
                                    value: "IMPORTANT",
                                    label: "Önemli",
                                    note: "\"Okudum\" denmeden kapanmaz. Gerçekten önemli duyurularda kullan.",
                                },
                            ] as const
                        ).map((option) => (
                            <label
                                key={option.value}
                                className={cn(
                                    "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm",
                                    priority === option.value ? "border-primary bg-accent/40" : "border-border",
                                )}
                            >
                                <input
                                    type="radio"
                                    name="priority"
                                    value={option.value}
                                    checked={priority === option.value}
                                    onChange={() => setPriority(option.value)}
                                    className="mt-0.5"
                                />
                                <span className="flex flex-col gap-0.5">
                                    <span className="font-medium">{option.label}</span>
                                    <span className="text-[12px] text-muted-foreground">{option.note}</span>
                                </span>
                            </label>
                        ))}
                    </fieldset>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <label className="flex flex-col gap-1.5">
                            <span className="text-sm font-semibold">Yayın tarihi</span>
                            <input
                                type="datetime-local"
                                value={publishAt}
                                onChange={(event) => setPublishAt(event.target.value)}
                                className={cn(fieldClass, "h-9")}
                            />
                            <span className="text-[12px] text-muted-foreground">
                                {publishAt ? "Bu tarihten itibaren gösterilir." : "Boş bırakırsan hemen yayınlanır."}
                            </span>
                        </label>
                        <label className="flex flex-col gap-1.5">
                            <span className="text-sm font-semibold">Bitiş tarihi (isteğe bağlı)</span>
                            <input
                                type="datetime-local"
                                value={expiresAt}
                                onChange={(event) => setExpiresAt(event.target.value)}
                                className={cn(fieldClass, "h-9")}
                            />
                            <span className="text-[12px] text-muted-foreground">
                                Bu tarihten sonra açılır pencerede çıkmaz, Duyurular listesinde kalır.
                            </span>
                        </label>
                    </div>

                    <label className="flex items-start gap-2.5 text-sm">
                        <input
                            type="checkbox"
                            checked={!isPublished}
                            onChange={(event) => setIsPublished(!event.target.checked)}
                            className="mt-0.5"
                        />
                        <span className="flex flex-col gap-0.5">
                            <span className="font-medium">Taslak (yayında değil)</span>
                            <span className="text-[12px] text-muted-foreground">
                                Taslak duyuru kimseye görünmez. Yayındaki bir duyuruyu kaldırmak için de bunu işaretle.
                            </span>
                        </span>
                    </label>

                    {alreadyRead && (
                        <p className="rounded-lg bg-secondary/60 px-3 py-2 text-[12px] text-muted-foreground">
                            Bu duyuruyu {item?.readCount} kişi okudu. Metni ya da ekleri değiştirirsen onlara yeniden
                            açılmaz; herkesin görmesi gereken bir değişiklikse yeni duyuru yayınla.
                        </p>
                    )}
                </div>
            </div>
        </SidePanel>
    );
}

/* ------------------------------------------------------------------ */
/* Okuyanlar                                                            */
/* ------------------------------------------------------------------ */

function ReadersPanel({ item, onClose }: { item: AnnouncementAdmin; onClose: () => void }) {
    const [rows, setRows] = useState<AnnouncementReader[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [show, setShow] = useState<"all" | "unread" | "read">("all");
    const [query, setQuery] = useState("");

    useEffect(() => {
        let cancelled = false;
        fetchAnnouncementReaders(item.id)
            .then((next) => {
                if (!cancelled) setRows(next);
            })
            .catch((err) => {
                if (!cancelled) setError(err instanceof Error && err.message ? err.message : "Liste yüklenemedi.");
            });
        return () => {
            cancelled = true;
        };
    }, [item.id]);

    const readCount = rows?.filter((row) => row.readAt).length ?? 0;
    const visible = useMemo(() => {
        const q = query.trim().toLocaleLowerCase("tr-TR");
        return (rows ?? []).filter(
            (row) =>
                (show === "all" || (show === "read" ? Boolean(row.readAt) : !row.readAt)) &&
                (!q ||
                    row.fullName.toLocaleLowerCase("tr-TR").includes(q) ||
                    row.email.toLocaleLowerCase("tr-TR").includes(q)),
        );
    }, [rows, show, query]);

    return (
        <SidePanel label="Okuyanlar" onClose={onClose} size="lg">
            <div className="flex flex-col gap-4 px-4 py-5 sm:px-5">
                <div className="pr-10">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Okuyanlar</p>
                    <h2 className="text-base font-semibold">{item.title}</h2>
                    {rows && (
                        <p className="mt-1 text-sm text-muted-foreground">
                            {readCount} / {rows.length} kişi okudu
                            {rows.length - readCount > 0 ? ` · ${rows.length - readCount} kişi okumadı` : " · Herkes okudu"}
                        </p>
                    )}
                </div>

                {error && <p className="text-[13px] text-red-600 dark:text-red-400">{error}</p>}

                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[200px] flex-1">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
                        <input
                            type="search"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder="Ad ya da e-posta ara"
                            aria-label="Kişi ara"
                            className="h-9 w-full rounded-md border border-input bg-popover pl-8 pr-3 text-sm outline-none focus:border-ring"
                        />
                    </div>
                    <div role="radiogroup" aria-label="Okuma durumu" className="flex rounded-md border border-border bg-popover p-0.5">
                        {(
                            [
                                { value: "all", label: "Tümü", count: rows?.length },
                                { value: "unread", label: "Okumayanlar", count: rows ? rows.length - readCount : undefined },
                                { value: "read", label: "Okuyanlar", count: rows ? readCount : undefined },
                            ] as const
                        ).map((option) => (
                            <button
                                key={option.value}
                                type="button"
                                role="radio"
                                aria-checked={show === option.value}
                                onClick={() => setShow(option.value)}
                                className={cn(
                                    "h-8 rounded px-3 text-[13px] transition-colors",
                                    show === option.value
                                        ? "bg-accent font-medium text-accent-foreground"
                                        : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {option.label}
                                {option.count !== undefined && (
                                    <span className="ml-1 tabular-nums opacity-70">({option.count})</span>
                                )}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="overflow-hidden rounded-lg border border-border">
                    <table className="w-full border-collapse text-[13px]">
                        <thead>
                            <tr className="border-b border-border text-left text-xs text-subtle">
                                <th className="px-3 py-2 font-medium">Ad Soyad</th>
                                <th className="px-3 py-2 font-medium">Durum</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!rows && !error ? (
                                <tr>
                                    <td colSpan={2} className="px-3 py-10 text-center text-muted-foreground">
                                        <Loader2 className="mx-auto mb-2 size-5 animate-spin" aria-hidden />
                                        Yükleniyor...
                                    </td>
                                </tr>
                            ) : visible.length === 0 ? (
                                <tr>
                                    <td colSpan={2} className="px-3 py-10 text-center text-muted-foreground">
                                        {!query && show === "unread" ? "Herkes okudu." : !query && show === "read" ? "Henüz kimse okumadı." : "Eşleşen kişi yok."}
                                    </td>
                                </tr>
                            ) : (
                                visible.map((row) => (
                                    <tr key={row.userId} className="border-b border-border last:border-0">
                                        <td className="px-3 py-2">
                                            <p className="font-medium">{row.fullName}</p>
                                            <p className="text-[12px] text-muted-foreground">
                                                {[row.company, row.jobTitle].filter(Boolean).join(" · ") || row.email}
                                            </p>
                                        </td>
                                        <td className="px-3 py-2">
                                            {row.readAt ? (
                                                <span className="inline-flex flex-col">
                                                    <span className="font-medium text-emerald-700 dark:text-emerald-400">Okudu</span>
                                                    <span className="text-[12px] tabular-nums text-muted-foreground">
                                                        {formatAnnouncementDate(row.readAt)}
                                                    </span>
                                                </span>
                                            ) : (
                                                <span className="font-medium text-amber-700 dark:text-amber-400">Okumadı</span>
                                            )}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </SidePanel>
    );
}
