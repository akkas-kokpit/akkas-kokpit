import { apiFetch } from "@/lib/api";
import type { AuthUser } from "@/lib/auth-storage";
import type { PersonnelProfile } from "@/lib/personnel";

/**
 * "Mail imzam" sayfası için giriş yapan kişinin güncel bilgileri:
 * - /auth/me: ad, Outlook e-postası, şirket cebi
 * - /personnel/me/profile: unvan (TR / EN). Hassas bilgiler gelmez.
 */
export async function fetchMySignatureData(): Promise<{
  user: AuthUser;
  profile: PersonnelProfile;
}> {
  const [me, mine] = await Promise.all([
    apiFetch<{ user: AuthUser }>("/auth/me"),
    apiFetch<{ profile: PersonnelProfile }>("/personnel/me/profile"),
  ]);
  return { user: me.user, profile: mine.profile };
}
