import { Prisma } from "../generated/prisma/client.js";

/** Benzersizlik kuralı ihlali (aynı plaka, aynı anda iki atama vb.) */
export function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}
/** Veritabanındaki zaman çakışması kuralına takılan kayıt */
export function isOverlapConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const meta = (error as { meta?: unknown }).meta;
  const text = `${error.message} ${JSON.stringify(meta ?? {})}`;

  return text.includes("_no_overlap") || text.includes("23P01");
}
