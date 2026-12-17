/**
 * Firmalar yalnız cari koduyla tanınır: her cari kodu tek firmaya aittir (sunucuda kontrol
 * edildi: hiçbir kod iki grup şirketinde geçmiyor). Excel'deki grup şirketi boş ya da farklı
 * yazılmış olsa da (Grup Şirket Adı, "AKKAŞ OSGB" / "OSGB") kod kayıtlıysa firma kayıtlı
 * olduğu grup şirketiyle eşleşir; yeni kod dosyadaki grup şirketiyle kaydedilir.
 * Firma anahtarı biçimi değişmez (k:<grup şirketi>:<cari kodu>); yalnız grup şirketi koddan bulunur.
 */
import { codeKeyOf, unitKeyOf } from "../utils/cari-code.js";
import type { Db } from "./customer-registry.js";

/** cari kodu → { grup şirketi anahtarı → yazılışı } */
export type KnownCodeUnits = Map<string, Map<string, string | null>>;

export async function knownCodeUnits(db: Db): Promise<KnownCodeUnits> {
  const [balances, codes] = await Promise.all([
    db.receivableBalance.findMany({
      where: { firmKey: { startsWith: "k:" } },
      orderBy: { importId: "desc" },
      distinct: ["firmKey"],
      select: { firmKey: true, unit: true },
    }),
    db.customerCode.findMany({ select: { unit: true, unitKey: true, code: true } }),
  ]);
  const map: KnownCodeUnits = new Map();
  const add = (code: string, unitKey: string, unit: string | null) => {
    const units = map.get(code) ?? new Map<string, string | null>();
    // Cari Borçlar'daki yazılış önce (bakiye satırlarıyla aynı anahtar çıksın)
    if (!units.has(unitKey) || (units.get(unitKey) === null && unit)) units.set(unitKey, unit);
    map.set(code, units);
  };
  for (const b of balances) {
    const m = /^k:([^:]*):(.+)$/.exec(b.firmKey.split("|")[0]);
    if (m) add(m[2], m[1], b.unit?.trim() || null);
  }
  for (const c of codes) add(codeKeyOf(c.code), c.unitKey, c.unit?.trim() || null);
  return map;
}

/** Kod kayıtlı ve tek grup şirketindeyse o grup şirketi; değilse null */
export function unitOfCode(known: KnownCodeUnits, code: string | null | undefined) {
  if (!code?.trim()) return null;
  const units = known.get(codeKeyOf(code));
  if (!units || units.size !== 1) return null;
  const [[unitKey, unit]] = [...units];
  return { unitKey, unit };
}

/** Satırların grup şirketini cari kodundan düzeltir (kayıtlı kodlarda) */
export async function resolveUnitsByCode<T extends { unit: string | null; code: string | null }>(
  db: Db,
  rows: T[],
): Promise<T[]> {
  if (!rows.some((r) => r.code?.trim())) return rows;
  const known = await knownCodeUnits(db);
  return rows.map((r) => {
    const found = unitOfCode(known, r.code);
    if (!found || unitKeyOf(r.unit) === found.unitKey) return r;
    return { ...r, unit: found.unit ?? r.unit };
  });
}
