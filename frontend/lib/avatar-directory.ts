"use client";
import { useEffect, useSyncExternalStore } from "react";

import { apiFetch } from "@/lib/api";
import type { AuthUser } from "@/lib/auth-storage";
import { SESSION_USER_UPDATED_EVENT } from "@/lib/session-user-events";

/**
 * Avatar rehberi: herkesin profil fotoğrafı ve cinsiyeti (avatar seçimi için).
 * Liste bir kez çekilir, hafızada tutulur ve 5 dakikada bir yenilenir.
 * Böylece zimmet, raporlar, yetkilendirme gibi sayfalar kendi backend'lerine
 * dokunmadan, sadece kişinin id'siyle doğru avatarı gösterebilir.
 */
export type AvatarEntry = {
    id: number;
    photoUrl: string | null;
    gender: string | null;
};

const REFRESH_MS = 5 * 60_000;
/** İstek başarısız olursa bu kadar sonra tekrar denenir */
const RETRY_MS = 30_000;

let entries = new Map<number, AvatarEntry>();
let version = 0;
let nextLoadAt = 0;
let loading: Promise<void> | null = null;
let bound = false;
const listeners = new Set<() => void>();

function emit() {
    version += 1;
    listeners.forEach((listener) => listener());
}

function load(): Promise<void> {
    if (loading) return loading;
    if (Date.now() < nextLoadAt) return Promise.resolve();

    loading = (async () => {
        try {
            const result = await apiFetch<{ avatars: AvatarEntry[] }>("/users/avatars");
            entries = new Map(result.avatars.map((entry) => [entry.id, entry]));
            nextLoadAt = Date.now() + REFRESH_MS;
            emit();
        } catch {
            // Rehber gelmezse avatarlar baş harfle görünmeye devam eder; biraz sonra tekrar denenir
            nextLoadAt = Date.now() + RETRY_MS;
        } finally {
            loading = null;
        }
    })();

    return loading;
}

function bindOnce() {
    if (bound || typeof window === "undefined") return;
    bound = true;

    // Kendi fotoğrafını değiştiren kişi: rehber beklemeden hemen güncellenir
    window.addEventListener(SESSION_USER_UPDATED_EVENT, (event) => {
        const user = (event as CustomEvent<AuthUser>).detail;
        entries = new Map(entries);
        entries.set(user.id, {
            id: user.id,
            photoUrl: user.photoUrl ?? null,
            gender: user.gender ?? null,
        });
        emit();
    });

    // Başkalarının değişiklikleri için ara ara yenile (sadece ekranda avatar varken)
    window.setInterval(() => {
        if (listeners.size > 0) void load();
    }, REFRESH_MS);
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** Kişinin rehberdeki kaydı (fotoğraf + cinsiyet). Rehber henüz gelmediyse undefined. */
export function useAvatarEntry(id: number | null | undefined): AvatarEntry | undefined {
    useSyncExternalStore(subscribe, () => version, () => 0);

    useEffect(() => {
        if (id == null) return;
        bindOnce();
        void load();
    }, [id]);

    return id == null ? undefined : entries.get(id);
}