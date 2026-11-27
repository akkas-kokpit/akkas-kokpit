"use client";
import { useEffect, useState } from "react";

import { useSessionUser } from "@/components/auth/route-guard";
import type { AuthUser } from "@/lib/auth-storage";
import { SESSION_USER_UPDATED_EVENT } from "@/lib/session-user-events";

/**
 * useSessionUser ile aynı, ama profil fotoğrafı gibi değişiklikleri
 * sayfa yenilenmeden yansıtır (announceSessionUser ile yayılan olayı dinler).
 */
export function useLiveSessionUser(): AuthUser {
    const sessionUser = useSessionUser();
    const [updated, setUpdated] = useState<AuthUser | null>(null);

    useEffect(() => {
        function onUpdated(event: Event) {
            setUpdated((event as CustomEvent<AuthUser>).detail);
        }
        window.addEventListener(SESSION_USER_UPDATED_EVENT, onUpdated);
        return () => window.removeEventListener(SESSION_USER_UPDATED_EVENT, onUpdated);
    }, []);

    return updated && updated.id === sessionUser.id
        ? { ...sessionUser, ...updated }
        : sessionUser;
}