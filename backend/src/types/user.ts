import type { WorkTypeValue } from "./personnel.js";
import type { UserRoleValue } from "../utils/user-role.js";

export type UserListItem = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  /** OSGB giriş kullanıcı adı (OSGB hareketlerini rapora eşlemek için) */
  osgbUsername: string | null;
  /** Şahsi araç plakası (günlük kayıtta "Şahsi araç" için) */
  personalVehiclePlate: string | null;
  personalVehicleModel: string | null;
  role: UserRoleValue;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
};

/** Kişi listesi satırı: çalışma şekli kişi kartındaki İş bilgileri'nden gelir */
export type UserListRow = UserListItem & { workType: WorkTypeValue | null };

export type CreateUserInput = {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  osgbUsername?: string | null;
  personalVehiclePlate?: string | null;
  personalVehicleModel?: string | null;
  role?: UserRoleValue;
  teamIds?: number[];
};

export type UpdateUserInput = {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string | null;
  osgbUsername?: string | null;
  personalVehiclePlate?: string | null;
  personalVehicleModel?: string | null;
  role?: UserRoleValue;
  isActive?: boolean;
  teamIds?: number[];
};
