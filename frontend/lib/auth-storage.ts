export type UserRole = "ADMIN" | "VEHICLE_MANAGER" | "USER";

export interface AuthUser {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
  /** Atanmış modül kodları (örn. ["SATIS"]). Eski oturumlarda olmayabilir. */
  modules?: string[];
  /** Üyesi ya da yöneticisi olduğu ekiplerin adları. Eski oturumlarda olmayabilir. */
  teams?: string[];
  /** Rollerinden ve kişiye özel izinlerinden gelen izinler. Eski oturumlarda olmayabilir. */
  permissions?: string[];
  /** Kişi kartındaki cinsiyet (MALE / FEMALE): avatar seçimi için */
  gender?: string | null;
  /** Yüklediği profil fotoğrafının adresi; yoksa avatar gösterilir */
  photoUrl?: string | null;
}
const SESSION_KEY = "kokpit-session";
const ACCESS_TOKEN_KEY = "kokpit-access-token";

export function saveSession(user: AuthUser, accessToken: string): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
}

export function updateSessionUser(user: AuthUser): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(user));
}

export function getSessionUser(): AuthUser | null {
  if (typeof window === "undefined") {
    return null;
  }

  const session = localStorage.getItem(SESSION_KEY);

  if (!session) {
    return null;
  }

  try {
    return JSON.parse(session) as AuthUser;
  } catch {
    clearSession();
    return null;
  }
}

export function getAccessToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function clearSession(): void {
  if (typeof window === "undefined") {
    return;
  }

  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  // "Sonra oku" denen duyurular yeni girişte yine açılsın (_components/announcements.tsx)
  try {
    sessionStorage.removeItem("kokpit:announcements-postponed");
  } catch {
    // Tarayıcı izin vermezse sorun değil
  }
}