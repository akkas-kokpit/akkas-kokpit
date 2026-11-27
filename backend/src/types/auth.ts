import type { UserRoleValue } from "../utils/user-role.js";
import type { Permission } from "../constants/permissions.js";

export type LoginInput = {
  email: string;
  password: string;
};

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
};

export type AuthUser = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  role: UserRoleValue;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
  /** Kullanıcının aktif modül kodları (örn. ["SATIS"]) */
  modules: string[];
  /** Üyesi ya da yöneticisi olduğu ekiplerin adları (örn. ["OSGB", "KVK"]) */
  teams: string[];
  /** Rollerinden ve kişiye özel izinlerinden gelen geçerli izinler */
  permissions: Permission[];
  /** Kişi kartındaki cinsiyet (MALE / FEMALE); kart yoksa null. Avatar için */
  gender?: string | null;
  /** Profil fotoğrafının adresi (/auth/photos/...); yoksa null */
  photoUrl?: string | null;
};

export type AuthResponse = {
  user: AuthUser;
  accessToken: string;
};

export type AuthProfileResponse = {
  user: AuthUser;
};