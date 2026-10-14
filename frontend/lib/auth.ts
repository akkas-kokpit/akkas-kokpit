import { apiFetch } from "@/lib/api";
import {
  clearSession,
  saveSession,
  updateSessionUser,
  type AuthUser,
} from "@/lib/auth-storage";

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

export function getHomePath(user: AuthUser): string {
  if (user.mustChangePassword) {
    return "/sifre-degistir";
  }

  switch (user.role) {
    case "ADMIN":
      return "/admin";
    case "VEHICLE_MANAGER":
      return "/atamalar";
    default:
      return "/panel";
  }
}
