"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, CircleCheck, ImagePlus, Loader2, Pencil, Trash2, X } from "lucide-react";

import { PhotoCropper } from "@/app/(dashboard)/_components/photo-cropper";
import { useLiveSessionUser } from "@/components/auth/live-session-user";
import { PersonAvatar, photoSrc } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import { removeProfilePhoto, uploadProfilePhoto } from "@/lib/profile-photo";
import { cn } from "@/lib/utils";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_SIZE = 10 * 1024 * 1024;

type Dialog = "view" | "crop" | "remove" | null;

/**
 * Profil fotoğrafı işlemleri (görüntüle, yükle, düzenle, kaldır) tek yerde.
 * Üst bardaki hesap menüsü ve Profilim sayfası aynı pencereleri kullanır.
 *
 *   const photo = useProfilePhotoEditor();
 *   <button onClick={photo.openViewer}>…</button>
 *   {photo.element}
 */
export function useProfilePhotoEditor() {
    const user = useLiveSessionUser();
    const [dialog, setDialog] = useState<Dialog>(null);
    const [file, setFile] = useState<File | null>(null);
    const [saving, setSaving] = useState(false);
    const [loadingPhoto, setLoadingPhoto] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const hasPhoto = !!user.photoUrl;

    const closeDialog = useCallback(() => {
        if (saving) return;
        setDialog(null);
        setFile(null);
        setError(null);
        setNotice(null);
    }, [saving]);

    /** Bilgisayardan (galeriden) fotoğraf seçtirir */
    const pickFile = useCallback(() => {
        setError(null);
        inputRef.current?.click();
    }, []);

    const openViewer = useCallback(() => {
        setError(null);
        setDialog("view");
    }, []);

    /** Mevcut fotoğrafı düzenleyicide açar; fotoğraf yoksa dosya seçtirir */
    const editCurrentPhoto = useCallback(async () => {
        const src = photoSrc(user.photoUrl);
        if (!src) {
            pickFile();
            return;
        }
        setLoadingPhoto(true);
        setError(null);
        try {
            const response = await fetch(src);
            if (!response.ok) throw new Error();
            const blob = await response.blob();
            setFile(new File([blob], "profil.jpg", { type: blob.type || "image/jpeg" }));
            setDialog("crop");
        } catch {
            setError("Fotoğraf açılamadı. \"Yeni fotoğraf\" ile tekrar yükleyebilirsiniz.");
            setDialog("view");
        } finally {
            setLoadingPhoto(false);
        }
    }, [user.photoUrl, pickFile]);

    function onFileChosen(event: React.ChangeEvent<HTMLInputElement>) {
        const chosen = event.target.files?.[0];
        event.target.value = ""; // aynı dosya tekrar seçilebilsin
        if (!chosen) return;

        if (/\.(heic|heif)$/i.test(chosen.name) || !ACCEPTED_TYPES.includes(chosen.type)) {
            setFile(null);
            setError("Yalnızca JPG, PNG veya WebP fotoğraf yüklenebilir. iPhone fotoğraflarını JPG olarak kaydedip tekrar deneyin.");
            setDialog("crop");
            return;
        }
        if (chosen.size > MAX_FILE_SIZE) {
            setFile(null);
            setError("Fotoğraf 10 MB'tan büyük olamaz.");
            setDialog("crop");
            return;
        }
        setError(null);
        setFile(chosen);
        setDialog("crop");
    }

    /** Kayıttan sonra: fotoğraf penceresi yeni hâliyle açılır ve onay mesajı gösterilir */
    function showSaved(message: string) {
        setFile(null);
        setError(null);
        setNotice(message);
        setDialog("view");
    }

    async function savePhoto(photo: Blob) {
        setSaving(true);
        setError(null);
        try {
            await uploadProfilePhoto(photo);
            setSaving(false);
            showSaved("Profil fotoğrafınız güncellendi.");
        } catch (err) {
            setSaving(false);
            setError(err instanceof Error ? err.message : "Fotoğraf yüklenemedi.");
        }
    }

    async function removePhoto() {
        setSaving(true);
        setError(null);
        try {
            await removeProfilePhoto();
            setSaving(false);
            showSaved("Profil fotoğrafınız kaldırıldı.");
        } catch (err) {
            setSaving(false);
            setError(err instanceof Error ? err.message : "Fotoğraf kaldırılamadı.");
        }
    }

    // Onay mesajı birkaç saniye sonra kaybolur
    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(null), 4000);
        return () => window.clearTimeout(timer);
    }, [notice]);

    const element = (
        <>
            <input
                ref={inputRef}
                type="file"
                accept={ACCEPTED_TYPES.join(",")}
                onChange={onFileChosen}
                className="hidden"
            />

            {dialog === "view" && (
                <Modal title="Profil fotoğrafı" onClose={closeDialog}>
                    <div className="flex flex-col items-center gap-4">
                        {/* Instagram'daki gibi: fotoğrafın köşesindeki kalemle mevcut fotoğraf düzenlenir */}
                        <div className="relative">
                            <PersonAvatar person={user} className="size-64 text-6xl" zoomable={false} />
                            <button
                                type="button"
                                onClick={() => void editCurrentPhoto()}
                                disabled={loadingPhoto}
                                aria-label={hasPhoto ? "Fotoğrafı düzenle" : "Fotoğraf yükle"}
                                title={hasPhoto ? "Fotoğrafı düzenle" : "Fotoğraf yükle"}
                                className="absolute right-3 bottom-3 flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-popover transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-ring disabled:opacity-70"
                            >
                                {loadingPhoto ? (
                                    <Loader2 className="size-5 animate-spin" aria-hidden />
                                ) : (
                                    <Pencil className="size-5" aria-hidden />
                                )}
                            </button>
                        </div>
                        {!hasPhoto && (
                            <p className="text-center text-sm text-muted-foreground">
                                Henüz fotoğraf yüklemediniz. Şu an varsayılan avatar görünüyor.
                            </p>
                        )}
                        {notice && (
                            <p
                                role="status"
                                className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400"
                            >
                                <CircleCheck className="size-4 shrink-0" aria-hidden />
                                {notice}
                            </p>
                        )}
                        {error && <ErrorText>{error}</ErrorText>}
                        <div className="flex w-full justify-end gap-2">
                            {hasPhoto && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => setDialog("remove")}
                                    className="h-9 gap-2 text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
                                >
                                    <Trash2 className="size-4" aria-hidden />
                                    Kaldır
                                </Button>
                            )}
                            <Button
                                type="button"
                                variant={hasPhoto ? "outline" : "default"}
                                onClick={pickFile}
                                className="h-9 gap-2"
                            >
                                <ImagePlus className="size-4" aria-hidden />
                                {hasPhoto ? "Yeni fotoğraf" : "Fotoğraf yükle"}
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}

            {dialog === "crop" && (
                <Modal title="Fotoğrafı düzenle" onClose={closeDialog} wide>
                    {file ? (
                        <div className="flex flex-col gap-3">
                            <PhotoCropper
                                file={file}
                                saving={saving}
                                onCancel={closeDialog}
                                onConfirm={(photo) => void savePhoto(photo)}
                            />
                            {error && <ErrorText>{error}</ErrorText>}
                        </div>
                    ) : (
                        <div className="flex flex-col gap-4">
                            {error && <ErrorText>{error}</ErrorText>}
                            <div className="flex justify-end gap-2">
                                <Button type="button" variant="outline" onClick={closeDialog} className="h-9">
                                    Kapat
                                </Button>
                                <Button type="button" onClick={pickFile} className="h-9">
                                    Başka fotoğraf seç
                                </Button>
                            </div>
                        </div>
                    )}
                </Modal>
            )}

            {dialog === "remove" && (
                <Modal title="Fotoğraf kaldırılsın mı?" onClose={closeDialog}>
                    <div className="flex flex-col gap-4">
                        <p className="text-sm text-muted-foreground">
                            Fotoğrafınız silinecek, yerine varsayılan avatar görünecek.
                        </p>
                        {error && <ErrorText>{error}</ErrorText>}
                        <div className="flex justify-end gap-2">
                            <Button type="button" variant="outline" onClick={closeDialog} disabled={saving} className="h-9">
                                Vazgeç
                            </Button>
                            <Button
                                type="button"
                                onClick={() => void removePhoto()}
                                disabled={saving}
                                className="h-9 gap-2 bg-red-600 font-semibold text-white hover:bg-red-700"
                            >
                                {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                                Kaldır
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}
        </>
    );

    return {
        hasPhoto,
        openViewer,
        pickFile,
        editCurrentPhoto,
        askRemove: () => setDialog("remove"),
        element,
    };
}

function ErrorText({ children }: { children: React.ReactNode }) {
    return (
        <p role="alert" className="flex items-start gap-2 text-sm text-red-600 dark:text-red-400">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{children}</span>
        </p>
    );
}

/** Sayfanın ortasında açılan pencere; Esc veya arka plana tıklayınca kapanır */
function Modal({
    title,
    onClose,
    wide,
    children,
}: {
    title: string;
    onClose: () => void;
    /** Fotoğraf düzenleyici için daha geniş pencere */
    wide?: boolean;
    children: React.ReactNode;
}) {
    useEffect(() => {
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape") onClose();
        }
        window.addEventListener("keydown", onKey);
        const previous = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            window.removeEventListener("keydown", onKey);
            document.body.style.overflow = previous;
        };
    }, [onClose]);

    return createPortal(
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
            <button
                type="button"
                aria-label="Kapat"
                onClick={onClose}
                className="absolute inset-0 bg-black/50 animate-in fade-in"
            />
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                className={cn(
                    "relative max-h-[calc(100dvh-32px)] w-full overflow-y-auto rounded-2xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl animate-in fade-in zoom-in-95",
                    wide ? "max-w-md" : "max-w-sm",
                )}
            >
                <div className="mb-4 flex items-center justify-between gap-3">
                    <h2 className="text-base font-semibold">{title}</h2>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Kapat"
                        className="-mr-1 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                        <X className="size-4" aria-hidden />
                    </button>
                </div>
                {children}
            </div>
        </div>,
        document.body,
    );
}