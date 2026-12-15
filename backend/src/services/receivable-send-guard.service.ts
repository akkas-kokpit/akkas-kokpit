/**
 * WhatsApp gönderim koruması: Meta bir şablonu durdurursa ya da hesabı sınırlarsa
 * gönderim hemen durur. Kapso bu durumlar için ayrı bildirim göndermez; Meta'nın hata
 * kodu ya gönderim anında API yanıtında ya da "iletilemedi" (failed) olayında gelir.
 *
 * - 132015 şablon düşük kalite nedeniyle durduruldu (Meta: 1. kez 3 saat, 2. kez 6 saat)
 * - 132016 şablon kalıcı kapatıldı (yeni şablon gerekir)
 * - 131048 spam koruması (çok engelleme / şikâyet)
 * - 131031 hesap kilitlendi / kısıtlandı
 * - 130429 hız sınırı (kısa bekleme)
 * Engel süresi dolunca kendiliğinden kalkar; yetkili "Engeli kaldır" ile erken kaldırabilir.
 */
import type { Db } from "./customer-registry.js";

type Guard = { scope: "template" | "all"; hours: number; text: string };

export const GUARD_CODES: Record<number, Guard> = {
  132015: { scope: "template", hours: 6, text: "Meta şablonu düşük kalite (engelleme / şikâyet) nedeniyle durdurdu" },
  132016: {
    scope: "template",
    hours: 24 * 30,
    text: "Meta şablonu kalıcı olarak kapattı; Kapso'da yeni şablon açılıp KAPSO_TEMPLATES güncellenmeli",
  },
  131048: { scope: "all", hours: 24, text: "Meta spam koruması: çok engelleme / şikâyet nedeniyle gönderim sınırlandı" },
  131031: { scope: "all", hours: 24, text: "WhatsApp hesabı Meta tarafından kilitlendi / kısıtlandı" },
  130429: { scope: "all", hours: 0.25, text: "Meta hız sınırına takıldı; kısa süre bekleniyor" },
};

/** Bütün gönderim durduğunda atlanan firmanın nedeni bununla başlar (toplu gönderim durur) */
export const SEND_BLOCKED_PREFIX = "WhatsApp gönderimi durduruldu";

/** Hata metnindeki "(kod 132015)" */
export const guardCodeOf = (error: string | null | undefined) => {
  const m = error?.match(/kod (\d+)/);
  const code = m ? Number(m[1]) : null;
  return code && GUARD_CODES[code] ? code : null;
};

export type SendBlock = { id: number; template: string | null; code: number; reason: string; until: string };

export async function activeBlocks(db: Db): Promise<SendBlock[]> {
  const rows = await db.receivableSendBlock.findMany({
    where: { clearedAt: null, until: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: { id: true, template: true, code: true, reason: true, until: true },
  });
  return rows.map((r) => ({ ...r, until: r.until.toISOString() }));
}

/** Hata koduna göre engel yazar (aynı kapsamda açık engel varsa süresini uzatır). Engel yoksa null. */
export async function recordBlock(db: Db, code: number, template: string | null) {
  const g = GUARD_CODES[code];
  if (!g) return null;
  const tpl = g.scope === "all" ? null : template;
  const until = new Date(Date.now() + g.hours * 3_600_000);
  const open = await db.receivableSendBlock.findFirst({
    where: { clearedAt: null, until: { gt: new Date() }, template: tpl, code },
    select: { id: true, until: true },
  });
  if (open) {
    if (open.until < until) await db.receivableSendBlock.update({ where: { id: open.id }, data: { until } });
    return open.id;
  }
  const row = await db.receivableSendBlock.create({
    data: { template: tpl, code, reason: g.text, until },
    select: { id: true },
  });
  console.warn(`[cari-borclar] WhatsApp gönderimi durduruldu (kod ${code}${tpl ? `, şablon ${tpl}` : ""}): ${g.text}`);
  return row.id;
}

export async function clearBlock(db: Db, id: number, userId: number) {
  await db.receivableSendBlock.updateMany({ where: { id, clearedAt: null }, data: { clearedAt: new Date(), clearedById: userId } });
  return activeBlocks(db);
}

/** Bu şablonla gönderilemiyorsa nedeni (label: grup şirketi adı) */
export function blockReason(blocks: SendBlock[], template: string | null, label?: string | null): string | null {
  const all = blocks.find((b) => b.template === null);
  if (all) return `${SEND_BLOCKED_PREFIX}: ${all.reason} (kod ${all.code})`;
  const t = template ? blocks.find((b) => b.template === template) : null;
  return t ? `${label ?? t.template} şablonu durduruldu: ${t.reason} (kod ${t.code})` : null;
}
