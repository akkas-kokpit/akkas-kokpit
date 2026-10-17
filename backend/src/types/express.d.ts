import type { UserRole } from "../generated/prisma/client.js";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: number;
        role: UserRole;
        mustChangePassword: boolean;
        /** Kullanıcının aktif modül kodları (örn. SATIS) */
        modules: string[];
      };
    }
  }
}

export {};