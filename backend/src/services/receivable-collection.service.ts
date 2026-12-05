/**
 * Cari Borçlar: firmaların tahsilat ayarı, müşterinin istediği tarihte hatırlatma /
 * ödeme sözü ve "mesaj gidecek mi" kuralı.
 *
 * Kurallar (sırayla; ilk tutan karar verir)
 * 1. Borç yoksa (≤ 0) mesaj gitmez. Tekrarlayan hatırlatmanın o ayı da böylece atlanır.
 * 2. Firma WhatsApp'tan cevap verdiyse (buton ya da yazı) ve "işlendi" denmediyse
 *    yeni mesaj gitmez: "Cevap verdi" / "Arama istedi" / "Ödediğini söyledi" / "Ekstre istedi".
 * 3. Tahsilat ayarı "Mesaj gönderme" → gitmez. "Sadece aransın" → aranacaklar listesi.
 * 4. Açık hatırlatma / ödeme sözü varsa:
 *      günü geldiyse "bugün hatırlatılacak" (kural rakamlarına ve 15 güne bakılmaz,
 *      müşteri istedi; aynı gün ikinci kez gitmez),
 *      gelmediyse o güne kadar hiçbir mesaj gitmez ("bekliyor").
 * 5. Son resendDays (15) gün içinde mesaj gittiyse → "Gönderildi: tarih", tekrar gitmez.
 * 5b. Son cevaptan beri art arda maxUnanswered (2) şablona dönüş yoksa → "Aranmalı"
 *    (kademe: mesaj durur, telefonla takip). Firma cevap verince sayaç sıfırlanır.
 * 6. Grup şirketi başına bakılır: o şirketteki borç ≥ en az tutar (5.000 TL) YA DA
 *    o şirketteki borç ÷ aylık fatura tutarı ≥ en az ay (3) → o şirketin mesajı gider.
 *    Kurala uymayan şirketin (ör. 80 TL) mesajı gitmez; hiçbir şirket uymuyorsa
 *    "Kurala uymuyor". Müşterinin istediği gün (4) bu sınıra bakılmaz.
 * 7. Cep numarası yoksa ya da son mesaj bu numaraya iletilemediyse gidecek olan da
 *    "numara yok" / "iletilemedi" olur (numara DİA'da düzelince yeniden gider).
 *
 * Yeni Excel yüklenince (inferFromImport) açık hatırlatmalar yeni bakiyeyle karşılaştırılır:
 * - Borç kapandı ya da düştü → tek seferlik hatırlatma / söz "ödeme geldi" olarak kapanır.
 *   Tekrarlayan hatırlatma açık kalır, karşılaştırma bakiyesi güncellenir.
 * - Ödeme sözü tarihi geçti, borç düşmedi → "sözü tutulmadı".
 * Firma yeni dosyada yoksa satırı "son yüklemede yok" olarak taşınır; kontrol edilene
 * kadar sonuç çıkarılmaz (bkz. effectiveBalance).
 *
 * Firma anahtarı (firmRef): ReceivableBalance.firmKey'in "|" öncesi; birimden bağımsız.
 */
import { AppError } from "../errors/app-error.js";
import type { CollectionMode, Prisma, ReminderKind, ReplyAction } from "../generated/prisma/client.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { todayInIstanbul } from "../utils/istanbul-date.js";
import type { Db } from "./customer-registry.js";

export const firmRefOf = (firmKey: string) => firmKey.split("|")[0];

const round2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, "0");
const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const trFormat = (iso: string) => iso.split("-").reverse().join(".");
const money = (n: number) =>
  `${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;

/** "ayın 5'i", "ayın 6'sı", "ayın 10'u" (iyelik) */
const POSSESSIVE = ["u", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"];
export function dayPossessive(day: number) {
  const suffix = day === 20 ? "si" : POSSESSIVE[day % 10];
  return `${day}'${suffix}`;
}
/** "ayın 5'inde", "ayın 6'sında", "ayın 10'unda" */
export function dayLocative(day: number) {
  const p = dayPossessive(day);
  return `${p}${/[ıu]$/.test(p) ? "nda" : "nde"}`;
}

const badRequest = (message: string, code = "INVALID_INPUT") =>
  new AppError(message, { statusCode: HTTP_STATUS.BAD_REQUEST, code });

/* =================================================================
 * Kural rakamları
 * ================================================================= */

export type RuleSettings = {
  minAmount: number;
  minMonths: number;
  resendDays: number;
  maxUnanswered: number;
  /** Son 24 saatte en fazla bu kadar farklı numaraya şablon (WhatsApp numara sınırı) */
  dailyLimit: number;
};

export async function getRuleSettings(db: Db): Promise<RuleSettings> {
  const row = await db.receivableRuleSetting.findUnique({ where: { id: 1 } });
  return row
    ? {
        minAmount: Number(row.minAmount),
        minMonths: row.minMonths,
        resendDays: row.resendDays,
        maxUnanswered: row.maxUnanswered,
        dailyLimit: row.dailyLimit,
      }
    : { minAmount: 5000, minMonths: 3, resendDays: 15, maxUnanswered: 2, dailyLimit: 250 };
}

export async function updateRuleSettings(db: Db, input: RuleSettings, userId: number) {
  if (!Number.isFinite(input.minAmount) || input.minAmount < 0 || input.minAmount > 100_000_000) {
    throw badRequest("En az tutar geçerli değil.");
  }
  if (!Number.isInteger(input.minMonths) || input.minMonths < 1 || input.minMonths > 36) {
    throw badRequest("Ay sayısı 1 ile 36 arasında olmalı.");
  }
  if (!Number.isInteger(input.maxUnanswered) || input.maxUnanswered < 1 || input.maxUnanswered > 10) {
    throw badRequest("Dönüşsüz mesaj sınırı 1 ile 10 arasında olmalı.");
  }
  if (!Number.isInteger(input.resendDays) || input.resendDays < 1 || input.resendDays > 180) {
    throw badRequest("Tekrar gönderim aralığı 1 ile 180 gün arasında olmalı.");
  }
  if (!Number.isInteger(input.dailyLimit) || input.dailyLimit < 1 || input.dailyLimit > 100_000) {
    throw badRequest("Günlük WhatsApp sınırı 1 ile 100.000 arasında olmalı.");
  }
  await db.receivableRuleSetting.upsert({
    where: { id: 1 },
    create: { id: 1, ...input, updatedById: userId },
    update: { ...input, updatedById: userId },
  });
  return getRuleSettings(db);
}

/* =================================================================
 * Hatırlatma tarihleri
 * ================================================================= */

type ReminderLike = {
  id: number;
  kind: ReminderKind;
  date: Date | null;
  monthlyDay: number | null;
};

/** Tekrarlayan hatırlatmanın bugünden itibaren ilk günü */
export function nextMonthlyDate(day: number, today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  if (d <= day) return `${y}-${pad(m)}-${pad(day)}`;
  return m === 12 ? `${y + 1}-01-${pad(day)}` : `${y}-${pad(m + 1)}-${pad(day)}`;
}

/** Hatırlatmanın sıradaki günü (tek seferlikte kendi tarihi, geçmiş olabilir) */
export function reminderDate(r: ReminderLike, today: string): string {
  return r.monthlyDay ? nextMonthlyDate(r.monthlyDay, today) : dateOnly(r.date)!;
}

/* =================================================================
 * Karar: mesaj gidecek mi
 * ================================================================= */

export type DecisionStatus =
  | "send" // kurala uyuyor, gidecek
  | "remind_today" // müşterinin istediği gün geldi
  | "waiting" // hatırlatma / söz tarihine kadar bekleniyor
  | "no_message" // ayar: mesaj gönderme
  | "call" // ayar: sadece aransın
  | "no_mobile" // gidecekti ama cep numarası yok
  | "below" // kurala uymuyor
  | "no_debt" // borç yok
  | "replied" // WhatsApp'tan cevap verdi, işlenmedi
  | "recent" // son 15 günde mesaj gitti
  | "check"; // borç yalnız son yüklemede olmayan (eski) bakiyede: kontrol edilmeli

export type Decision = {
  status: DecisionStatus;
  label: string;
  reason: string | null;
  /** Borç ÷ aylık fatura tutarı (aylık tutar yoksa boş) */
  months: number | null;
};

export type FirmState = {
  mode: CollectionMode;
  modeNote: string | null;
  monthlyAmount: number | null;
  reminders: ReminderLike[];
  /** Son başarılı (iletilemeyenler hariç) mesajın günü, YYYY-MM-DD (İstanbul) */
  lastSentDay: string | null;
  /** "İşlendi" denmemiş en yeni cevap */
  pendingReply: { action: ReplyAction | null; at: string } | null;
  /** Son mesaj iletilemediyse gönderildiği numara */
  failedPhone: string | null;
  /** Son cevaptan (hiç yoksa baştan) beri iletilen şablon sayısı */
  unanswered: number;
  /** İletişim özeti: gönderilen şablon, okunan, gelen cevap */
  contact: ContactStats;
  /** Firmanın son WhatsApp cevabı (işlenmiş olsa da) */
  lastReply: LastReply | null;
  /** İş sırasından girilen sonuç: bu güne kadar (dahil değil) sıraya girmez */
  snooze: { until: string; reason: string | null } | null;
  /** Bugün bir kullanıcı bu firma için bir şey yaptı (mesaj, arama sonucu, hatırlatma…) */
  actedToday: boolean;
};

export type ContactStats = {
  sent: number;
  read: number;
  replies: number;
  lastReplyAt: string | null;
};

export const DEFAULT_FIRM_STATE: FirmState = {
  mode: "NORMAL",
  modeNote: null,
  monthlyAmount: null,
  reminders: [],
  lastSentDay: null,
  pendingReply: null,
  failedPhone: null,
  unanswered: 0,
  contact: { sent: 0, read: 0, replies: 0, lastReplyAt: null },
  snooze: null,
  lastReply: null,
  actedToday: false,
};

const REPLY_LABELS: Record<ReplyAction | "TEXT", string> = {
  PAID_CLAIM: "Ödediğini söyledi",
  CALL_ME: "Arama istedi",
  STATEMENT: "Ekstre istedi",
  TEXT: "Cevap verdi",
};

/** YYYY-MM-DD gün farkı */
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Tarihin İstanbul'daki günü */
export const istanbulDay = (d: Date) => new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);

/**
 * Mesaj kuralına giren bakiye: "son yüklemede yok" satırları kullanıcı "borç devam ediyor"
 * demedikçe sayılmaz (unconfirmed). Satırlar firma ya da grup şirketi satırlarıdır.
 */
export function effectiveBalance(
  rows: { balance: number | { toString(): string }; missing: boolean; confirmedAt: Date | null; unit?: string | null }[],
) {
  let balance = 0;
  let unconfirmed = 0;
  const byUnit = new Map<string | null, number>();
  for (const r of rows) {
    const b = Number(r.balance);
    if (r.missing && !r.confirmedAt) {
      if (b > 0) unconfirmed += b;
    } else {
      balance += b;
      const u = r.unit ?? null;
      byUnit.set(u, (byUnit.get(u) ?? 0) + b);
    }
  }
  return {
    balance: round2(balance),
    unconfirmed: round2(unconfirmed),
    /** Grup şirketi başına mesaj kuralına giren bakiye */
    units: [...byUnit].map(([unit, b]) => ({ unit, balance: round2(b) })),
  };
}

export type UnitBalance = { unit: string | null; balance: number };

/** Grup şirketindeki borç kurala uyuyor mu: tutar ya da birikmiş ay; uymuyorsa null */
export function unitRuleReason(balance: number, monthlyAmount: number | null, settings: RuleSettings): string | null {
  if (balance <= 0) return null;
  if (balance >= settings.minAmount) return `${money(settings.minAmount)} üzeri`;
  if (monthlyAmount && monthlyAmount > 0) {
    const months = Math.round((balance / monthlyAmount) * 10) / 10;
    if (months >= settings.minMonths) return `${months.toLocaleString("tr-TR")} aylık birikmiş`;
  }
  return null;
}

export function decide(
  input: {
    balance: number;
    hasMobile: boolean;
    mobile?: string | null;
    unconfirmed?: number;
    /** Grup şirketi bakiyeleri; yoksa tüm borç tek şirket sayılır */
    units?: UnitBalance[];
  },
  firm: FirmState,
  settings: RuleSettings,
  today: string,
): Decision {
  const months =
    firm.monthlyAmount && firm.monthlyAmount > 0 && input.balance > 0
      ? Math.round((input.balance / firm.monthlyAmount) * 10) / 10
      : null;
  const result = (status: DecisionStatus, label: string, reason: string | null = null): Decision => ({
    status,
    label,
    reason,
    months,
  });

  if (input.balance <= 0) {
    if (input.unconfirmed && input.unconfirmed > 0) {
      return result(
        "check",
        "Kontrol et",
        `Son yüklemede yok: eski bakiye ${money(input.unconfirmed)}. DİA'da bakın: borç devam ediyorsa onaylayın, ödendiyse sıfırlayın`,
      );
    }
    return result("no_debt", "Borcu yok");
  }
  if (firm.pendingReply) {
    return result(
      "replied",
      REPLY_LABELS[firm.pendingReply.action ?? "TEXT"],
      "Cevap yazılana (Kokpit ya da Kapso) ya da \"işlendi\" denene kadar yeni mesaj gitmez",
    );
  }
  if (firm.snooze && firm.snooze.until > today) {
    return result("waiting", `Bekliyor: ${trFormat(firm.snooze.until)}`, firm.snooze.reason);
  }
  if (firm.mode === "NO_MESSAGE") return result("no_message", "Mesaj gönderilmez", firm.modeNote);
  if (firm.mode === "CALL_ONLY") return result("call", "Aranacak", firm.modeNote);

  if (firm.reminders.length) {
    const dated = firm.reminders
      .map((r) => ({ r, date: reminderDate(r, today) }))
      .sort((a, b) => a.date.localeCompare(b.date));
    const due = dated.find((x) => x.date <= today);
    if (due && firm.lastSentDay === today) {
      return result("recent", "Bugün gönderildi", "Müşterinin istediği gün hatırlatması gitti");
    }
    if (due) {
      const why = due.r.kind === "PROMISE" ? "Ödeme sözü günü" : "Müşterinin istediği gün";
      const reason = `${why}: ${trFormat(due.date)}`;
      return input.hasMobile
        ? result("remind_today", "Bugün hatırlatılacak", reason)
        : result("no_mobile", "Numara yok", `${reason} geldi ama cep numarası yok`);
    }
    const next = dated[0];
    return result(
      "waiting",
      `Bekliyor: ${trFormat(next.date)}`,
      next.r.kind === "PROMISE" ? "Ödeme sözü verdi" : next.r.monthlyDay ? `Her ayın ${dayPossessive(next.r.monthlyDay)}` : "Müşteri bu tarihi istedi",
    );
  }

  if (firm.lastSentDay && daysBetween(firm.lastSentDay, today) < settings.resendDays) {
    return result(
      "recent",
      `Gönderildi: ${trFormat(firm.lastSentDay)}`,
      `${settings.resendDays} gün dolmadan tekrar gitmez`,
    );
  }

  if (firm.unanswered >= settings.maxUnanswered) {
    return result(
      "call",
      "Aranmalı",
      `${firm.unanswered} mesaja dönüş yok${firm.contact.read ? ` (${firm.contact.read} okundu)` : ", hiç okunmadı"}`,
    );
  }

  // Kural grup şirketi başına: her şirketin kendi bakiyesi
  const units = input.units?.length ? input.units : [{ unit: null, balance: input.balance }];
  const named = units.some((u) => u.unit);
  const reasons: string[] = [];
  for (const u of [...units].sort((a, b) => b.balance - a.balance)) {
    const why = unitRuleReason(u.balance, firm.monthlyAmount, settings);
    if (why) reasons.push(named && u.unit ? `${u.unit}: ${why}` : why);
  }
  const failed = !!firm.failedPhone && !!input.mobile && firm.failedPhone === input.mobile;
  if (!reasons.length) {
    const owed = units.filter((u) => u.balance > 0).length;
    return result(
      "below",
      "Kurala uymuyor",
      [
        owed > 1 ? "Hiçbir grup şirketindeki borç kuralı tutmuyor" : null,
        firm.monthlyAmount ? null : "Aylık fatura tutarı girilmemiş; yalnızca tutar kuralı uygulandı",
      ]
        .filter(Boolean)
        .join(". ") || null,
    );
  }
  if (failed) {
    return result("no_mobile", "İletilemedi", "Son mesaj bu numaraya iletilemedi; numarayı DİA'da düzeltin");
  }
  return input.hasMobile
    ? result("send", "Mesaj gidecek", reasons.join(" · "))
    : result("no_mobile", "Numara yok", `${reasons.join(" · ")}; cep numarası yok`);
}

/* =================================================================
 * Firma durumlarını toplu okuma (liste için)
 * ================================================================= */

export type LastMessage = {
  status: "SENT" | "DELIVERED" | "READ" | "FAILED";
  /** Son durumun zamanı */
  at: string;
  sentAt: string;
};

export type LastReply = { action: ReplyAction | null; text: string | null; at: string; handled: boolean };

export type FirmSummary = {
  mode: CollectionMode;
  modeNote: string | null;
  monthlyAmount: number | null;
  /** En yakın açık hatırlatma */
  reminder: { kind: ReminderKind; date: string; monthlyDay: number | null } | null;
  /** Son WhatsApp mesajı */
  lastMessage: LastMessage | null;
  /** İşlenmemiş cevap */
  reply: { action: ReplyAction | null; text: string | null; at: string } | null;
  contact: ContactStats & { unanswered: number };
  /** Bugün bu firma için bir iş yapıldı */
  actedToday: boolean;
  /** Son WhatsApp cevabı (işlenmiş olsa da) */
  lastReply?: LastReply | null;
  snooze: { until: string; reason: string | null } | null;
};

export async function loadFirmStates(db: Db, firmRefs: string[]) {
  const firms = await db.receivableFirm.findMany({
    where: { firmRef: { in: firmRefs } },
    select: {
      id: true,
      firmRef: true,
      mode: true,
      modeNote: true,
      monthlyAmount: true,
      snoozeUntil: true,
      snoozeReason: true,
      reminders: {
        where: { status: "ACTIVE" },
        select: { id: true, kind: true, date: true, monthlyDay: true },
      },
      messages: {
        where: { manual: false },
        orderBy: { sentAt: "desc" },
        take: 1,
        select: { status: true, phone: true, sentAt: true, deliveredAt: true, readAt: true, failedAt: true },
      },
      replies: {
        where: { handledAt: null },
        orderBy: { receivedAt: "desc" },
        take: 1,
        select: { action: true, receivedAt: true, text: true, buttonText: true },
      },
    },
  });
  // 15 gün kuralı için: iletilemeyenler hariç son mesaj
  const lastOk = await db.receivableMessage.groupBy({
    by: ["firmId"],
    where: { firm: { firmRef: { in: firmRefs } }, status: { not: "FAILED" }, manual: false },
    _max: { sentAt: true },
  });
  const lastOkByFirm = new Map(lastOk.map((m) => [m.firmId, m._max.sentAt]));

  // İletişim özeti: iletilen şablonlar ve gelen cevaplar
  const [sentRows, replyStats] = await Promise.all([
    db.receivableMessage.findMany({
      where: { firm: { firmRef: { in: firmRefs } }, manual: false, status: { not: "FAILED" } },
      select: { firmId: true, sentAt: true, status: true },
    }),
    db.receivableReply.groupBy({
      by: ["firmId"],
      where: { firm: { firmRef: { in: firmRefs } } },
      _count: { _all: true },
      _max: { receivedAt: true },
    }),
  ]);
  const replyByFirm = new Map(replyStats.map((r) => [r.firmId, r]));
  // Son WhatsApp cevabı (işlenmiş olsa da): listelerde "WhatsApp'tan döndü" göstermek için
  const lastReplies = await db.receivableReply.findMany({
    where: { firm: { firmRef: { in: firmRefs } } },
    orderBy: [{ firmId: "asc" }, { receivedAt: "desc" }],
    distinct: ["firmId"],
    select: { firmId: true, text: true, buttonText: true, action: true, receivedAt: true, handledAt: true },
  });
  const lastReplyByFirm = new Map(lastReplies.map((r) => [r.firmId, r]));
  // Bugün kullanıcı eliyle yapılan iş (otomatik Excel / webhook kayıtları sayılmaz)
  const dayStart = new Date(`${todayInIstanbul()}T00:00:00+03:00`);
  const actedRows = await db.receivableFirmLog.findMany({
    where: { firm: { firmRef: { in: firmRefs } }, userId: { not: null }, createdAt: { gte: dayStart } },
    distinct: ["firmId"],
    select: { firmId: true },
  });
  const acted = new Set(actedRows.map((r) => r.firmId));
  const sentByFirm = new Map<number, { sentAt: Date; status: string }[]>();
  for (const m of sentRows) sentByFirm.set(m.firmId, [...(sentByFirm.get(m.firmId) ?? []), m]);

  const map = new Map<string, FirmState & { lastMessage: LastMessage | null; replyText: string | null }>();
  for (const f of firms) {
    const ok = lastOkByFirm.get(f.id) ?? null;
    const reply = f.replies[0];
    const m = f.messages[0];
    map.set(f.firmRef, {
      mode: f.mode,
      modeNote: f.modeNote,
      monthlyAmount: f.monthlyAmount === null ? null : Number(f.monthlyAmount),
      reminders: f.reminders,
      snooze: f.snoozeUntil ? { until: dateOnly(f.snoozeUntil)!, reason: f.snoozeReason } : null,
      actedToday: acted.has(f.id),
      lastSentDay: ok ? istanbulDay(ok) : null,
      pendingReply: reply ? { action: reply.action, at: reply.receivedAt.toISOString() } : null,
      failedPhone: m?.status === "FAILED" ? m.phone : null,
      ...(() => {
        const sent = sentByFirm.get(f.id) ?? [];
        const r = replyByFirm.get(f.id);
        const lastReply = r?._max.receivedAt ?? null;
        return {
          // Aynı gün giden mesajlar (grup şirketi başına ayrı şablon) tek tur sayılır
          unanswered: new Set(sent.filter((x) => !lastReply || x.sentAt > lastReply).map((x) => istanbulDay(x.sentAt))).size,
          contact: {
            sent: sent.length,
            read: sent.filter((x) => x.status === "READ").length,
            replies: r?._count._all ?? 0,
            lastReplyAt: lastReply?.toISOString() ?? null,
          },
        };
      })(),
      replyText: reply ? (reply.buttonText ?? reply.text) : null,
      lastReply: (() => {
        const r = lastReplyByFirm.get(f.id);
        return r
          ? {
              action: r.action,
              text: r.buttonText ?? r.text,
              at: r.receivedAt.toISOString(),
              handled: r.handledAt !== null,
            }
          : null;
      })(),
      lastMessage: m
        ? {
            status: m.status,
            at: (m.failedAt ?? m.readAt ?? m.deliveredAt ?? m.sentAt).toISOString(),
            sentAt: m.sentAt.toISOString(),
          }
        : null,
    });
  }
  return map;
}

export function summarizeFirm(
  state: FirmState & { lastMessage?: LastMessage | null; replyText?: string | null },
  today: string,
): FirmSummary {
  const next = state.reminders
    .map((r) => ({ kind: r.kind, date: reminderDate(r, today), monthlyDay: r.monthlyDay }))
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  return {
    mode: state.mode,
    modeNote: state.modeNote,
    monthlyAmount: state.monthlyAmount,
    reminder: next ?? null,
    lastMessage: state.lastMessage ?? null,
    reply: state.pendingReply
      ? { action: state.pendingReply.action, text: state.replyText ?? null, at: state.pendingReply.at }
      : null,
    contact: { ...state.contact, unanswered: state.unanswered },
    lastReply: state.lastReply ?? null,
    actedToday: state.actedToday,
    snooze: state.snooze && state.snooze.until > today ? state.snooze : null,
  };
}

/* =================================================================
 * Firma penceresi: ayar, hatırlatmalar, geçmiş
 * ================================================================= */

/** Firmanın en son yüklemedeki toplam bakiyesi ve son ünvanı (birimler toplanır) */
async function currentFirmBalance(db: Db, firmRef: string) {
  const last = await db.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  if (!last) {
    return {
      balance: 0,
      unconfirmed: 0,
      units: [] as UnitBalance[],
      title: null as string | null,
      hasMobile: false,
      mobile: null as string | null,
    };
  }
  const rows = await db.receivableBalance.findMany({
    where: { importId: last.id, firmKey: { startsWith: `${firmRef}|` } },
    select: { balance: true, title: true, mobile: true, missing: true, confirmedAt: true, unit: true },
  });
  return {
    ...effectiveBalance(rows),
    title: rows[0]?.title ?? null,
    hasMobile: rows.some((r) => !!r.mobile),
    mobile: rows.find((r) => r.mobile)?.mobile ?? null,
  };
}

const userName = (u: { firstName: string; lastName: string } | null) =>
  u ? `${u.firstName} ${u.lastName}`.trim() : null;

export async function getFirmDetail(db: Db, firmRef: string) {
  const [firm, current, settings] = await Promise.all([
    db.receivableFirm.findUnique({
      where: { firmRef },
      select: {
        id: true,
        mode: true,
        modeNote: true,
        monthlyAmount: true,
        reminders: {
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            id: true,
            kind: true,
            date: true,
            monthlyDay: true,
            note: true,
            status: true,
            balanceAtStart: true,
            closedAt: true,
            closedNote: true,
            createdAt: true,
            createdBy: { select: { firstName: true, lastName: true } },
          },
        },
        logs: {
          orderBy: { id: "desc" },
          take: 50,
          select: { id: true, text: true, createdAt: true, user: { select: { firstName: true, lastName: true } } },
        },
      },
    }),
    currentFirmBalance(db, firmRef),
    getRuleSettings(db),
  ]);

  const today = todayInIstanbul();
  const state: FirmState = (await loadFirmStates(db, [firmRef])).get(firmRef) ?? DEFAULT_FIRM_STATE;
  const [messages, replies] = firm
    ? await Promise.all([
        db.receivableMessage.findMany({
          where: { firmId: firm.id },
          orderBy: { sentAt: "desc" },
          take: 30,
          select: {
            id: true,
            phone: true,
            templateName: true,
            balance: true,
            manual: true,
            text: true,
            status: true,
            error: true,
            sentAt: true,
            deliveredAt: true,
            readAt: true,
            failedAt: true,
            sentBy: { select: { firstName: true, lastName: true } },
          },
        }),
        db.receivableReply.findMany({
          where: { firmId: firm.id },
          orderBy: { receivedAt: "desc" },
          take: 30,
          select: {
            id: true,
            phone: true,
            text: true,
            buttonText: true,
            action: true,
            receivedAt: true,
            handledAt: true,
            handledBy: { select: { firstName: true, lastName: true } },
          },
        }),
      ])
    : [[], []];

  return {
    firmRef,
    mode: state.mode,
    modeNote: state.modeNote,
    monthlyAmount: state.monthlyAmount,
    /** Toplam bakiye (kontrol bekleyen eski bakiye dahil); kural yalnız güncel/onaylı bakiyeye bakar */
    balance: Math.round((current.balance + current.unconfirmed) * 100) / 100,
    decision: decide(
      {
        balance: current.balance,
        hasMobile: current.hasMobile,
        mobile: current.mobile,
        unconfirmed: current.unconfirmed,
        units: current.units,
      },
      state,
      settings,
      today,
    ),
    settings,
    reminders: (firm?.reminders ?? []).map((r) => ({
      id: r.id,
      kind: r.kind,
      date: dateOnly(r.date),
      monthlyDay: r.monthlyDay,
      nextDate: r.status === "ACTIVE" ? reminderDate(r, today) : null,
      note: r.note,
      status: r.status,
      balanceAtStart: Number(r.balanceAtStart),
      closedAt: r.closedAt?.toISOString() ?? null,
      closedNote: r.closedNote,
      createdAt: r.createdAt.toISOString(),
      createdBy: userName(r.createdBy),
    })),
    /** Kokpit'ten serbest cevap yazılabileceği son an (müşterinin son mesajı + 24 saat) */
    replyWindowUntil: (() => {
      const lastIn = replies[0]?.receivedAt;
      const until = lastIn ? lastIn.getTime() + 24 * 3_600_000 : 0;
      return until > Date.now() ? new Date(until).toISOString() : null;
    })(),
    messages: messages.map((m) => ({
      id: m.id,
      phone: m.phone,
      templateName: m.templateName,
      balance: m.balance === null ? null : Number(m.balance),
      manual: m.manual,
      text: m.text,
      status: m.status,
      error: m.error,
      sentAt: m.sentAt.toISOString(),
      deliveredAt: m.deliveredAt?.toISOString() ?? null,
      readAt: m.readAt?.toISOString() ?? null,
      failedAt: m.failedAt?.toISOString() ?? null,
      sentBy: userName(m.sentBy),
    })),
    replies: replies.map((r) => ({
      id: r.id,
      phone: r.phone,
      text: r.text,
      buttonText: r.buttonText,
      action: r.action,
      receivedAt: r.receivedAt.toISOString(),
      handledAt: r.handledAt?.toISOString() ?? null,
      handledBy: userName(r.handledBy),
    })),
    logs: (firm?.logs ?? []).map((l) => ({
      id: l.id,
      text: l.text,
      createdAt: l.createdAt.toISOString(),
      user: userName(l.user),
    })),
  };
}

async function ensureFirm(db: Db, firmRef: string, title: string) {
  if (!/^[cnt]:[\w-]{1,64}$/.test(firmRef)) throw badRequest("Firma anahtarı geçersiz.");
  return db.receivableFirm.upsert({
    where: { firmRef },
    create: { firmRef, title: title.slice(0, 500) },
    update: {},
    select: { id: true, mode: true, modeNote: true, monthlyAmount: true },
  });
}

const MODE_LABELS: Record<CollectionMode, string> = {
  NORMAL: "Normal",
  NO_MESSAGE: "Mesaj gönderme",
  CALL_ONLY: "Sadece aransın",
};

export async function updateFirm(
  prisma: Db,
  input: {
    firmRef: string;
    mode?: CollectionMode;
    modeNote?: string | null;
    monthlyAmount?: number | null;
  },
  userId: number,
) {
  const { title } = await currentFirmBalance(prisma, input.firmRef);
  const firm = await ensureFirm(prisma, input.firmRef, title ?? input.firmRef);
  const data: Prisma.ReceivableFirmUpdateInput = {};
  const logs: string[] = [];

  if (input.mode !== undefined && input.mode !== firm.mode) {
    data.mode = input.mode;
    logs.push(`Tahsilat ayarı: ${MODE_LABELS[firm.mode]} → ${MODE_LABELS[input.mode]}`);
  }
  if (input.modeNote !== undefined) {
    const note = input.modeNote?.trim().slice(0, 500) || null;
    if (note !== firm.modeNote) {
      data.modeNote = note;
      if (note) logs.push(`Ayar notu: ${note}`);
    }
  }
  if (input.monthlyAmount !== undefined) {
    const amount = input.monthlyAmount === null ? null : round2(input.monthlyAmount);
    if (amount !== null && (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000)) {
      throw badRequest("Aylık fatura tutarı geçerli değil.");
    }
    const old = firm.monthlyAmount === null ? null : Number(firm.monthlyAmount);
    if (amount !== old) {
      data.monthlyAmount = amount;
      logs.push(`Aylık fatura tutarı: ${old === null ? "yok" : money(old)} → ${amount === null ? "yok" : money(amount)}`);
    }
  }

  if (logs.length) {
    await prisma.receivableFirm.update({ where: { id: firm.id }, data });
    await prisma.receivableFirmLog.createMany({ data: logs.map((text) => ({ firmId: firm.id, text, userId })) });
  }
  return getFirmDetail(prisma, input.firmRef);
}

export async function addReminder(
  prisma: Db,
  input: {
    firmRef: string;
    kind: ReminderKind;
    date?: string | null;
    monthlyDay?: number | null;
    note?: string | null;
  },
  userId: number,
) {
  const today = todayInIstanbul();
  const monthly = input.monthlyDay ?? null;
  if (monthly !== null) {
    if (!Number.isInteger(monthly) || monthly < 1 || monthly > 28) throw badRequest("Ayın günü 1 ile 28 arasında olmalı.");
    if (input.kind === "PROMISE") throw badRequest("Ödeme sözü tek bir tarih için girilir.");
  } else {
    if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date))) {
      throw badRequest("Tarih seçin.");
    }
    if (input.date < today) throw badRequest("Geçmiş bir tarih seçilemez.");
  }

  const { balance, title } = await currentFirmBalance(prisma, input.firmRef);
  const firm = await ensureFirm(prisma, input.firmRef, title ?? input.firmRef);
  const note = input.note?.trim().slice(0, 500) || null;
  if (input.kind === "PROMISE") {
    // Söz alındı: firma ile konuşuldu, bekleyen WhatsApp cevapları işlenmiş sayılır
    await prisma.receivableReply.updateMany({
      where: { firmId: firm.id, handledAt: null },
      data: { handledAt: new Date(), handledById: userId },
    });
  }
  await prisma.receivableReminder.create({
    data: {
      firmId: firm.id,
      kind: input.kind,
      date: monthly === null ? new Date(`${input.date}T00:00:00Z`) : null,
      monthlyDay: monthly,
      note,
      balanceAtStart: balance,
      createdById: userId,
    },
  });
  const what =
    monthly !== null
      ? `Her ayın ${dayLocative(monthly)} hatırlatma eklendi`
      : input.kind === "PROMISE"
        ? `Ödeme sözü eklendi: ${trFormat(input.date!)}`
        : `Hatırlatma eklendi: ${trFormat(input.date!)}`;
  await prisma.receivableFirmLog.create({
    data: { firmId: firm.id, text: `${what} (bakiye ${money(balance)})${note ? ` · ${note}` : ""}`, userId },
  });
  return getFirmDetail(prisma, input.firmRef);
}

export async function cancelReminder(prisma: Db, id: number, note: string | null, userId: number) {
  const reminder = await prisma.receivableReminder.findUnique({
    where: { id },
    select: { id: true, status: true, firmId: true, kind: true, date: true, monthlyDay: true, firm: { select: { firmRef: true } } },
  });
  if (!reminder) {
    throw new AppError("Hatırlatma bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "REMINDER_NOT_FOUND" });
  }
  if (reminder.status !== "ACTIVE") throw badRequest("Hatırlatma zaten kapalı.");
  const text = note?.trim().slice(0, 500) || null;
  await prisma.receivableReminder.update({
    where: { id },
    data: { status: "CANCELLED", closedAt: new Date(), closedNote: text },
  });
  const what = reminder.monthlyDay
    ? `Her ayın ${dayPossessive(reminder.monthlyDay)} hatırlatması`
    : `${reminder.kind === "PROMISE" ? "Ödeme sözü" : "Hatırlatma"} (${trFormat(dateOnly(reminder.date)!)})`;
  await prisma.receivableFirmLog.create({
    data: { firmId: reminder.firmId, text: `${what} kapatıldı${text ? `: ${text}` : ""}`, userId },
  });
  return getFirmDetail(prisma, reminder.firm.firmRef);
}

/* =================================================================
 * Yeni yüklemeden çıkarımlar
 * ================================================================= */

/* =================================================================
 * Bugünkü iş sırası: arama sonucu
 * ================================================================= */

export type CallOutcome = "unreachable" | "paid_claim" | "talked";

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Aranan firmanın sonucu. Firma, verilen güne kadar iş sırasına girmez; işlenmemiş
 * WhatsApp cevapları işlendi sayılır (firma ile konuşuldu).
 * - unreachable: yarın tekrar sıraya girer
 * - paid_claim: 7 gün; sonraki Excel'de borç düştüyse zaten kapanır
 * - talked: 7 gün (not yazılır)
 * Ödeme sözü ayrı: addReminder(kind PROMISE).
 */
/**
 * "Son yüklemede yok" satırları (en son yüklemede):
 * - confirm → "borç devam ediyor": eski bakiye onaylanır, mesaj gidebilir
 * - close → "ödedi": bakiye 0 olur. Firma ve satır SİLİNMEZ (geçmiş, mesajlar, aramada bulunur);
 *   önceki bakiye prevBalance'ta kalır.
 * units verilirse yalnız o grup şirketleri. İkisi de firma geçmişine yazılır.
 */
export async function resolveMissing(
  prisma: Db,
  input: { firmRef: string; action: "confirm" | "close"; units?: string[] | null },
  userId: number,
) {
  const last = await prisma.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  if (!last) throw badRequest("Önce bakiye listesi yüklenmeli.");
  const norm = (u: string | null) => (u ?? "").toLocaleUpperCase("tr-TR").trim();
  const wanted = input.units?.length ? new Set(input.units.map(norm)) : null;
  const rows = (
    await prisma.receivableBalance.findMany({
      where: {
        importId: last.id,
        firmKey: { startsWith: `${input.firmRef}|` },
        missing: true,
        confirmedAt: null,
        balance: { gt: 0 },
      },
      select: { id: true, title: true, unit: true, balance: true, seenAt: true },
    })
  ).filter((r) => !wanted || wanted.has(norm(r.unit)));
  if (!rows.length) throw badRequest("Bu firmanın kontrol bekleyen eski bakiyesi yok.");

  const now = new Date();
  for (const r of rows) {
    await prisma.receivableBalance.update({
      where: { id: r.id },
      data:
        input.action === "confirm"
          ? { confirmedAt: now }
          : { confirmedAt: now, balance: 0, prevBalance: r.balance },
    });
  }
  const firm = await prisma.receivableFirm.upsert({
    where: { firmRef: input.firmRef },
    create: { firmRef: input.firmRef, title: rows[0].title.slice(0, 500) },
    update: {},
    select: { id: true },
  });
  const what = rows
    .map((r) => `${r.unit ?? "grup şirketi yok"} ${money(Number(r.balance))}${r.seenAt ? ` (${trFormat(istanbulDay(r.seenAt))} dosyasından)` : ""}`)
    .join(", ");
  await prisma.receivableFirmLog.create({
    data: {
      firmId: firm.id,
      text:
        input.action === "confirm"
          ? `Son yüklemede yoktu; borç devam ediyor olarak onaylandı: ${what}`
          : `Son yüklemede yoktu; ödendi, bakiye sıfırlandı: ${what} → 0`,
      userId,
    },
  });
  return { count: rows.length, total: round2(rows.reduce((t, r) => t + Number(r.balance), 0)) };
}

export async function recordCallOutcome(
  prisma: Db,
  input: { firmRef: string; outcome: CallOutcome; note?: string | null },
  userId: number,
) {
  const today = todayInIstanbul();
  const plan: Record<CallOutcome, { days: number; text: string; reason: string }> = {
    unreachable: { days: 1, text: "Arandı: ulaşılamadı", reason: "Arandı, ulaşılamadı; yarın tekrar" },
    paid_claim: { days: 7, text: "Arandı: ödediğini söyledi", reason: "Ödediğini söyledi; Excel'de kontrol edilecek" },
    talked: { days: 7, text: "Arandı: konuşuldu", reason: "Konuşuldu" },
  };
  const p = plan[input.outcome];
  if (!p) throw badRequest("Sonuç geçersiz.");
  const note = input.note?.trim().slice(0, 500) || null;
  const { title } = await currentFirmBalance(prisma, input.firmRef);
  const firm = await ensureFirm(prisma, input.firmRef, title ?? input.firmRef);
  const until = addDays(today, p.days);
  await prisma.receivableFirm.update({
    where: { id: firm.id },
    data: { snoozeUntil: new Date(`${until}T00:00:00Z`), snoozeReason: note ? `${p.reason} · ${note}` : p.reason },
  });
  if (input.outcome !== "unreachable") {
    await prisma.receivableReply.updateMany({
      where: { firmId: firm.id, handledAt: null },
      data: { handledAt: new Date(), handledById: userId },
    });
  }
  await prisma.receivableFirmLog.create({
    data: { firmId: firm.id, text: `${p.text}${note ? ` · ${note}` : ""} (sıraya dönüş ${trFormat(until)})`, userId },
  });
  return getFirmDetail(prisma, input.firmRef);
}

export type InferenceAction = {
  reminderId: number;
  firmId: number;
  firmRef: string;
  title: string;
  /** paid: tek seferlik kapandı · broken: söz tutulmadı · monthly_paid: tekrarlayan, ödeme görüldü */
  type: "paid" | "broken" | "monthly_paid" | "monthly_rebase";
  text: string;
  newBalance: number;
};

/**
 * Açık hatırlatmaları yeni bakiyelerle karşılaştırır. Veritabanına yazmaz;
 * önizlemede gösterilir, yüklemede applyInferences ile yazılır.
 */
export async function inferFromImport(
  db: Db,
  rows: { firmKey: string; balance: number; missing?: boolean }[],
  today: string = todayInIstanbul(),
): Promise<InferenceAction[]> {
  const reminders = await db.receivableReminder.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true,
      kind: true,
      date: true,
      monthlyDay: true,
      balanceAtStart: true,
      firm: { select: { id: true, firmRef: true, title: true } },
    },
  });
  if (!reminders.length) return [];

  const balances = new Map<string, number>();
  // Yalnız "son yüklemede yok" satırları olan firma: güncel bakiye bilinmiyor, sonuç çıkarılmaz
  const seen = new Set<string>();
  for (const r of rows) {
    const ref = firmRefOf(r.firmKey);
    balances.set(ref, round2((balances.get(ref) ?? 0) + r.balance));
    if (!r.missing) seen.add(ref);
  }

  const actions: InferenceAction[] = [];
  for (const r of reminders) {
    if (balances.has(r.firm.firmRef) && !seen.has(r.firm.firmRef)) continue;
    const inFile = balances.has(r.firm.firmRef);
    const now = balances.get(r.firm.firmRef) ?? 0;
    const before = Number(r.balanceAtStart);
    const base = { reminderId: r.id, firmId: r.firm.id, firmRef: r.firm.firmRef, title: r.firm.title, newBalance: now };
    const change = inFile ? `${money(before)} → ${money(now)}` : "firma yeni listede yok";

    if (now <= 0 || now < before - 0.5) {
      const closed = now <= 0 ? "borç kapandı" : "ödeme geldi";
      if (r.monthlyDay) {
        actions.push({
          ...base,
          type: "monthly_paid",
          text: `Her ayın ${dayPossessive(r.monthlyDay)} hatırlatması: ${closed} (${change})${now <= 0 ? ", borç olmadıkça mesaj gitmez" : ""}`,
        });
      } else {
        const what = r.kind === "PROMISE" ? "Ödeme sözü tutuldu" : "Hatırlatma kapandı";
        actions.push({ ...base, type: "paid", text: `${what}: ${closed} (${change})` });
      }
    } else if (r.monthlyDay && now > before + 0.5) {
      // Yeni fatura eklendi: sonraki karşılaştırma yeni bakiyeye göre
      actions.push({ ...base, type: "monthly_rebase", text: "" });
    } else if (r.kind === "PROMISE" && r.date && dateOnly(r.date)! < today) {
      actions.push({
        ...base,
        type: "broken",
        text: `Ödeme sözü tutulmadı: ${trFormat(dateOnly(r.date)!)} geçti, ödeme görünmüyor (${change})`,
      });
    }
  }
  return actions;
}

export async function applyInferences(tx: Db, actions: InferenceAction[], importId: number) {
  const now = new Date();
  for (const a of actions) {
    if (a.type === "paid" || a.type === "broken") {
      await tx.receivableReminder.update({
        where: { id: a.reminderId },
        data: { status: a.type === "paid" ? "PAID" : "BROKEN", closedAt: now, closedNote: a.text },
      });
    } else {
      await tx.receivableReminder.update({ where: { id: a.reminderId }, data: { balanceAtStart: a.newBalance } });
    }
  }
  const logs = actions
    .filter((a) => a.text)
    .map((a) => ({ firmId: a.firmId, text: `${a.text} · yükleme #${importId}`, userId: null }));
  if (logs.length) await tx.receivableFirmLog.createMany({ data: logs });
}

/** Önizleme özeti */
export function summarizeInferences(actions: InferenceAction[]) {
  const visible = actions.filter((a) => a.type !== "monthly_rebase");
  return {
    paid: actions.filter((a) => a.type === "paid" || a.type === "monthly_paid").length,
    broken: actions.filter((a) => a.type === "broken").length,
    items: visible.slice(0, 200).map((a) => ({ title: a.title, type: a.type, text: a.text })),
  };
}
