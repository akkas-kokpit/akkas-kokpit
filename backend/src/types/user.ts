import type { UserRoleValue } from "../utils/user-role.js";

export type UserListItem = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  role: UserRoleValue;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
};

export type CreateUserInput = {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  role?: UserRoleValue;
  teamIds?: number[];
};

export type UpdateUserInput = {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string | null;
  role?: UserRoleValue;
  isActive?: boolean;
  teamIds?: number[];
};
