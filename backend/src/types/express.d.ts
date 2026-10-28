import type { UserRole } from "../generated/prisma/client.js";
import type { Permission } from "../constants/permissions.js";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: number;
        role: UserRole;
        mustChangePassword: boolean;
        /** Kullanıcının aktif modül kodları (örn. SATIS) */
        modules: string[];
                /** Rollerinden ve kişiye özel izinlerinden gelen geçerli izinler */
        permissions: Permission[];
      };
    }
  }
}

export {};