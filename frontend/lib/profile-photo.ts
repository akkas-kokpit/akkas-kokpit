import { apiFetch } from "@/lib/api";
import { updateSessionUser, type AuthUser } from "@/lib/auth-storage";

type ProfileResponse = { user: AuthUser };

/** Kırpılmış profil fotoğrafını yükler; oturumdaki kullanıcı güncellenir. */
export async function uploadProfilePhoto(photo: Blob): Promise<AuthUser> {
    const form = new FormData();
    form.append("file", photo, "profil.jpg");

    const result = await apiFetch<ProfileResponse>("/auth/me/photo", {
        method: "PUT",
        body: form,
    });

    updateSessionUser(result.user);
    return result.user;
}

/** Profil fotoğrafını kaldırır; kişi tekrar cinsiyet avatarına döner. */
export async function removeProfilePhoto(): Promise<AuthUser> {
    const result = await apiFetch<ProfileResponse>("/auth/me/photo", {
        method: "DELETE",
    });

    updateSessionUser(result.user);
    return result.user;
}