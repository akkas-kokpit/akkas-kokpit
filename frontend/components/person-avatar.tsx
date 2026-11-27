"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { API_URL } from "@/lib/api";
import { useAvatarEntry } from "@/lib/avatar-directory";
import { cn } from "@/lib/utils";

/** E = erkek, K = kadın */
export type Gender = "E" | "K";

export type AvatarPerson = {
    /**
     * Kişinin id'si. Verilirse fotoğraf ve cinsiyet avatar rehberinden bulunur;
     * sayfanın kendi verisinde photoUrl / gender olmasına gerek kalmaz.
     */
    id?: number | null;
    firstName?: string | null;
    lastName?: string | null;
    fullName?: string | null;
    /** Kişi kartındaki cinsiyet: "MALE"/"FEMALE", "ERKEK"/"KADIN", "E"/"K" hepsi tanınır */
    gender?: string | null;
    /** Kişinin yüklediği profil fotoğrafı (yoksa null) */
    photoUrl?: string | null;
    isActive?: boolean;
};

const GENDER_AVATARS: Record<Gender, string> = {
    E: "/avatars/erkek.png",
    K: "/avatars/kadin.png",
};

/** Backend fotoğraf yolunu "/auth/photos/..." diye verir; API adresinin arkasına eklenir */
export function photoSrc(photoUrl: string | null | undefined): string | null {
    if (!photoUrl) return null;
    return /^https?:\/\//.test(photoUrl) ? photoUrl : `${API_URL}${photoUrl}`;
}

function normalizeGender(value: unknown): Gender | null {
    const v = String(value ?? "").trim().toLocaleUpperCase("tr-TR");
    if (["E", "M", "MALE", "ERKEK"].includes(v)) return "E";
    if (["K", "F", "FEMALE", "KADIN"].includes(v)) return "K";
    return null;
}

/** "Av.", "Dr." gibi unvanlar baş harfe dahil edilmez */
const TITLE_PREFIX = /^(?:(?:av|dr|op|uzm|prof|doç|müh|yrd)\.\s*)+/i;

function nameOf(person: AvatarPerson) {
    return (
        person.fullName ??
        [person.firstName, person.lastName].filter(Boolean).join(" ")
    ).trim();
}

/** İlk ad + soyad: "Ayşe Zilan ÇILĞI" → "AÇ" */
export function avatarInitials(name: string) {
    const parts = name.replace(TITLE_PREFIX, "").split(/\s+/).filter(Boolean);
    const picked = parts.length > 1 ? [parts[0]!, parts[parts.length - 1]!] : parts;
    return picked.map((part) => part[0]!.toLocaleUpperCase("tr-TR")).join("");
}

/**
 * Kişi avatarı. Gösterim sırası:
 *   1) kişinin yüklediği fotoğraf
 *   2) cinsiyete göre erkek / kadın avatarı
 *   3) baş harfler
 * Fotoğraf yüklenemezse (silinmiş, bozuk link) otomatik olarak bir sonrakine geçer.
 * Sadece id verilmesi yeterli: <PersonAvatar person={{ id, firstName, lastName }} />
 *
 * Kişinin yüklediği bir profil fotoğrafı varsa avatara tıklanınca fotoğraf
 * büyük olarak açılır (Instagram'daki gibi). Avatar ve baş harflerde açılmaz.
 */
export function PersonAvatar({
    person,
    className,
    zoomable = true,
}: {
    person: AvatarPerson;
    /** Boyut ve yazı büyüklüğü, örn. "size-6 text-[10px]" */
    className?: string;
    /** false: tıklayınca fotoğraf büyümesin (örn. menü açan butonun içindeyse) */
    zoomable?: boolean;
}) {
    const [failed, setFailed] = useState<string[]>([]);
    const [zoomed, setZoomed] = useState(false);
    const inactive = person.isActive === false;

    // Sayfanın kendi verisi öncelikli; yoksa avatar rehberinden
    const entry = useAvatarEntry(person.id);
    const photoUrl = person.photoUrl !== undefined ? person.photoUrl : entry?.photoUrl;
    const gender = normalizeGender(person.gender ?? entry?.gender);
    const src =
        [photoSrc(photoUrl), gender ? GENDER_AVATARS[gender] : null].find(
            (url): url is string => !!url && !failed.includes(url),
        ) ?? null;

    if (src) {
        // Sadece kişinin kendi yüklediği fotoğraf büyütülür
        const canZoom = zoomable && src === photoSrc(photoUrl);
        const name = nameOf(person);

        const image = (
            // eslint-disable-next-line @next/next/no-img-element -- yüklenen fotoğraflar API'den gelir
            <img
                src={src}
                alt=""
                aria-hidden
                loading="lazy"
                decoding="async"
                onError={() => setFailed((list) => [...list, src])}
                className={cn(
                    "shrink-0 rounded-full bg-accent object-cover",
                    inactive && "opacity-50 grayscale",
                    canZoom && "cursor-zoom-in transition-opacity hover:opacity-90",
                    className,
                )}
            />
        );

        if (!canZoom) return image;

        function open(event: React.SyntheticEvent) {
            // Avatar bir satırın / butonun içindeyse o da tıklanmış sayılmasın
            event.preventDefault();
            event.stopPropagation();
            setZoomed(true);
        }

        return (
            <>
                <span
                    role="button"
                    tabIndex={0}
                    aria-label={name ? `${name} profil fotoğrafını büyüt` : "Profil fotoğrafını büyüt"}
                    title={name || undefined}
                    onClick={open}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") open(event);
                    }}
                    className="inline-flex shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {image}
                </span>
                {zoomed && <PhotoLightbox src={src} name={name} onClose={() => setZoomed(false)} />}
            </>
        );
    }

    return (
        <span
            aria-hidden
            className={cn(
                "flex shrink-0 items-center justify-center rounded-full font-semibold",
                inactive ? "bg-secondary text-subtle" : "bg-accent text-accent-foreground",
                className,
            )}
        >
            {avatarInitials(nameOf(person))}
        </span>
    );
}

/** Profil fotoğrafını ekranın ortasında büyük gösterir; Esc, arka plan ya da ✕ ile kapanır */
function PhotoLightbox({
    src,
    name,
    onClose,
}: {
    src: string;
    name: string;
    onClose: () => void;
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
        <div
            role="dialog"
            aria-modal="true"
            aria-label={name ? `${name} profil fotoğrafı` : "Profil fotoğrafı"}
            className="fixed inset-0 z-[80] flex items-center justify-center p-6"
            onClick={(event) => {
                event.stopPropagation();
                onClose();
            }}
        >
            <div className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-in fade-in" />
            <figure
                className="relative flex flex-col items-center gap-4 animate-in fade-in zoom-in-95"
                onClick={(event) => event.stopPropagation()}
            >
                {/* eslint-disable-next-line @next/next/no-img-element -- yüklenen fotoğraflar API'den gelir */}
                <img
                    src={src}
                    alt={name ? `${name} profil fotoğrafı` : "Profil fotoğrafı"}
                    className="size-[min(80vw,420px)] rounded-full object-cover shadow-2xl ring-4 ring-white/20"
                />
                {name && (
                    <figcaption className="text-base font-semibold text-white drop-shadow">{name}</figcaption>
                )}
            </figure>
            <button
                type="button"
                onClick={(event) => {
                    event.stopPropagation();
                    onClose();
                }}
                aria-label="Kapat"
                className="absolute top-4 right-4 flex size-10 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
                <X className="size-5" aria-hidden />
            </button>
        </div>,
        document.body,
    );
}