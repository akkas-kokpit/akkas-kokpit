"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Eye, ImagePlus, UserRound } from "lucide-react";

import { useLiveSessionUser } from "@/components/auth/live-session-user";
import { PersonAvatar } from "@/components/person-avatar";
import { useProfilePhotoEditor } from "@/components/profile-photo-editor";
import { cn } from "@/lib/utils";

/** Profil sayfasının adresi */
export const PROFILE_PATH = "/profilim";

/**
 * Üst bardaki kullanıcı kartı. Tıklayınca menü açılır:
 * Profilim, Fotoğrafı Görüntüle, Fotoğrafı Değiştir.
 * Fotoğraf pencereleri Profilim sayfasıyla ortak (useProfilePhotoEditor).
 */
export function UserMenu({ teamsLabel }: { teamsLabel: string }) {
    // Fotoğraf kaydedilince sayfa yenilenmeden güncellenir
    const user = useLiveSessionUser();
    const pathname = usePathname();
    const photo = useProfilePhotoEditor();
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);

    const fullName = `${user.firstName} ${user.lastName}`;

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
                    zoomable={false}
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
                            photo.openViewer();
                        }}
                    >
                        Fotoğrafı Görüntüle
                    </MenuItem>
                    <MenuItem
                        icon={ImagePlus}
                        onClick={() => {
                            setOpen(false);
                            photo.pickFile();
                        }}
                    >
                        Fotoğrafı Değiştir
                    </MenuItem>
                </div>
            )}

            {/* Fotoğraf pencereleri ve dosya seçici */}
            {photo.element}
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