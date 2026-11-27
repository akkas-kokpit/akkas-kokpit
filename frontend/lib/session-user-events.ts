import type { AuthUser } from "@/lib/auth-storage";

/**
 * Oturumdaki kullanıcı bilgisi değişince (örn. profil fotoğrafı) yayılan olay.
 * Header, yan menü gibi kullanıcıyı gösteren yerler bunu dinleyip
 * sayfa yenilenmeden güncellenir.
 */
export const SESSION_USER_UPDATED_EVENT = "kokpit:session-user-updated";

export function announceSessionUser(user: AuthUser): void {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
        new CustomEvent<AuthUser>(SESSION_USER_UPDATED_EVENT, { detail: user }),
    );
}