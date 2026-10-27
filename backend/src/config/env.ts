import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const port = Number(process.env.PORT ?? 4001);
const databaseUrl = process.env.DATABASE_URL;
const jwtSecret = process.env.JWT_SECRET;

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT geçerli bir port numarası olmalıdır.");
}

if (!databaseUrl) {
  throw new Error("DATABASE_URL tanımlı değil. .env dosyasına ekleyin.");
}

if (!jwtSecret) {
  throw new Error("JWT_SECRET tanımlı değil. .env dosyasına ekleyin.");
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port,
  databaseUrl,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "8h",
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:3000",
  initialPassword: process.env.INITIAL_PASSWORD,
  // Personel kartı: TC, IBAN, Gmail şifresi şifrelemesi (32 bayt, base64)
  personnelEncryptionKey: process.env.PERSONNEL_ENCRYPTION_KEY,
};

const adapter = new PrismaPg({
  connectionString: env.databaseUrl,
});

export const prisma = new PrismaClient({
  adapter,
  log: env.nodeEnv === "development" ? ["warn", "error"] : ["error"],
});