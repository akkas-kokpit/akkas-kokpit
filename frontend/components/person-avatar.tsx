"use client";
import { useState } from "react";
import { API_URL } from "@/lib/api";
import { cn } from "@/lib/utils";

/** E = erkek, K = kadın */
export type Gender = "E" | "K";

export type AvatarPerson = {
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
 */
export function PersonAvatar({
    person,
    className,
}: {
    person: AvatarPerson;
    /** Boyut ve yazı büyüklüğü, örn. "size-6 text-[10px]" */
    className?: string;
}) {
    const [failed, setFailed] = useState<string[]>([]);
    const inactive = person.isActive === false;

    const gender = normalizeGender(person.gender);
    const src =
        [photoSrc(person.photoUrl), gender ? GENDER_AVATARS[gender] : null].find(
            (url): url is string => !!url && !failed.includes(url),
        ) ?? null;

    if (src) {
        return (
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
                    className,
                )}
            />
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