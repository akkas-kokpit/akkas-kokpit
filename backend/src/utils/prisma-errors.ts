import { Prisma } from "../generated/prisma/client.js";

/** Benzersizlik kuralı ihlali (aynı plaka, aynı anda iki atama vb.) */
export function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}
