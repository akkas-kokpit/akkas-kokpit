import { apiFetch } from "@/lib/api";
import { forgetPushSubscription } from "@/lib/push";
import {
  clearSession,
  saveSession,
  updateSessionUser,
  type AuthUser,
} from "@/lib/auth-storage";


import { navigationItems } from "@/app/(dashboard)/_lib/navigation";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";

type LoginResponse = {
  user: AuthUser;
  accessToken: string;
};

type ProfileResponse = {
  user: AuthUser;
};

export async function login(
  email: string,
  password: string,
): Promise<AuthUser> {
  const result = await apiFetch<LoginResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
    skipAuthRedirect: true,
  });

  saveSession(result.user, result.accessToken);

  return result.user;
}

export async function logout(): Promise<void> {
  // Bu cihaz artık bu kişiye bildirim almasın (oturum varken silinmeli)
  await forgetPushSubscription().catch(() => undefined);
  try {
    await apiFetch<null>("/auth/logout", {
      method: "POST",
      skipAuthRedirect: true,
    });
  } catch {
    // Sunucuya ulaşılamasa da yerel oturum temizlenir.
  } finally {
    clearSession();
  }
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<AuthUser> {
  const result = await apiFetch<ProfileResponse>("/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });

  updateSessionUser(result.user);

  return result.user;
}

/**
 * Sunucudaki güncel bilgileri (rol ve izin değişiklikleri dahil) alıp
 * oturuma yazar. Böylece yetki değişikliği için yeniden giriş gerekmez.
 */
export async function refreshSessionUser(): Promise<AuthUser> {
  const result = await apiFetch<ProfileResponse>("/auth/me");

  updateSessionUser(result.user);

  return result.user;
}

/** Bu kişinin girebildiği bir sayfa yoksa gösterilen adres */
export const NO_ACCESS_PATH = "/yetkisiz";

export function getHomePath(user: AuthUser): string {
  if (user.mustChangePassword) {
    return "/sifre-degistir";
  }

  const allowed = navigationItems
    .filter((item) => hasPermission(user, item.permission))
    .map((item) => item.href);

  // Herkes ana sayfayla başlar; ana sayfa izni yoksa Araç Planı'na düşer
  const preferred = ["/anasayfa", "/panel"];

  return (
    preferred.find((href) => allowed.includes(href)) ??
    allowed[0] ??
    NO_ACCESS_PATH
  );
}