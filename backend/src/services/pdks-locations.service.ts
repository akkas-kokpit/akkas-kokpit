import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";

/**
 * ÇSYS QR lokasyonları (Hesap Yönetimi > QR Lokasyonları).
 *
 * QR kodları sabittir (sunucu .env: PDKS_QR_CODE / PDKS_QR_OUT_CODE) ve
 * değişmez. Burada yalnızca QR'ın geçerli olduğu konumlar yönetilir: QR okutan
 * kişi aktif lokasyonlardan birinin yarıçapı içinde olmalıdır. Hiç aktif
 * lokasyon yoksa .env'deki ofis konumları (PDKS_OFFICE_*, PDKS_SECOND_OFFICE_*)
 * kullanılır; böylece sayfaya geçiş sırasında QR okutma kesilmez.
 */

export type PdksLocationInput = {
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  isActive?: boolean;
};

export type PdksArea = { name: string; latitude: number; longitude: number; radiusMeters: number };

const MIN_RADIUS = 20;
const MAX_RADIUS = 5000;

function badRequest(message: string): never {
  throw new AppError(message, { statusCode: 400, code: "PDKS_LOCATION_INVALID" });
}

function parseInput(body: unknown, partial: boolean): Partial<PdksLocationInput> {
  const input = (body ?? {}) as Record<string, unknown>;
  const out: Partial<PdksLocationInput> = {};

  if (input.name !== undefined || !partial) {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name || name.length > 100) badRequest("Lokasyon adı 1–100 karakter olmalı.");
    out.name = name;
  }
  if (input.latitude !== undefined || !partial) {
    const latitude = Number(input.latitude);
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) badRequest("Enlem -90 ile 90 arasında olmalı.");
    out.latitude = latitude;
  }
  if (input.longitude !== undefined || !partial) {
    const longitude = Number(input.longitude);
    if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) badRequest("Boylam -180 ile 180 arasında olmalı.");
    out.longitude = longitude;
  }
  if (input.radiusMeters !== undefined || !partial) {
    const radius = Number(input.radiusMeters);
    if (!Number.isInteger(radius) || radius < MIN_RADIUS || radius > MAX_RADIUS) {
      badRequest(`Yarıçap ${MIN_RADIUS}–${MAX_RADIUS} metre arasında tam sayı olmalı.`);
    }
    out.radiusMeters = radius;
  }
  if (input.isActive !== undefined) {
    if (typeof input.isActive !== "boolean") badRequest("Durum geçersiz.");
    out.isActive = input.isActive;
  }
  return out;
}

function parseId(raw: unknown): number {
  const id = Number(raw);
  if (typeof raw !== "string" || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(id) || id > 2_147_483_647) {
    badRequest("Geçersiz lokasyon.");
  }
  return id;
}

async function requireLocation(id: number) {
  const location = await prisma.pdksLocation.findUnique({ where: { id } });
  if (!location) {
    throw new AppError("Lokasyon bulunamadı.", { statusCode: 404, code: "PDKS_LOCATION_NOT_FOUND" });
  }
  return location;
}

const validCoordinate = (value: number, limit: number) => Number.isFinite(value) && Math.abs(value) <= limit;

/** Sunucu .env'deki ofis konumları (yedek; sayfada "listeye aktar" için gösterilir) */
export function envOfficeAreas(): PdksArea[] {
  const areas: PdksArea[] = [];
  const read = (prefix: string, name: string) => {
    const latitude = Number(process.env[`${prefix}_LATITUDE`]?.trim() || NaN);
    const longitude = Number(process.env[`${prefix}_LONGITUDE`]?.trim() || NaN);
    const radius = Number(process.env[`${prefix}_RADIUS_METERS`]?.trim() || NaN);
    if (validCoordinate(latitude, 90) && validCoordinate(longitude, 180) && Number.isFinite(radius) && radius > 0) {
      areas.push({ name, latitude, longitude, radiusMeters: Math.round(radius) });
    }
  };
  read("PDKS_OFFICE", "Ofis 1");
  read("PDKS_SECOND_OFFICE", "Ofis 2");
  return areas;
}

/**
 * QR okutmada kontrol edilecek konumlar: aktif lokasyonlar; hiç yoksa .env'deki
 * ofis konumları. source sayfada hangisinin geçerli olduğunu göstermek içindir.
 */
export async function activeAreas(): Promise<{ source: "PAGE" | "ENV"; areas: PdksArea[] }> {
  const locations = await prisma.pdksLocation.findMany({
    where: { isActive: true },
    select: { name: true, latitude: true, longitude: true, radiusMeters: true },
  });
  return locations.length > 0
    ? { source: "PAGE", areas: locations }
    : { source: "ENV", areas: envOfficeAreas() };
}

export async function listLocations() {
  const [locations, active] = await Promise.all([
    prisma.pdksLocation.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] }),
    activeAreas(),
  ]);
  return { locations, source: active.source, envOffices: envOfficeAreas() };
}

export function createLocation(body: unknown) {
  const data = parseInput(body, false) as PdksLocationInput;
  return prisma.pdksLocation.create({ data: { ...data, isActive: data.isActive ?? true } });
}

/** .env'deki ofis konumlarını listeye ekler (aynı ada sahip olan atlanır) */
export async function importEnvOffices() {
  const existing = new Set(
    (await prisma.pdksLocation.findMany({ select: { name: true } })).map((l: { name: string }) => l.name),
  );
  const toAdd = envOfficeAreas().filter((area) => !existing.has(area.name));
  if (toAdd.length > 0) {
    await prisma.pdksLocation.createMany({ data: toAdd.map((area) => ({ ...area, isActive: true })) });
  }
  return { added: toAdd.length };
}

export async function updateLocation(rawId: unknown, body: unknown) {
  const id = parseId(rawId);
  await requireLocation(id);
  return prisma.pdksLocation.update({ where: { id }, data: parseInput(body, true) });
}

export async function deleteLocation(rawId: unknown) {
  const id = parseId(rawId);
  await requireLocation(id);
  await prisma.pdksLocation.delete({ where: { id } });
}
