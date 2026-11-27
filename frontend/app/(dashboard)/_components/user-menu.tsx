"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    ChevronDown,
    CircleAlert,
    CircleCheck,
    Eye,
    ImagePlus,
    Loader2,
    Pencil,
    Trash2,
    UserRound,
    X,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { PersonAvatar, photoSrc } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import type { AuthUser } from "@/lib/auth-storage";
import { removeProfilePhoto, uploadProfilePhoto } from "@/lib/profile-photo";
import { cn } from "@/lib/utils";

import { PhotoCropper } from "./photo-cropper";

/** Profil sayfasının adresi */
export const PROFILE_PATH = "/profilim";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_SIZE = 10 * 1024 * 1024;

type Dialog = "view" | "crop" | "remove" | null;

/**
 * Üst bardaki kullanıcı kartı. Tıklayınca menü açılır:
 * Profilim, Fotoğrafı Görüntüle, Fotoğrafı Değiştir.
 */
export function UserMenu({ teamsLabel }: { teamsLabel: string }) {
    const sessionUser = useSessionUser();
    // Kaydedince gelen güncel bilgi: sayfa yenilenmeden yeni fotoğraf hemen görünsün
    const [updatedUser, setUpdatedUser] = useState<AuthUser | null>(null);
    const user =
        updatedUser && updatedUser.id === sessionUser.id
            ? { ...sessionUser, ...updatedUser }
            : sessionUser;
    const pathname = usePathname();
    const [open, setOpen] = useState(false);
    const [dialog, setDialog] = useState<Dialog>(null);
    const [file, setFile] = useState<File | null>(null);
    const [saving, setSaving] = useState(false);
    const [loadingPhoto, setLoadingPhoto] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const fullName = `${user.firstName} ${user.lastName}`;
    const hasPhoto = !!user.photoUrl;

    // Sayfa değişince menü kapansın
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setOpen(false);
    }, [pathname]);

    // Dışarı tıklayınca ya da Esc'e basınca menü kapanır
    useEffect(() => {
        if (!open) return;
        function onPointer(event: PointerEvent) {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
        }
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape") setOpen(false);
        }
        document.addEventListener("pointerdown", onPointer);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("pointerdown", onPointer);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    function closeDialog() {
        if (saving) return;
        setDialog(null);
        setFile(null);
        setError(null);
        setNotice(null);
    }

    function pickFile() {
        setOpen(false);
        setError(null);
        inputRef.current?.click();
    }

    /** Kalem: mevcut fotoğrafı düzenleyicide açar; fotoğraf yoksa dosya seçtirir */
    async function editCurrentPhoto() {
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
        } finally {
            setLoadingPhoto(false);
        }
    }

    function onFileChosen(event: React.ChangeEvent<HTMLInputElement>) {
        const chosen = event.target.files?.[0];
        event.target.value = ""; // aynı dosya tekrar seçilebilsin
        if (!chosen) return;

        if (/\.(heic|heif)$/i.test(chosen.name) || !ACCEPTED_TYPES.includes(chosen.type)) {
            setError("Yalnızca JPG, PNG veya WebP fotoğraf yüklenebilir. iPhone fotoğraflarını JPG olarak kaydedip tekrar deneyin.");
            setDialog("crop");
            return;
        }
        if (chosen.size > MAX_FILE_SIZE) {
            setError("Fotoğraf 10 MB'tan büyük olamaz.");
            setDialog("crop");
            return;
        }
        setFile(chosen);
        setDialog("crop");
    }

    async function savePhoto(photo: Blob) {
        setSaving(true);
        setError(null);
        try {
            const next = await uploadProfilePhoto(photo);
            setSaving(false);
            showSaved(next, "Profil fotoğrafınız güncellendi.");
        } catch (err) {
            setSaving(false);
            setError(err instanceof Error ? err.message : "Fotoğraf yüklenemedi.");
        }
    }

    async function removePhoto() {
        setSaving(true);
        setError(null);
        try {
            const next = await removeProfilePhoto();
            setSaving(false);
            showSaved(next, "Profil fotoğrafınız kaldırıldı.");
        } catch (err) {
            setSaving(false);
            setError(err instanceof Error ? err.message : "Fotoğraf kaldırılamadı.");
        }
    }

    /** Kayıttan sonra: fotoğraf penceresi yeni hâliyle açılır ve onay mesajı gösterilir */
    function showSaved(next: AuthUser, message: string) {
        setUpdatedUser(next);
        setFile(null);
        setError(null);
        setNotice(message);
        setDialog("view");
    }

    // Onay mesajı birkaç saniye sonra kaybolur
    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(null), 4000);
        return () => window.clearTimeout(timer);
    }, [notice]);

    return (
        <div ref={rootRef} className="relative">
            {/* Kullanıcı kartı: telefonda sadece avatar */}
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={open}
                className={cn(
                    "flex items-center gap-2.5 rounded-xl border border-white/15 bg-white/5 p-1 text-left transition-colors sm:py-1.5 sm:pr-3 sm:pl-1.5",
                    "hover:border-white/30 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none",
                    open && "border-white/30 bg-white/10",
                )}
            >
                <PersonAvatar
                    person={user}
                    className="size-8 rounded-lg bg-sidebar-primary text-[12px] tracking-wide text-sidebar-primary-foreground sm:size-9 sm:text-[13px]"
                />
                <span className="hidden min-w-0 flex-col sm:flex">
                    <span className="max-w-[220px] truncate text-sm font-semibold text-white">
                        {fullName}
                    </span>
                    {teamsLabel && (
                        <span title={teamsLabel} className="max-w-[220px] truncate text-xs text-sidebar-foreground/70">
                            {teamsLabel}
                        </span>
                    )}
                </span>
                <ChevronDown
                    className={cn(
                        "hidden size-4 shrink-0 text-sidebar-foreground/70 transition-transform sm:block",
                        open && "rotate-180",
                    )}
                    aria-hidden
                />
            </button>

            {open && (
                <div
                    role="menu"
                    aria-label="Hesap menüsü"
                    className="absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg animate-in fade-in slide-in-from-top-1"
                >
                    <MenuLink href={PROFILE_PATH} icon={UserRound}>
                        Profilim
                    </MenuLink>
                    <MenuItem
                        icon={Eye}
                        onClick={() => {
                            setOpen(false);
                            setDialog("view");
                        }}
                    >
                        Fotoğrafı Görüntüle
                    </MenuItem>
                    <MenuItem icon={ImagePlus} onClick={pickFile}>
                        Fotoğrafı Değiştir
                    </MenuItem>
                </div>
            )}

            {/* Bilgisayardan (galeriden) fotoğraf seçimi */}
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
                            <PersonAvatar person={user} className="size-64 text-6xl" />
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
                                    className="h-9 gap-2 text-red-600 hover:text-red-700"
                                >
                                    <Trash2 className="size-4" aria-hidden />
                                    Kaldır
                                </Button>
                            )}
                            <Button type="button" variant={hasPhoto ? "outline" : "default"} onClick={pickFile} className="h-9 gap-2">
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
        </div>
    );
}

function MenuItem({
    icon: Icon,
    onClick,
    children,
}: {
    icon: React.ComponentType<{ className?: string }>;
    onClick: () => void;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            role="menuitem"
            onClick={onClick}
            className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm transition-colors hover:bg-secondary"
        >
            <Icon className="size-4 shrink-0" aria-hidden />
            {children}
        </button>
    );
}

function MenuLink({
    href,
    icon: Icon,
    children,
}: {
    href: string;
    icon: React.ComponentType<{ className?: string }>;
    children: React.ReactNode;
}) {
    return (
        <Link
            href={href}
            role="menuitem"
            className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-sm transition-colors hover:bg-secondary"
        >
            <Icon className="size-4 shrink-0" aria-hidden />
            {children}
        </Link>
    );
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