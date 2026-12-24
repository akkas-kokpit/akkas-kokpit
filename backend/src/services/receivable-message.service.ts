/**
 * Cari Borçlar ↔ Kapso (WhatsApp).
 *
 * Gönderim
 * - Yalnızca kuralın "Mesaj gidecek" ya da "Bugün hatırlatılacak" dediği firmalara
 *   (receivable-collection.service.ts → decide). Bir istekte en fazla MAX_PER_SEND firma.
 * - Kapso'nun Meta uyumlu API'si: POST {KAPSO_API_BASE}/{KAPSO_PHONE_NUMBER_ID}/messages,
 *   başlık X-API-Key. Onaylı şablon (UTILITY) gönderilir.
 * - Her grup şirketinin kendi şablonu var (IBAN'ı ve "Akkaş OSGB'den size ulaşıyoruz"
 *   cümlesi şablonun sabit metninde). Eşleşme .env'de:
 *     KAPSO_TEMPLATES=OSGB=osgb_bakiye_v2,AKER=aker_bakiye,…
 *   (sol taraf bakiye Excel'indeki grup şirketi adı; büyük/küçük harf ve Türkçe harf farkı önemsiz)
 * - Firmanın borcu olan her grup şirketi için ayrı mesaj gider, o şirketin bakiyesiyle.
 *   "Mesaj gidecek" firmada yalnız kendi bakiyesi kurala uyan şirketin mesajı gider
 *   (≥ en az tutar ya da ≥ en az ay); "Bugün hatırlatılacak"ta borcu olan her şirketin.
 *   Gövde değişkenleri: {{1}} firma ünvanı · {{2}} bakiye ("12.450" ya da "12.450,50"; TL metinde)
 *   Şablonu tanımlı olmayan ya da grup şirketi belirtilmemiş borca mesaj gitmez (atlandı).
 * - "Bugün hatırlatılacak" firmalara da aynı şablonlar gider; tek seferlik
 *   hatırlatma "gönderildi" (SENT) olur.
 * - Cevaplar Kapso'nun ekranından yazılır; Kokpit yalnızca izler.
 * - Test modu: KAPSO_TEST_TO=905XXXXXXXXX doluysa bütün mesajlar (şablon ve serbest cevap)
 *   firmanın numarasına değil yalnız bu numaraya gider (MAIL_TEST_TO gibi). Bir seferde en
 *   fazla TEST_MAX_PER_SEND firma; toplu gönderim kapalı. Kayıtta gidilen numara (test) yazılır,
 *   böylece test numarasından gelen cevap o firmaya bağlanır.
 *
 * Webhook (POST /api/kapso/webhook, Kapso'da telefon numarasının webhook'u)
 * - İmza: X-Webhook-Signature = HMAC-SHA256(ham gövde, KAPSO_WEBHOOK_SECRET), hex.
 * - whatsapp.message.sent / delivered / read / failed → mesaj durumu (wamid ile).
 *   Kokpit'ten gitmemiş giden mesaj = Kapso'nun ekranından elle yazılan cevap: firmanın
 *   konuşmasına eklenir (manual; kural ve 15 gün sayımına girmez) ve o firmanın
 *   bekleyen cevapları "Kapso'dan yanıtlandı" olarak işlenir.
 * - whatsapp.message.received → firmaya bağlanır (önce o numaraya giden son mesaj,
 *   yoksa son yüklemedeki cep numarası). Şablondaki hızlı cevap butonları:
 *   "Ödeme yaptım" → PAID_CLAIM, "Beni arayın" → CALL_ME, "Ekstre istiyorum" → STATEMENT.
 *   İşlenmemiş cevap varken o firmaya yeni mesaj gitmez.
 * - Toplu (batched) gövde desteklenir. Aynı olay iki kez gelirse wamid tekil olduğu için tekrar yazılmaz.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";

import { AppError } from "../errors/app-error.js";
import type { OutboundStatus, Prisma, PrismaClient, ReplyAction } from "../generated/prisma/client.js";
import { normalizeSearch } from "../utils/customer-search.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { todayInIstanbul } from "../utils/istanbul-date.js";
import type { Db } from "./customer-registry.js";
import { activeBlocks, blockReason, GUARD_CODES, recordBlock } from "./receivable-send-guard.service.js";
import {
  decide,
  DEFAULT_FIRM_STATE,
  effectiveBalance,
  paymentsRecent,
  paymentsThisMonth,
  firmRefOf,
  guessMediaType,
  trMobile,
  handlePendingReplies,
  MEDIA_TYPES,
  type MediaType,
  phonesOfFirm,
  getRuleSettings,
  loadFirmStates,
  reminderDate,
} from "./receivable-collection.service.js";
import { isFirmRef } from "../utils/cari-code.js";
import { RECEIVABLE_IMAGE_MAX, receivableMediaKind, receivableMediaPath } from "../utils/receivable-media-storage.js";

/* =================================================================
 * Ayarlar (.env)
 * ================================================================= */

/** Grup şirketi adını eşleştirme için sadeleştirir: "Danışmanlık" = "DANISMANLIK" */
export function unitKey(unit: string): string {
  return unit
    .trim()
    .toLocaleUpperCase("tr-TR")
    .replace(/İ/g, "I")
    .replace(/Ş/g, "S")
    .replace(/Ğ/g, "G")
    .replace(/Ü/g, "U")
    .replace(/Ö/g, "O")
    .replace(/Ç/g, "C")
    .replace(/\s+/g, " ");
}

/** "OSGB=osgb_bakiye_v2, AKER=aker_bakiye" → { OSGB: "osgb_bakiye_v2", AKER: "aker_bakiye" } */
export function parseTemplates(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(/[,;\n]/)) {
    const i = part.indexOf("=");
    if (i < 1) continue;
    const unit = unitKey(part.slice(0, i));
    const name = part.slice(i + 1).trim();
    if (unit && /^[a-z0-9_]{1,512}$/.test(name)) out[unit] = name;
  }
  return out;
}

export function templateFor(unit: string | null): string | null {
  if (!unit) return null;
  return kapsoConfig().templates[unitKey(unit)] ?? null;
}

export function kapsoConfig() {
  return {
    apiKey: process.env.KAPSO_API_KEY ?? "",
    phoneNumberId: process.env.KAPSO_PHONE_NUMBER_ID ?? "",
    webhookSecret: process.env.KAPSO_WEBHOOK_SECRET ?? "",
    apiBase: (process.env.KAPSO_API_BASE ?? "https://api.kapso.ai/meta/whatsapp/v24.0").replace(/\/$/, ""),
    templates: parseTemplates(process.env.KAPSO_TEMPLATES ?? ""),
    language: process.env.KAPSO_TEMPLATE_LANG ?? "tr",
    testTo: testNumber(process.env.KAPSO_TEST_TO),
  };
}

/** Test modu numarası: "0532 123 45 67", "+90 532…" → 905321234567; geçersizse boş */
export function testNumber(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("0")) d = `90${d.slice(1)}`;
  if (d.length === 10 && d.startsWith("5")) d = `90${d}`;
  if (!/^905\d{9}$/.test(d)) {
    console.warn("[cari-borclar] KAPSO_TEST_TO geçerli bir cep numarası değil; gönderim kapalı tutuluyor");
    return "invalid";
  }
  return d;
}

/** Test modunda bir istekte en fazla bu kadar firma */
export const TEST_MAX_PER_SEND = 3;

export function kapsoStatus() {
  const c = kapsoConfig();
  return {
    // Test numarası yazılmış ama geçersizse yanlışlıkla gerçek firmaya gitmesin: gönderim kapalı
    canSend: !!(c.apiKey && c.phoneNumberId) && c.testTo !== "invalid",
    webhook: !!c.webhookSecret,
    templates: c.templates,
    /** Test modu: mesajlar yalnız bu numaraya gider */
    testTo: c.testTo === "invalid" ? null : c.testTo,
  };
}

/* =================================================================
 * Gönderim
 * ================================================================= */

const MAX_PER_SEND = 300;
const CONCURRENCY = 5;

/** 1250 → "1.250", 1250.5 → "1.250,50" */
export const moneyText = (n: number) =>
  n.toLocaleString("tr-TR", Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const DAILY_LIMIT_REASON = "Günlük WhatsApp sınırı doldu";

/** Son 24 saatte Kokpit'ten şablon giden (iletilemeyenler hariç) farklı numaralar */
export async function recentTemplatePhones(db: Db) {
  const rows = await db.receivableMessage.findMany({
    where: { manual: false, status: { not: "FAILED" }, sentAt: { gte: new Date(Date.now() - 24 * 3_600_000) } },
    select: { phone: true },
    distinct: ["phone"],
  });
  return new Set(rows.map((r) => r.phone));
}

export type SendResult = {
  sent: number;
  failed: { title: string; error: string }[];
  skipped: { title: string; reason: string }[];
};

/** Kapso'ya tek şablon mesajı. Başarılıysa wamid döner. */
async function postTemplate(
  to: string,
  template: string,
  params: string[],
): Promise<{ ok: true; wamid: string } | { ok: false; error: string; code?: number }> {
  const c = kapsoConfig();
  try {
    const response = await fetch(`${c.apiBase}/${c.phoneNumberId}/messages`, {
      method: "POST",
      headers: { "X-API-Key": c.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: template,
          language: { code: c.language },
          components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }],
        },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await response.json().catch(() => null)) as {
      messages?: { id?: string }[];
      error?: { message?: string; error_user_msg?: string; code?: number };
    } | null;
    const wamid = body?.messages?.[0]?.id;
    if (response.ok && wamid) return { ok: true, wamid };
    const err = body?.error;
    return {
      ok: false,
      error: (err?.error_user_msg || err?.message || `Kapso ${response.status} döndü`).slice(0, 500) +
        (err?.code ? ` (kod ${err.code})` : ""),
      code: err?.code,
    };
  } catch (error) {
    return { ok: false, error: `Kapso'ya ulaşılamadı: ${error instanceof Error ? error.message : "bilinmeyen hata"}` };
  }
}

/**
 * Seçilen firmalara şablon gönderir. Kural yeniden hesaplanır: ekran açıkken
 * başka biri gönderdiyse ya da cevap geldiyse o firma atlanır.
 */
export async function sendReceivableMessages(
  prisma: PrismaClient,
  firmRefs: string[],
  userId: number,
  /** Yalnız bu grup şirketlerinin borçlarına (şirket sayfasından gönderim); boşsa hepsi */
  onlyUnits: string[] | null = null,
  /** "Beklemeyi kaldır": 15 günlük tekrar bekleme süresini yok say (aynı gün ikinci mesaj yine gitmez) */
  force = false,
): Promise<SendResult> {
  if (!kapsoStatus().canSend) {
    throw new AppError(
      "Kapso bağlantısı ayarlanmamış (KAPSO_API_KEY, KAPSO_PHONE_NUMBER_ID). Sunucu .env dosyasına eklenmeli.",
      { statusCode: HTTP_STATUS.SERVICE_UNAVAILABLE, code: "KAPSO_NOT_CONFIGURED" },
    );
  }
  const refs = [...new Set(firmRefs)].filter((r) => isFirmRef(r));
  if (refs.length === 0) {
    throw new AppError("Gönderilecek firma seçilmedi.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "NO_FIRMS" });
  }
  const testTo = kapsoStatus().testTo;
  if (testTo && refs.length > TEST_MAX_PER_SEND) {
    throw new AppError(
      `Test modu açık (mesajlar yalnız +${testTo} numarasına gider): bir seferde en fazla ${TEST_MAX_PER_SEND} firma seçin.`,
      { statusCode: HTTP_STATUS.BAD_REQUEST, code: "TEST_MODE_LIMIT" },
    );
  }
  if (refs.length > MAX_PER_SEND) {
    throw new AppError(`Bir seferde en fazla ${MAX_PER_SEND} firmaya gönderilebilir.`, {
      statusCode: HTTP_STATUS.BAD_REQUEST,
      code: "TOO_MANY_FIRMS",
    });
  }

  const last = await prisma.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true, createdAt: true } });
  if (!last) throw new AppError("Önce bakiye listesi yüklenmeli.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "NO_IMPORT" });

  const balances = await prisma.receivableBalance.findMany({
    where: { importId: last.id, OR: refs.map((r) => ({ firmKey: { startsWith: `${r}|` } })) },
    select: {
      firmKey: true,
      title: true,
      balance: true,
      mobile: true,
      unit: true,
      missing: true,
      confirmedAt: true,
      seenAt: true,
      oldestUnpaid: true,
      invoiceMonthly: true,
      prevBalance: true,
      invoices: true,
    },
  });
  type Unit = { unit: string | null; balance: number; unchecked: boolean };
  const firms = new Map<
    string,
    { title: string; mobile: string | null; rows: typeof balances; units: Unit[] }
  >();
  for (const b of balances) {
    const ref = firmRefOf(b.firmKey);
    const f = firms.get(ref) ?? { title: b.title, mobile: null, rows: [], units: [] };
    f.rows.push(b);
    f.units.push({ unit: b.unit, balance: Number(b.balance), unchecked: b.missing && !b.confirmedAt });
    f.mobile ??= b.mobile;
    firms.set(ref, f);
  }
  const unitFilter = onlyUnits?.length ? new Set(onlyUnits.map(unitKey)) : null;

  // WhatsApp günlük sınırı: son 24 saatte şablon giden farklı numaralar
  const phones24h = await recentTemplatePhones(prisma);

  const today = todayInIstanbul();
  const [settings, states] = await Promise.all([getRuleSettings(prisma), loadFirmStates(prisma, refs)]);

  const result: SendResult = { sent: 0, failed: [], skipped: [] };

  // Meta gönderimi durdurduysa (şablon durduruldu, spam koruması…) o şablonla / hiç gönderilmez
  const blocks = await activeBlocks(prisma);
  const stopAll = blockReason(blocks, null);
  if (stopAll) {
    for (const ref of refs) result.skipped.push({ title: firms.get(ref)?.title ?? ref, reason: stopAll });
    return result;
  }
  type Job = {
    ref: string;
    title: string;
    unit: string;
    template: string;
    balance: number;
    mobile: string;
    reminderId: number | null;
    oneTime: boolean;
    /** 15 günlük bekleme elle kaldırıldı */
    forced: boolean;
  };
  const jobs: Job[] = [];
  // Bu ay ödeme gelen küçük borçlara mesaj gitmez (kural: unitRuleReason)
  const [monthPaid, recentPaid] = await Promise.all([
    paymentsThisMonth(prisma, refs),
    paymentsRecent(prisma, refs, settings.regularDays),
  ]);
  for (const ref of refs) {
    const f = firms.get(ref);
    if (!f) {
      result.skipped.push({ title: ref, reason: "Son yüklemede yok" });
      continue;
    }
    let state = states.get(ref) ?? DEFAULT_FIRM_STATE;
    const input = {
      ...effectiveBalance(
        f.rows.map((r) => ({ ...r, seenAt: r.seenAt ?? last.createdAt })),
        monthPaid.get(ref),
        recentPaid.get(ref),
      ),
      hasMobile: !!f.mobile,
      mobile: f.mobile,
    };
    let d = decide(input, state, settings, today);
    const forced = force && d.status === "recent" && !!d.canForce;
    if (forced) {
      state = { ...state, lastSentDay: null };
      d = decide(input, state, settings, today);
    }
    if (d.weekend) {
      result.skipped.push({ title: f.title, reason: "Hafta sonu mesaj gitmez; pazartesi gider" });
      continue;
    }
    if (d.status !== "send" && d.status !== "remind_today") {
      result.skipped.push({ title: f.title, reason: d.label });
      continue;
    }
    // Sınır dolduysa daha önce yazılmamış numaraya gitmez (aynı numaraya ikinci şirketin mesajı sayılmaz)
    if (!phones24h.has(f.mobile!) && phones24h.size >= settings.dailyLimit) {
      result.skipped.push({ title: f.title, reason: DAILY_LIMIT_REASON });
      continue;
    }
    const due =
      d.status === "remind_today"
        ? state.reminders.find((r) => reminderDate(r, today) <= today) ?? null
        : null;
    // Borcu olan her grup şirketi kendi şablonuyla, kendi bakiyesi için
    // "Mesaj gidecek": yalnız kendi bakiyesi kurala uyan grup şirketleri (küçük bakiyeye gitmez)
    // Kuralın seçtiği şirketler (bakiyesi güncel olan; söz gününde o gün ya da sonra yüklenmiş)
    const chosen = new Set((d.units ?? []).map((u) => u ?? ""));
    const owed = f.units
      .filter((u) => u.balance > 0 && (!unitFilter || unitFilter.has(unitKey(u.unit ?? ""))))
      .filter((u) => u.unchecked || chosen.has(u.unit ?? ""))
      .sort((a, b) => b.balance - a.balance);
    if (!owed.length) {
      result.skipped.push({
        title: f.title,
        reason: "Bu grup şirketindeki borç kurala uymuyor ya da bakiyesi eski (güncel Excel bekleniyor)",
      });
      continue;
    }
    const missing: string[] = [];
    let queued = 0;
    for (const u of owed) {
      if (u.unchecked) {
        missing.push(`${u.unit ?? "Grup şirketi yok"} son yüklemede yok, kontrol edilmedi`);
        continue;
      }
      const template = templateFor(u.unit);
      if (!template) {
        missing.push(u.unit ? `${u.unit} için şablon tanımlı değil` : "Grup şirketi belirtilmemiş");
        continue;
      }
      const blocked = blockReason(blocks, template, u.unit);
      if (blocked) {
        missing.push(blocked);
        continue;
      }
      queued++;
      phones24h.add(f.mobile!);
      jobs.push({
        ref,
        title: f.title,
        unit: u.unit!,
        template,
        balance: Math.round(u.balance * 100) / 100,
        mobile: f.mobile!,
        reminderId: due?.id ?? null,
        oneTime: !!due && !due.monthlyDay && !due.everyMonths,
        forced,
      });
    }
    if (missing.length) {
      result.skipped.push({
        title: f.title,
        reason: queued ? `Kısmen: ${missing.join(", ")}` : missing.join(", "),
      });
    }
  }

  // Firma kayıtları önceden: aynı firmanın birden çok mesajı aynı anda gidebilir
  const firmIds = new Map<string, number>();
  for (const job of jobs) {
    if (firmIds.has(job.ref)) continue;
    const firm = await prisma.receivableFirm.upsert({
      where: { firmRef: job.ref },
      create: { firmRef: job.ref, title: job.title.slice(0, 500) },
      update: {},
      select: { id: true },
    });
    firmIds.set(job.ref, firm.id);
  }

  // Kapso'ya aynı anda en fazla CONCURRENCY istek
  let index = 0;
  const closedReminders = new Set<number>();
  /** Bu gönderim sırasında Meta'nın durdurduğu şablonlar ("*" = hepsi) */
  const stopped = new Map<string, string>();
  async function worker() {
    while (index < jobs.length) {
      const job = jobs[index++];
      const template = job.template;
      const halt = stopped.get("*") ?? stopped.get(template);
      if (halt) {
        result.skipped.push({ title: `${job.title} (${job.unit})`, reason: halt });
        continue;
      }
      const params = [job.title.slice(0, 200), moneyText(job.balance)];
      const firm = { id: firmIds.get(job.ref)! };
      // Kayıt göndermeden ÖNCE yazılır: sunucu tam bu anda yeniden başlarsa (çıkış) toplu
      // gönderim devam ettiğinde firma "bugün gönderildi" görünür ve aynı mesaj iki kez gitmez.
      const pending = await prisma.receivableMessage.create({
        data: {
          firmId: firm.id,
          phone: testTo ?? job.mobile,
          templateName: template,
          params: { unit: job.unit, title: params[0], balance: params[1] },
          balance: job.balance,
          reminderId: job.reminderId,
          status: "SENT",
          sentById: userId,
          manual: false,
          text: null,
        },
        select: { id: true },
      });
      // Test modunda firmanın numarasına değil yalnız test numarasına
      const sent = await postTemplate(testTo ?? job.mobile, template, params);
      if (sent.ok) {
        // Olay webhook'tan önce geldiyse "Kapso'dan yazıldı" sanılıp ayrı kaydedilmiş olabilir:
        // onun durumunu (iletildi/okundu) bu kayda alıp sil
        const early = await prisma.receivableMessage.findUnique({
          where: { wamid: sent.wamid },
          select: { id: true, status: true, deliveredAt: true, readAt: true, failedAt: true, error: true },
        });
        if (early && early.id !== pending.id) await prisma.receivableMessage.delete({ where: { id: early.id } });
        await prisma.receivableMessage.update({
          where: { id: pending.id },
          data: {
            wamid: sent.wamid,
            ...(early && early.id !== pending.id
              ? { status: early.status, deliveredAt: early.deliveredAt, readAt: early.readAt, failedAt: early.failedAt, error: early.error }
              : {}),
          },
        });
      } else {
        await prisma.receivableMessage.update({
          where: { id: pending.id },
          data: { status: "FAILED", error: sent.error, failedAt: new Date() },
        });
      }
      if (sent.ok) {
        result.sent++;
        if (job.reminderId && job.oneTime && !closedReminders.has(job.reminderId)) {
          closedReminders.add(job.reminderId);
          await prisma.receivableReminder.update({
            where: { id: job.reminderId },
            data: { status: "SENT", closedAt: new Date(), closedNote: "Hatırlatma WhatsApp ile gönderildi" },
          });
        }
        await prisma.receivableFirmLog.create({
          data: {
            firmId: firm.id,
            text: `WhatsApp mesajı gönderildi (${job.unit} · ${template}, bakiye ${params[1]} TL)${job.forced ? " · bekleme kaldırılarak elle gönderildi" : ""}${testTo ? ` · TEST: +${testTo} numarasına` : ""}`,
            userId,
          },
        });
      } else {
        result.failed.push({ title: `${job.title} (${job.unit})`, error: sent.error });
        // Meta şablonu / hesabı durdurdu: kalan mesajlar gönderilmez
        if (sent.code && GUARD_CODES[sent.code]) {
          await recordBlock(prisma, sent.code, template);
          const g = GUARD_CODES[sent.code];
          const reason = blockReason(
            [{ id: 0, template: g.scope === "all" ? null : template, code: sent.code, reason: g.text, until: "" }],
            template,
            job.unit,
          )!;
          stopped.set(g.scope === "all" ? "*" : template, reason);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));
  return result;
}

/* =================================================================
 * Kokpit'ten serbest cevap
 * ================================================================= */

/** WhatsApp kuralı: müşterinin son mesajından sonra 24 saat serbest metin yazılabilir */
export const REPLY_WINDOW_MS = 24 * 3_600_000;

/**
 * Serbest mesaj öncesi: Kapso hazır mı, müşterinin son mesajından bu yana 24 saat geçmemiş mi,
 * firmanın kaydı (yoksa açılır). Metin cevabı ve dosya gönderimi aynı kuralla gider.
 */
async function freeMessageTarget(prisma: PrismaClient, firmRef: string) {
  if (!kapsoStatus().canSend) {
    throw new AppError("Kapso bağlantısı ayarlanmamış.", {
      statusCode: HTTP_STATUS.SERVICE_UNAVAILABLE,
      code: "KAPSO_NOT_CONFIGURED",
    });
  }
  // Numara = sohbet: firmanın numarasından gelen son mesaj (başka firmaya bağlanmış olsa da)
  const existing = await prisma.receivableFirm.findUnique({ where: { firmRef }, select: { id: true } });
  const phones = await phonesOfFirm(prisma, firmRef, existing?.id ?? null);
  const last = await prisma.receivableReply.findFirst({
    where: { OR: [...(existing ? [{ firmId: existing.id }] : []), ...(phones.length ? [{ phone: { in: phones } }] : [])] },
    orderBy: { receivedAt: "desc" },
    select: { phone: true, receivedAt: true, firm: { select: { title: true } } },
  });
  if (!last || Date.now() - last.receivedAt.getTime() > REPLY_WINDOW_MS) {
    throw new AppError(
      "Müşterinin son mesajının üzerinden 24 saat geçti; WhatsApp kuralı gereği artık yalnızca onaylı şablon gönderilebilir.",
      { statusCode: HTTP_STATUS.CONFLICT, code: "REPLY_WINDOW_CLOSED" },
    );
  }
  // Firmanın kaydı yoksa (cevap aynı numaradaki başka firmaya bağlıydı) açılır
  const firm =
    existing ??
    (await prisma.receivableFirm.upsert({
      where: { firmRef },
      create: {
        firmRef,
        title: (
          (await prisma.receivableBalance.findFirst({
            where: { firmKey: { startsWith: `${firmRef}|` } },
            orderBy: { id: "desc" },
            select: { title: true },
          }))?.title ?? firmRef
        ).slice(0, 500),
      },
      update: {},
      select: { id: true },
    }));
  return { firm, phone: last.phone, phones };
}

/**
 * Alıntıyla yanıt: yanıtlanan mesaj bu sohbette mi (müşterinin cevabı ya da bizden giden)?
 * Değilse alıntı yok sayılır.
 */
async function quoteTarget(prisma: PrismaClient, firmId: number, phones: string[], replyTo: string | null | undefined) {
  const wamid = replyTo?.trim();
  if (!wamid) return null;
  const scope = { OR: [{ firmId }, ...(phones.length ? [{ phone: { in: phones } }] : [])] };
  const [reply, sent] = await Promise.all([
    prisma.receivableReply.findFirst({ where: { wamid, ...scope }, select: { id: true } }),
    prisma.receivableMessage.findFirst({ where: { wamid, ...scope }, select: { id: true } }),
  ]);
  return reply || sent ? wamid : null;
}

/**
 * Mesajı gönder; alıntı (context) yüzünden reddedilirse alıntısız bir kez daha dener
 * (ör. test modunda alıntılanan mesaj test numarasının sohbetinde değil).
 */
async function postWithQuote(payload: Record<string, unknown>, replyTo: string | null) {
  if (!replyTo) return { ...(await postKapsoMessage(payload)), quoted: false };
  const first = await postKapsoMessage({ ...payload, context: { message_id: replyTo } });
  if (first.wamid) return { ...first, quoted: true };
  return { ...(await postKapsoMessage(payload)), quoted: false };
}

/** Kapso'ya mesaj gönder; wamid ya da hata */
async function postKapsoMessage(payload: Record<string, unknown>): Promise<{ wamid: string | null; error: string | null }> {
  const c = kapsoConfig();
  try {
    const response = await fetch(`${c.apiBase}/${c.phoneNumberId}/messages`, {
      method: "POST",
      headers: { "X-API-Key": c.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await response.json().catch(() => null)) as {
      messages?: { id?: string }[];
      error?: { message?: string; error_user_msg?: string };
    } | null;
    const wamid = body?.messages?.[0]?.id ?? null;
    if (!response.ok || !wamid) {
      return { wamid: null, error: body?.error?.error_user_msg || body?.error?.message || `Kapso ${response.status} döndü` };
    }
    return { wamid, error: null };
  } catch (e) {
    return { wamid: null, error: `Kapso'ya ulaşılamadı: ${e instanceof Error ? e.message : "bilinmeyen hata"}` };
  }
}

/** Gönderilen serbest mesajı kaydet, bekleyen cevapları işle, firma geçmişine yaz */
async function recordFreeMessage(
  prisma: PrismaClient,
  firmId: number,
  phone: string,
  wamid: string,
  data: {
    text: string | null;
    media?: { type: string; mime: string; name: string; storedName: string };
    replyTo?: string | null;
  },
  userId: number,
  logText: string,
) {
  const record = {
    firmId,
    phone,
    templateName: "",
    params: {},
    manual: true,
    text: data.text,
    sentById: userId,
    replyTo: data.replyTo ?? null,
    ...(data.media
      ? {
          mediaType: data.media.type,
          mediaMime: data.media.mime,
          mediaName: data.media.name,
          mediaStoredName: data.media.storedName,
        }
      : {}),
  };
  // Olay webhook'tan önce geldiyse kayıt açılmış olabilir: yazanı ekle
  await prisma.receivableMessage.upsert({
    where: { wamid },
    create: { ...record, wamid, status: "SENT" },
    update: record,
  });
  // Numara = sohbet: aynı numaradaki diğer firmaların bekleyen cevapları da işlenir
  const handled = await handlePendingReplies(prisma, firmId, userId);
  await prisma.receivableFirmLog.create({
    data: {
      firmId,
      text: `${logText}${handled.count ? ` · ${handled.count} bekleyen cevap işlendi` : ""}`,
      userId,
    },
  });
}

export async function sendManualReply(
  prisma: PrismaClient,
  firmRef: string,
  rawText: string,
  userId: number,
  replyTo?: string | null,
) {
  const text = rawText.trim();
  if (!text) throw new AppError("Mesaj boş olamaz.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "EMPTY_TEXT" });
  if (text.length > 4000) {
    throw new AppError("Mesaj en fazla 4000 karakter olabilir.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "TEXT_TOO_LONG" });
  }
  const { firm, phone, phones } = await freeMessageTarget(prisma, firmRef);
  const quote = await quoteTarget(prisma, firm.id, phones, replyTo);
  const { wamid, error, quoted } = await postWithQuote(
    { to: kapsoStatus().testTo ?? phone, type: "text", text: { body: text } },
    quote,
  );
  if (error || !wamid) {
    throw new AppError(`Mesaj gönderilemedi: ${error}`, { statusCode: 502, code: "KAPSO_SEND_FAILED" });
  }
  await recordFreeMessage(
    prisma,
    firm.id,
    phone,
    wamid,
    { text, replyTo: quoted ? quote : null },
    userId,
    `Kokpit'ten cevap yazıldı${quoted ? " (alıntıyla)" : ""}: "${text.slice(0, 120)}"`,
  );
}

/**
 * Kokpit'ten dosya gönder (ekstre, dekont, görsel): 24 saat kuralı metinle aynı. Dosya önce
 * Kapso'ya yüklenir (POST /{phone}/media → id), sonra görsel ya da belge mesajı gider.
 * Kopyası uploads/receivables'ta kalır (sohbette tekrar açılır); gönderilemezse silinir.
 */
export async function sendManualMedia(
  prisma: PrismaClient,
  firmRef: string,
  file: { path: string; storedName: string; originalName: string; size: number },
  rawCaption: string,
  userId: number,
  replyTo?: string | null,
) {
  const kind = receivableMediaKind(file.originalName);
  const fail = async (message: string, statusCode: number, code: string): Promise<never> => {
    await unlink(file.path).catch(() => undefined);
    throw new AppError(message, { statusCode, code });
  };
  if (!kind) return fail("Dosya türü desteklenmiyor.", HTTP_STATUS.UNPROCESSABLE_ENTITY, "INVALID_FILE_TYPE");
  if (kind.type === "image" && file.size > RECEIVABLE_IMAGE_MAX) {
    return fail("WhatsApp görseli en fazla 5 MB olabilir; büyük görseli PDF olarak gönderin.", HTTP_STATUS.UNPROCESSABLE_ENTITY, "FILE_TOO_LARGE");
  }
  const caption = rawCaption.trim().slice(0, 1024);
  const name = file.originalName.replace(/[\/\\]/g, "_").slice(0, 200) || "dosya";

  let target: Awaited<ReturnType<typeof freeMessageTarget>>;
  try {
    target = await freeMessageTarget(prisma, firmRef);
  } catch (e) {
    await unlink(file.path).catch(() => undefined);
    throw e;
  }

  // 1) Kapso'ya yükle
  const c = kapsoConfig();
  let mediaId: string | null = null;
  let error: string | null = null;
  try {
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", kind.mime);
    form.append("file", new Blob([await readFile(file.path)], { type: kind.mime }), name);
    const response = await fetch(`${c.apiBase}/${c.phoneNumberId}/media`, {
      method: "POST",
      headers: { "X-API-Key": c.apiKey },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    const body = (await response.json().catch(() => null)) as { id?: string; error?: { message?: string } } | null;
    mediaId = body?.id ?? null;
    if (!response.ok || !mediaId) error = body?.error?.message || `Kapso ${response.status} döndü`;
  } catch (e) {
    error = `Kapso'ya ulaşılamadı: ${e instanceof Error ? e.message : "bilinmeyen hata"}`;
  }
  if (error || !mediaId) return fail(`Dosya yüklenemedi: ${error}`, 502, "KAPSO_UPLOAD_FAILED");

  // 2) Görsel / belge mesajı (alıntıyla yanıt olabilir)
  const quote = await quoteTarget(prisma, target.firm.id, target.phones, replyTo);
  const sent = await postWithQuote(
    {
      to: kapsoStatus().testTo ?? target.phone,
      type: kind.type,
      [kind.type]:
        kind.type === "document"
          ? { id: mediaId, filename: name, ...(caption ? { caption } : {}) }
          : { id: mediaId, ...(caption ? { caption } : {}) },
    },
    quote,
  );
  if (sent.error || !sent.wamid) return fail(`Dosya gönderilemedi: ${sent.error}`, 502, "KAPSO_SEND_FAILED");

  await recordFreeMessage(
    prisma,
    target.firm.id,
    target.phone,
    sent.wamid,
    {
      text: caption || null,
      media: { type: kind.type, mime: kind.mime, name, storedName: file.storedName },
      replyTo: sent.quoted ? quote : null,
    },
    userId,
    `Kokpit'ten ${kind.type === "image" ? "görsel" : "dosya"} gönderildi: ${name}${caption ? ` · "${caption.slice(0, 80)}"` : ""}`,
  );
}

/** Kokpit'ten gönderilen dosyanın kopyası (sohbette açmak için) */
export async function sentMediaFile(db: Db, messageId: number) {
  const m = await db.receivableMessage.findUnique({
    where: { id: messageId },
    select: { mediaStoredName: true, mediaMime: true, mediaName: true, phone: true, firm: { select: { firmRef: true } } },
  });
  const filePath = m?.mediaStoredName ? receivableMediaPath(m.mediaStoredName) : null;
  if (!m || !filePath) {
    throw new AppError("Dosya bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "MEDIA_NOT_FOUND" });
  }
  return { path: filePath, mime: m.mediaMime ?? "application/octet-stream", name: m.mediaName ?? "dosya", firmRef: m.firm.firmRef };
}

/* =================================================================
 * Cevabı "işlendi" yap
 * ================================================================= */

export async function handleReply(db: Db, id: number, userId: number) {
  const reply = await db.receivableReply.findUnique({
    where: { id },
    select: {
      id: true,
      phone: true,
      handledAt: true,
      firmId: true,
      buttonText: true,
      text: true,
      firm: { select: { firmRef: true } },
    },
  });
  if (!reply) throw new AppError("Cevap bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "REPLY_NOT_FOUND" });
  if (!reply.handledAt) {
    await db.receivableReply.update({ where: { id }, data: { handledAt: new Date(), handledById: userId } });
    // Numara = sohbet: aynı numaradan gelen diğer bekleyen cevaplar da işlenir
    await db.receivableReply.updateMany({
      where: { phone: reply.phone, handledAt: null },
      data: { handledAt: new Date(), handledById: userId },
    });
    if (reply.firmId) {
      await db.receivableFirmLog.create({
        data: { firmId: reply.firmId, text: `WhatsApp cevabı işlendi: "${(reply.buttonText ?? reply.text ?? "").slice(0, 100)}"`, userId },
      });
    }
  }
  return reply.firm?.firmRef ?? null;
}

/* =================================================================
 * Webhook
 * ================================================================= */

export function verifyKapsoSignature(rawBody: Buffer, signature: string | undefined): boolean {
  const secret = kapsoConfig().webhookSecret;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const given = signature.trim().replace(/^sha256=/, "");
  if (given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given, "utf8"), Buffer.from(expected, "utf8"));
}

type KapsoMessage = {
  id?: string;
  type?: string;
  from?: string;
  to?: string;
  timestamp?: string;
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: { type?: string; button_reply?: { id?: string; title?: string } };
  image?: KapsoMedia;
  document?: KapsoMedia;
  audio?: KapsoMedia;
  video?: KapsoMedia;
  sticker?: KapsoMedia;
  reaction?: { message_id?: string; emoji?: string };
  /** Müşteri bir mesajı alıntılayarak yazdıysa */
  context?: { id?: string; from?: string };
  kapso?: {
    direction?: "inbound" | "outbound";
    status?: string;
    content?: string;
    has_media?: boolean;
    media_url?: string;
    media_data?: { url?: string; filename?: string; content_type?: string; byte_size?: number };
    statuses?: { status?: string; timestamp?: string; errors?: { code?: number; title?: string; message?: string }[] }[];
  };
};

type KapsoMedia = { id?: string; caption?: string; mime_type?: string; filename?: string; link?: string };


/** Mesajdaki görsel / belge bilgisi (Kapso v2: image.id + kapso.media_data) */
function mediaOf(msg: KapsoMessage) {
  const type = MEDIA_TYPES.find((t) => msg.type === t || msg[t]?.id) as MediaType | undefined;
  if (!type) return null;
  const media = msg[type] ?? {};
  const data = msg.kapso?.media_data;
  return {
    mediaType: type,
    mediaId: media.id?.slice(0, 200) ?? null,
    mediaMime: (data?.content_type ?? media.mime_type)?.slice(0, 100) ?? null,
    mediaName: (data?.filename ?? media.filename)?.slice(0, 300) ?? null,
    caption: media.caption ?? null,
  };
}

type KapsoEvent = {
  message?: KapsoMessage;
  conversation?: { id?: string; phone_number?: string };
  phone_number_id?: string;
};

const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

/** Buton yazısından işlem: şablondaki hızlı cevaplar */
export function replyActionOf(text: string | null | undefined): ReplyAction | null {
  const t = normalizeSearch(text ?? "");
  if (!t) return null;
  if (/odeme yaptim|odedim|odeme yapildi/.test(t)) return "PAID_CLAIM";
  if (/beni ara|arayin|aranmak/.test(t)) return "CALL_ME";
  if (/ekstre/.test(t)) return "STATEMENT";
  return null;
}

const RANK: Record<OutboundStatus, number> = { SENT: 1, DELIVERED: 2, READ: 3, FAILED: 0 };

async function applyStatus(db: Db, event: string, msg: KapsoMessage, eventBody?: KapsoEvent) {
  if (!msg.id) return;
  const raw = msg.kapso?.status ?? event.replace("whatsapp.message.", "");
  const status: OutboundStatus | null =
    raw === "delivered" ? "DELIVERED" : raw === "read" ? "READ" : raw === "failed" ? "FAILED" : raw === "sent" ? "SENT" : null;
  if (!status) return;
  const find = () =>
    db.receivableMessage.findUnique({
      where: { wamid: msg.id },
      select: { id: true, status: true, firmId: true, templateName: true, manual: true },
    });
  let existing = await find();
  if (!existing) {
    // Kokpit'in gönderdiği mesajın olayı, kaydı yazılmadan gelmiş olabilir: kısa bekle
    await new Promise((r) => setTimeout(r, 3000));
    existing = await find();
  }
  if (!existing) {
    // Kokpit'ten gitmemiş giden mesaj: Kapso'dan elle yazılan cevap
    if (msg.kapso?.direction === "outbound" || event.endsWith(".sent")) await recordKapsoReply(db, msg, status, eventBody);
    return;
  }

  const at = msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date();
  const data: Prisma.ReceivableMessageUpdateInput = {};
  if (status === "FAILED") {
    const err = msg.kapso?.statuses?.flatMap((s) => s.errors ?? [])[0];
    data.status = "FAILED";
    data.failedAt = at;
    data.error = err ? `${err.title ?? err.message ?? "Hata"}${err.code ? ` (kod ${err.code})` : ""}`.slice(0, 500) : "İletilemedi";
    // Meta şablonu / hesabı durdurdu (Kapso ayrı bildirim göndermez): gönderim durur
    if (err?.code && GUARD_CODES[err.code] && !existing.manual) await recordBlock(db, err.code, existing.templateName);
    if (existing.status !== "FAILED") {
      await db.receivableFirmLog.create({
        data: { firmId: existing.firmId, text: `WhatsApp mesajı iletilemedi: ${data.error as string}` },
      });
      // Şablon mesaj iletilemediyse firmaya not: "Son not" satırında ve Notlar sekmesinde görünür
      if (!existing.manual) {
        const phone = (await db.receivableMessage.findUnique({ where: { id: existing.id }, select: { phone: true } }))?.phone;
        await db.receivableNote.create({
          data: {
            firmId: existing.firmId,
            text: `Mesaj ulaşılamadı${phone ? ` (${trMobile(phone)})` : ""}: WhatsApp mesajı iletilemedi. Firmayı arayıp WhatsApp kullanan numarayı alın.`,
          },
        });
      }
    }
  } else if (existing.status !== "FAILED" && RANK[status] > RANK[existing.status]) {
    data.status = status;
  }
  if (status === "DELIVERED" || status === "READ") data.deliveredAt = at;
  if (status === "READ") data.readAt = at;
  // "read" bazen "delivered" olmadan gelir; ikisi birden işlenir
  if (Object.keys(data).length) await db.receivableMessage.update({ where: { id: existing.id }, data });
}

/** Kapso'nun ekranından yazılan mesajı firmanın konuşmasına ekler */
async function recordKapsoReply(db: Db, msg: KapsoMessage, status: OutboundStatus, event?: KapsoEvent) {
  const phone = digits(msg.to ?? event?.conversation?.phone_number);
  if (!phone || !msg.id) return;
  const firmId = await firmIdForPhone(db, phone);
  if (!firmId) return; // borç listesindeki bir firmayla eşleşmeyen konuşma
  const at = msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date();
  const text = (msg.text?.body ?? msg.kapso?.content ?? (msg.type ? `[${msg.type}]` : null))?.slice(0, 2000) ?? null;
  try {
    await db.receivableMessage.create({
      data: {
        firmId,
        phone,
        templateName: "",
        params: {},
        manual: true,
        text,
        wamid: msg.id,
        status,
        sentAt: at,
        deliveredAt: status === "DELIVERED" || status === "READ" ? at : null,
        readAt: status === "READ" ? at : null,
        failedAt: status === "FAILED" ? at : null,
      },
    });
  } catch {
    return; // aynı olay iki kez geldi (wamid tekil)
  }
  // Kapso'dan cevap yazıldı: bekleyen cevaplar işlendi
  const handled = await handlePendingReplies(db, firmId, null, at);
  await db.receivableFirmLog.create({
    data: {
      firmId,
      text: `Kapso'dan cevap yazıldı: "${(text ?? "").slice(0, 120)}"${handled.count ? ` · ${handled.count} bekleyen cevap işlendi` : ""}`,
    },
  });
}

async function firmIdForPhone(db: Db, phone: string): Promise<number | null> {
  const lastSent = await db.receivableMessage.findFirst({
    where: { phone },
    orderBy: { sentAt: "desc" },
    select: { firmId: true },
  });
  if (lastSent) return lastSent.firmId;
  const last = await db.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  if (!last) return null;
  const row = await db.receivableBalance.findFirst({
    where: { importId: last.id, mobile: phone },
    select: { firmKey: true, title: true },
  });
  if (!row) return null;
  const firm = await db.receivableFirm.upsert({
    where: { firmRef: firmRefOf(row.firmKey) },
    create: { firmRef: firmRefOf(row.firmKey), title: row.title.slice(0, 500) },
    update: {},
    select: { id: true },
  });
  return firm.id;
}

/**
 * Emoji tepkisi (👍 vb.): cevap sayılmaz. Kapso bazen yalnız "Reacted with 👍 to message wamid…"
 * yazısını gönderir; emoji oradan alınır. Tepki kaldırıldıysa emoji boş gelir.
 */
function reactionOf(msg: KapsoMessage): { emoji: string } | null {
  const fromText = /^Reacted with (.+?) to message\b/.exec(msg.text?.body ?? msg.kapso?.content ?? "")?.[1];
  if (msg.type !== "reaction" && !msg.reaction && !fromText) return null;
  return { emoji: (msg.reaction?.emoji ?? fromText ?? "").trim().slice(0, 20) };
}

async function applyInbound(db: Db, event: KapsoEvent) {
  const msg = event.message!;
  if (!msg.id) return;
  const phone = digits(msg.from ?? event.conversation?.phone_number);
  if (!phone) return;
  const exists = await db.receivableReply.findUnique({ where: { wamid: msg.id }, select: { id: true } });
  if (exists) return;

  const receivedAt = msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date();
  // Tepki: kaydedilir ama işlenmiş sayılır (Cevap verdi listesine düşmez, "Cevap yazdı" çıkmaz)
  const reaction = reactionOf(msg);
  if (reaction) {
    if (!reaction.emoji) return; // tepki geri alındı
    const firmId = await firmIdForPhone(db, phone);
    await db.receivableReply.create({
      data: {
        firmId,
        phone,
        wamid: msg.id,
        text: reaction.emoji,
        mediaType: "reaction",
        conversationId: event.conversation?.id ?? null,
        receivedAt,
        handledAt: receivedAt,
      },
    });
    if (firmId) {
      await db.receivableFirmLog.create({ data: { firmId, text: `WhatsApp: mesaja ${reaction.emoji} ile tepki verdi` } });
    }
    return;
  }

  const buttonText = msg.button?.text ?? msg.interactive?.button_reply?.title ?? null;
  const media = mediaOf(msg);
  // Görselde yazı = açıklaması (yoksa boş); Kapso'nun "Image attached" yazısı gösterilmez
  const text = media ? media.caption : (msg.text?.body ?? msg.kapso?.content ?? null);
  const action = replyActionOf(buttonText ?? msg.button?.payload ?? msg.interactive?.button_reply?.id);
  const firmId = await firmIdForPhone(db, phone);

  await db.receivableReply.create({
    data: {
      firmId,
      phone,
      wamid: msg.id,
      text: text?.slice(0, 2000) ?? null,
      buttonText: buttonText?.slice(0, 200) ?? null,
      mediaType: media?.mediaType ?? null,
      mediaId: media?.mediaId ?? null,
      mediaMime: media?.mediaMime ?? null,
      mediaName: media?.mediaName ?? null,
      action,
      conversationId: event.conversation?.id ?? null,
      replyTo: msg.context?.id?.slice(0, 200) ?? null,
      receivedAt,
    },
  });
  if (!firmId) console.info(`[kapso-webhook] +${phone} numarasından cevap: borç listesinde eşleşen firma yok`);
  if (firmId) {
    const shown = buttonText
      ? `"${buttonText}" butonuna bastı`
      : media
        ? `${MEDIA_LABELS[media.mediaType]} gönderdi${text ? `: "${text.slice(0, 120)}"` : ""}`
        : `yazdı: "${(text ?? msg.type ?? "").slice(0, 120)}"`;
    await db.receivableFirmLog.create({ data: { firmId, text: `WhatsApp cevabı: ${shown}` } });
  }
}

const MEDIA_LABELS: Record<MediaType, string> = {
  image: "görsel",
  document: "belge",
  audio: "ses kaydı",
  video: "video",
  sticker: "çıkartma",
};

/* =================================================================
 * Cevaptaki görsel / belge: Kapso'dan Kokpit sunucusu üzerinden alınır
 * - Medya kimliği yoksa (eski kayıt) mesaj Kapso'dan sorgulanır ve kimlik kaydedilir.
 * - GET {apiBase}/{mediaId}?phone_number_id=… -> download_url (4 dk geçerli) -> dosya.
 * - WhatsApp medyayı 7 gün tutar; sonrası "artık alınamıyor" döner.
 * - Kısa süreli bellek önbelleği: aynı görsel tekrar tekrar indirilmesin.
 * ================================================================= */

const MAX_MEDIA_BYTES = 16 * 1024 * 1024;
type MediaFile = { body: Buffer; mime: string; name: string | null };
const mediaCache = new Map<number, { file: MediaFile; at: number }>();
const MEDIA_CACHE_MS = 30 * 60_000;
const MEDIA_CACHE_MAX = 40;

function mediaGone(message = "Görsel artık alınamıyor: WhatsApp gelen dosyaları 7 gün saklıyor.") {
  return new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code: "MEDIA_NOT_FOUND" });
}

async function kapsoGet(url: string, apiKey: string) {
  const response = await fetch(url, { headers: { "X-API-Key": apiKey }, signal: AbortSignal.timeout(20_000) });
  return response;
}

export async function fetchReplyMedia(db: Db, id: number): Promise<MediaFile> {
  const cached = mediaCache.get(id);
  if (cached && Date.now() - cached.at < MEDIA_CACHE_MS) return cached.file;

  const reply = await db.receivableReply.findUnique({
    where: { id },
    select: { id: true, wamid: true, text: true, mediaType: true, mediaId: true, mediaMime: true, mediaName: true },
  });
  if (!reply) throw new AppError("Cevap bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "REPLY_NOT_FOUND" });
  if (!reply.mediaType && !guessMediaType(reply.text)) throw mediaGone("Bu cevapta görsel ya da dosya yok.");

  const c = kapsoConfig();
  if (!c.apiKey || !c.phoneNumberId) {
    throw new AppError("Kapso bağlantısı ayarlanmamış; görsel alınamıyor.", {
      statusCode: HTTP_STATUS.SERVICE_UNAVAILABLE,
      code: "KAPSO_NOT_CONFIGURED",
    });
  }

  let { mediaId, mediaMime, mediaName } = reply;
  let kapsoUrl: string | null = null;
  if (!mediaId) {
    // Eski kayıt: mesajı Kapso'dan bul
    const url = `${c.apiBase}/${c.phoneNumberId}/messages/${encodeURIComponent(reply.wamid)}?fields=${encodeURIComponent(
      "kapso(has_media,media_url,media_data)",
    )}`;
    const response = await kapsoGet(url, c.apiKey);
    if (!response.ok) {
      console.warn(`[kapso-media] mesaj #${id} sorgulanamadı: HTTP ${response.status}`);
      throw mediaGone("Görsel Kapso'dan alınamadı. Kapso'da açabilirsiniz.");
    }
    const msg = ((await response.json()) as { data?: KapsoMessage } & KapsoMessage);
    const found = mediaOf(msg.data ?? msg);
    if (!found) throw mediaGone("Bu cevapta görsel ya da dosya yok.");
    mediaId = found.mediaId;
    mediaMime = found.mediaMime;
    mediaName = found.mediaName;
    kapsoUrl = (msg.data ?? msg).kapso?.media_url ?? (msg.data ?? msg).kapso?.media_data?.url ?? null;
    await db.receivableReply.update({
      where: { id },
      data: { mediaType: found.mediaType, mediaId, mediaMime, mediaName, ...(found.caption ? { text: found.caption.slice(0, 2000) } : {}) },
    });
  }

  let file: MediaFile | null = null;
  if (mediaId) {
    const meta = await kapsoGet(`${c.apiBase}/${encodeURIComponent(mediaId)}?phone_number_id=${encodeURIComponent(c.phoneNumberId)}`, c.apiKey);
    if (meta.ok) {
      const info = (await meta.json()) as { download_url?: string; mime_type?: string };
      if (info.download_url) {
        const response = await fetch(info.download_url, { signal: AbortSignal.timeout(30_000) });
        if (response.ok) file = await readMedia(response, info.mime_type ?? mediaMime, mediaName);
      }
    } else {
      console.warn(`[kapso-media] medya #${id} bilgisi alınamadı: HTTP ${meta.status}`);
    }
  }
  if (!file && kapsoUrl?.startsWith("https://")) {
    // Yedek yol: Kapso'nun kendi kopyası
    const response = await kapsoGet(kapsoUrl, c.apiKey);
    if (response.ok) file = await readMedia(response, mediaMime, mediaName);
  }
  if (!file) throw mediaGone();

  mediaCache.set(id, { file, at: Date.now() });
  while (mediaCache.size > MEDIA_CACHE_MAX) mediaCache.delete(mediaCache.keys().next().value!);
  return file;
}

async function readMedia(response: Response, mime: string | null | undefined, name: string | null): Promise<MediaFile> {
  const size = Number(response.headers.get("content-length") ?? 0);
  if (size > MAX_MEDIA_BYTES) throw mediaGone("Dosya çok büyük (16 MB üstü); Kapso'da açın.");
  const body = Buffer.from(await response.arrayBuffer());
  if (body.length > MAX_MEDIA_BYTES) throw mediaGone("Dosya çok büyük (16 MB üstü); Kapso'da açın.");
  const type = (mime || response.headers.get("content-type") || "application/octet-stream").split(";")[0].trim();
  return { body, mime: type, name };
}

/** Ham webhook gövdesini işler. Tek olay ya da toplu ({ batch: true, data: [...] }). */
export async function processKapsoWebhook(db: Db, eventName: string, body: unknown) {
  const envelope = body as { batch?: boolean; data?: KapsoEvent[] } & KapsoEvent;
  const events: KapsoEvent[] = envelope?.batch && Array.isArray(envelope.data) ? envelope.data : [envelope];
  for (const event of events) {
    const msg = event?.message;
    if (!msg) continue;
    const inbound = eventName === "whatsapp.message.received" || msg.kapso?.direction === "inbound";
    if (inbound) await applyInbound(db, event);
    else if (eventName.startsWith("whatsapp.message.")) await applyStatus(db, eventName, msg, event);
  }
}
