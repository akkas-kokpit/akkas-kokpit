/**
 * Cari Borçlar ↔ Kapso (WhatsApp).
 *
 * Gönderim
 * - Yalnızca kuralın "Mesaj gidecek" ya da "Bugün hatırlatılacak" dediği firmalara
 *   (receivable-collection.service.ts → decide). Bir istekte en fazla MAX_PER_SEND firma.
 * - Kapso'nun Meta uyumlu API'si: POST {KAPSO_API_BASE}/{KAPSO_PHONE_NUMBER_ID}/messages,
 *   başlık X-API-Key. Onaylı şablon (UTILITY) gönderilir; gövde değişkenleri sırayla:
 *     {{1}} firma ünvanı · {{2}} bakiye ("12.450,00") · {{3}} bakiye tarihi (son yükleme günü)
 *   Meta'da açılan şablonlar tam bu üç değişkenle olmalı.
 * - "Bugün hatırlatılacak" firmalara KAPSO_REMINDER_TEMPLATE gider; tek seferlik
 *   hatırlatma "gönderildi" (SENT) olur.
 * - Cevaplar Kapso'nun ekranından yazılır; Kokpit yalnızca izler.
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

import { AppError } from "../errors/app-error.js";
import type { OutboundStatus, Prisma, PrismaClient, ReplyAction } from "../generated/prisma/client.js";
import { normalizeSearch } from "../utils/customer-search.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { todayInIstanbul } from "../utils/istanbul-date.js";
import type { Db } from "./customer-registry.js";
import {
  decide,
  DEFAULT_FIRM_STATE,
  firmRefOf,
  getRuleSettings,
  loadFirmStates,
  reminderDate,
} from "./receivable-collection.service.js";

/* =================================================================
 * Ayarlar (.env)
 * ================================================================= */

export function kapsoConfig() {
  return {
    apiKey: process.env.KAPSO_API_KEY ?? "",
    phoneNumberId: process.env.KAPSO_PHONE_NUMBER_ID ?? "",
    webhookSecret: process.env.KAPSO_WEBHOOK_SECRET ?? "",
    apiBase: (process.env.KAPSO_API_BASE ?? "https://api.kapso.ai/meta/whatsapp/v24.0").replace(/\/$/, ""),
    template: process.env.KAPSO_TEMPLATE ?? "odeme_hatirlatma",
    reminderTemplate: process.env.KAPSO_REMINDER_TEMPLATE ?? "talep_uzerine_hatirlatma",
    language: process.env.KAPSO_TEMPLATE_LANG ?? "tr",
  };
}

export function kapsoStatus() {
  const c = kapsoConfig();
  return {
    canSend: !!(c.apiKey && c.phoneNumberId),
    webhook: !!c.webhookSecret,
    template: c.template,
    reminderTemplate: c.reminderTemplate,
  };
}

/* =================================================================
 * Gönderim
 * ================================================================= */

const MAX_PER_SEND = 300;
const CONCURRENCY = 5;

const moneyText = (n: number) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const trDate = (iso: string) => iso.split("-").reverse().join(".");

type SendResult = {
  sent: number;
  failed: { title: string; error: string }[];
  skipped: { title: string; reason: string }[];
};

/** Kapso'ya tek şablon mesajı. Başarılıysa wamid döner. */
async function postTemplate(
  to: string,
  template: string,
  params: string[],
): Promise<{ ok: true; wamid: string } | { ok: false; error: string }> {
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
): Promise<SendResult> {
  if (!kapsoStatus().canSend) {
    throw new AppError(
      "Kapso bağlantısı ayarlanmamış (KAPSO_API_KEY, KAPSO_PHONE_NUMBER_ID). Sunucu .env dosyasına eklenmeli.",
      { statusCode: HTTP_STATUS.SERVICE_UNAVAILABLE, code: "KAPSO_NOT_CONFIGURED" },
    );
  }
  const refs = [...new Set(firmRefs)].filter((r) => /^[cnt]:[\w-]{1,64}$/.test(r));
  if (refs.length === 0) {
    throw new AppError("Gönderilecek firma seçilmedi.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "NO_FIRMS" });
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
    select: { firmKey: true, title: true, balance: true, mobile: true },
  });
  const firms = new Map<string, { title: string; balance: number; mobile: string | null }>();
  for (const b of balances) {
    const ref = firmRefOf(b.firmKey);
    const f = firms.get(ref) ?? { title: b.title, balance: 0, mobile: null };
    f.balance = Math.round((f.balance + Number(b.balance)) * 100) / 100;
    f.mobile ??= b.mobile;
    firms.set(ref, f);
  }

  const today = todayInIstanbul();
  const [settings, states] = await Promise.all([getRuleSettings(prisma), loadFirmStates(prisma, refs)]);
  const config = kapsoConfig();
  const balanceDate = trDate(today);

  const result: SendResult = { sent: 0, failed: [], skipped: [] };
  type Job = { ref: string; title: string; balance: number; mobile: string; reminderId: number | null; oneTime: boolean };
  const jobs: Job[] = [];
  for (const ref of refs) {
    const f = firms.get(ref);
    if (!f) {
      result.skipped.push({ title: ref, reason: "Son yüklemede yok" });
      continue;
    }
    const state = states.get(ref) ?? DEFAULT_FIRM_STATE;
    const d = decide({ balance: f.balance, hasMobile: !!f.mobile, mobile: f.mobile }, state, settings, today);
    if (d.status !== "send" && d.status !== "remind_today") {
      result.skipped.push({ title: f.title, reason: d.label });
      continue;
    }
    const due =
      d.status === "remind_today"
        ? state.reminders.find((r) => reminderDate(r, today) <= today) ?? null
        : null;
    jobs.push({
      ref,
      title: f.title,
      balance: f.balance,
      mobile: f.mobile!,
      reminderId: due?.id ?? null,
      oneTime: !!due && !due.monthlyDay,
    });
  }

  // Kapso'ya aynı anda en fazla CONCURRENCY istek
  let index = 0;
  async function worker() {
    while (index < jobs.length) {
      const job = jobs[index++];
      const template = job.reminderId ? config.reminderTemplate : config.template;
      const params = [job.title.slice(0, 200), moneyText(job.balance), balanceDate];
      const sent = await postTemplate(job.mobile, template, params);

      const firm = await prisma.receivableFirm.upsert({
        where: { firmRef: job.ref },
        create: { firmRef: job.ref, title: job.title.slice(0, 500) },
        update: {},
        select: { id: true },
      });
      const record = {
        firmId: firm.id,
        phone: job.mobile,
        templateName: template,
        params: { title: params[0], balance: params[1], date: params[2] },
        balance: job.balance,
        reminderId: job.reminderId,
        status: (sent.ok ? "SENT" : "FAILED") as OutboundStatus,
        error: sent.ok ? null : sent.error,
        failedAt: sent.ok ? null : new Date(),
        sentById: userId,
        manual: false,
        text: null,
      };
      if (sent.ok) {
        // Olay webhook'tan önce geldiyse "Kapso'dan yazıldı" sanılmış olabilir: düzelt
        const { status: _s, ...rest } = record;
        await prisma.receivableMessage.upsert({
          where: { wamid: sent.wamid },
          create: { ...record, wamid: sent.wamid },
          update: rest,
        });
      } else {
        await prisma.receivableMessage.create({ data: record });
      }
      if (sent.ok) {
        result.sent++;
        if (job.reminderId && job.oneTime) {
          await prisma.receivableReminder.update({
            where: { id: job.reminderId },
            data: { status: "SENT", closedAt: new Date(), closedNote: "Hatırlatma WhatsApp ile gönderildi" },
          });
        }
        await prisma.receivableFirmLog.create({
          data: {
            firmId: firm.id,
            text: `WhatsApp mesajı gönderildi (${template}, bakiye ${params[1]} TL)`,
            userId,
          },
        });
      } else {
        result.failed.push({ title: job.title, error: sent.error });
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

export async function sendManualReply(prisma: PrismaClient, firmRef: string, rawText: string, userId: number) {
  const text = rawText.trim();
  if (!text) throw new AppError("Mesaj boş olamaz.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "EMPTY_TEXT" });
  if (text.length > 4000) {
    throw new AppError("Mesaj en fazla 4000 karakter olabilir.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "TEXT_TOO_LONG" });
  }
  if (!kapsoStatus().canSend) {
    throw new AppError("Kapso bağlantısı ayarlanmamış.", {
      statusCode: HTTP_STATUS.SERVICE_UNAVAILABLE,
      code: "KAPSO_NOT_CONFIGURED",
    });
  }
  const firm = await prisma.receivableFirm.findUnique({ where: { firmRef }, select: { id: true } });
  const last = firm
    ? await prisma.receivableReply.findFirst({
        where: { firmId: firm.id },
        orderBy: { receivedAt: "desc" },
        select: { phone: true, receivedAt: true },
      })
    : null;
  if (!firm || !last || Date.now() - last.receivedAt.getTime() > REPLY_WINDOW_MS) {
    throw new AppError(
      "Müşterinin son mesajının üzerinden 24 saat geçti; WhatsApp kuralı gereği artık yalnızca onaylı şablon gönderilebilir.",
      { statusCode: HTTP_STATUS.CONFLICT, code: "REPLY_WINDOW_CLOSED" },
    );
  }

  const c = kapsoConfig();
  let wamid: string | null = null;
  let error: string | null = null;
  try {
    const response = await fetch(`${c.apiBase}/${c.phoneNumberId}/messages`, {
      method: "POST",
      headers: { "X-API-Key": c.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: last.phone, type: "text", text: { body: text } }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await response.json().catch(() => null)) as {
      messages?: { id?: string }[];
      error?: { message?: string; error_user_msg?: string };
    } | null;
    wamid = body?.messages?.[0]?.id ?? null;
    if (!response.ok || !wamid) error = body?.error?.error_user_msg || body?.error?.message || `Kapso ${response.status} döndü`;
  } catch (e) {
    error = `Kapso'ya ulaşılamadı: ${e instanceof Error ? e.message : "bilinmeyen hata"}`;
  }
  if (error || !wamid) {
    throw new AppError(`Mesaj gönderilemedi: ${error}`, { statusCode: 502, code: "KAPSO_SEND_FAILED" });
  }

  const record = {
    firmId: firm.id,
    phone: last.phone,
    templateName: "",
    params: {},
    manual: true,
    text,
    sentById: userId,
  };
  // Olay webhook'tan önce geldiyse kayıt açılmış olabilir: yazanı ekle
  await prisma.receivableMessage.upsert({
    where: { wamid },
    create: { ...record, wamid, status: "SENT" },
    update: record,
  });
  const handled = await prisma.receivableReply.updateMany({
    where: { firmId: firm.id, handledAt: null },
    data: { handledAt: new Date(), handledById: userId },
  });
  await prisma.receivableFirmLog.create({
    data: {
      firmId: firm.id,
      text: `Kokpit'ten cevap yazıldı: "${text.slice(0, 120)}"${handled.count ? ` · ${handled.count} bekleyen cevap işlendi` : ""}`,
      userId,
    },
  });
}

/* =================================================================
 * Cevabı "işlendi" yap
 * ================================================================= */

export async function handleReply(db: Db, id: number, userId: number) {
  const reply = await db.receivableReply.findUnique({
    where: { id },
    select: { id: true, handledAt: true, firmId: true, buttonText: true, text: true, firm: { select: { firmRef: true } } },
  });
  if (!reply) throw new AppError("Cevap bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "REPLY_NOT_FOUND" });
  if (!reply.handledAt) {
    await db.receivableReply.update({ where: { id }, data: { handledAt: new Date(), handledById: userId } });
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
  kapso?: {
    direction?: "inbound" | "outbound";
    status?: string;
    content?: string;
    statuses?: { status?: string; timestamp?: string; errors?: { code?: number; title?: string; message?: string }[] }[];
  };
};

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
    db.receivableMessage.findUnique({ where: { wamid: msg.id }, select: { id: true, status: true, firmId: true } });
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
    if (existing.status !== "FAILED") {
      await db.receivableFirmLog.create({
        data: { firmId: existing.firmId, text: `WhatsApp mesajı iletilemedi: ${data.error as string}` },
      });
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
  const handled = await db.receivableReply.updateMany({
    where: { firmId, handledAt: null },
    data: { handledAt: at },
  });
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

async function applyInbound(db: Db, event: KapsoEvent) {
  const msg = event.message!;
  if (!msg.id) return;
  const phone = digits(msg.from ?? event.conversation?.phone_number);
  if (!phone) return;
  const exists = await db.receivableReply.findUnique({ where: { wamid: msg.id }, select: { id: true } });
  if (exists) return;

  const buttonText = msg.button?.text ?? msg.interactive?.button_reply?.title ?? null;
  const text = msg.text?.body ?? msg.kapso?.content ?? null;
  const action = replyActionOf(buttonText ?? msg.button?.payload ?? msg.interactive?.button_reply?.id);
  const firmId = await firmIdForPhone(db, phone);

  await db.receivableReply.create({
    data: {
      firmId,
      phone,
      wamid: msg.id,
      text: text?.slice(0, 2000) ?? null,
      buttonText: buttonText?.slice(0, 200) ?? null,
      action,
      conversationId: event.conversation?.id ?? null,
      receivedAt: msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date(),
    },
  });
  if (firmId) {
    const shown = (buttonText ? `"${buttonText}" butonuna bastı` : `yazdı: "${(text ?? msg.type ?? "").slice(0, 120)}"`);
    await db.receivableFirmLog.create({ data: { firmId, text: `WhatsApp cevabı: ${shown}` } });
  }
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
