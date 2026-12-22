import { apiFetch } from "@/lib/api";
import type { UserRole } from "@/lib/auth-storage";
import type { WorkType } from "@/lib/personnel";

/** Kişinin ekibi (departmanı). isManager: kişi bu ekibin yöneticisi */
export type PersonTeam = {
  id: number;
  name: string;
  isManager: boolean;
};

export type Person = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  /** Şahsi araç: günlük kayıtta "Şahsi araç" seçilince plaka buradan gelir */
  personalVehiclePlate: string | null;
  personalVehicleModel: string | null;
  phone: string | null;
  /** OSGB (web/mobil) giriş kullanıcı adı; OSGB hareketleri bu kişinin raporuna düşer */
  osgbUsername: string | null;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  /** Sadece kişi listesinde gelir; ekleme/güncelleme yanıtlarında yoktur. */
  teams?: PersonTeam[];
  /** Çalışma şekli (kişi kartı > İş bilgileri). Sadece kişi listesinde gelir. */
  workType?: WorkType | null;
  /** Kişi kartındaki cinsiyet (MALE / FEMALE). Avatar için, sadece kişi listesinde gelir. */
  gender?: string | null;
  /** Yüklediği profil fotoğrafının adresi; yoksa avatar gösterilir. Sadece kişi listesinde gelir. */
  photoUrl?: string | null;
};

export type PersonInput = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  /** Boş bırakılırsa (null) OSGB eşleştirmesi kaldırılır */
  osgbUsername: string | null;
  /** Boş bırakılırsa (null) şahsi araç bilgisi silinir */
  personalVehiclePlate: string | null;
  personalVehicleModel: string | null;
  role: UserRole;
  /**
   * Kişinin ekipleri (modülleri). Gönderilmezse ekipler değişmez,
   * boş liste ekiplerin hepsini kaldırır. Yöneticilik (isManager) korunur.
   */
  teamIds?: number[];
};

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Admin",
  VEHICLE_MANAGER: "Araç yöneticisi",
  USER: "Çalışan",
};

export async function fetchUsers(): Promise<Person[]> {
  const result = await apiFetch<{ users: Person[] }>("/users");
  return result.users;
}

export async function createUser(input: PersonInput): Promise<Person> {
  const result = await apiFetch<{ user: Person }>("/users", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return result.user;
}

export async function updateUser(
  id: number,
  input: Partial<PersonInput & { isActive: boolean }>,
): Promise<Person> {
  const result = await apiFetch<{ user: Person }>(`/users/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return result.user;
}

export async function resetUserPassword(id: number): Promise<Person> {
  const result = await apiFetch<{ user: Person }>(
    `/users/${id}/reset-password`,
    {
      method: "POST",
    },
  );
  return result.user;
}

export function fullName(person: { firstName: string; lastName: string }) {
  return `${person.firstName} ${person.lastName}`;
}