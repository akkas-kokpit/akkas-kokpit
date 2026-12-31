/**
 * Cari Borçlar: firmaların tahsilat ayarı, müşterinin istediği tarihte hatırlatma /
 * ödeme sözü ve "mesaj gidecek mi" kuralı.
 *
 * Kurallar (sırayla; ilk tutan karar verir)
 * 1. Hiçbir grup şirketinde borç yoksa mesaj gitmez (şirketler ayrı: birindeki alacak ötekinin borcundan düşülmez). Tekrarlayan hatırlatmanın o ayı da böylece atlanır.
 * 2. Firma WhatsApp'tan cevap verdiyse (buton ya da yazı) ve "işlendi" denmediyse
 *    yeni mesaj gitmez: "Cevap verdi" / "Arama istedi" / "Ödediğini söyledi" / "Ekstre istedi".
 * 3. Tahsilat ayarı "Mesaj gönderme" → gitmez. "Sadece aransın" → aranacaklar listesi.
 * 4. Açık hatırlatma / ödeme sözü varsa:
 *      günü geldiyse "bugün hatırlatılacak" (kural rakamlarına ve 15 güne bakılmaz,
 *      müşteri istedi; aynı gün ikinci kez gitmez),
 *      gelmediyse o güne kadar hiçbir mesaj gitmez ("bekliyor").
 * 5. Mesaj gittikten sonra: resendDays (10) gün dolmadan ve (resendAfterImport) yeni Excel yüklenip
 *    firmanın bakiyesi yeniden okunmadan tekrar gitmez → "Gönderildi: tarih". Yeni Excel'de kural
 *    yine "gider" diyorsa gider (karar 24 Aralık; eskiden yalnız 15 gün).
 * 5b. Son cevaptan ya da telefonda görüşmeden (konuşuldu / ödedi dedi) beri art arda
 *     maxUnanswered (3) şablona dönüş yoksa → "Aranmalı"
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
import { foreignPhone, isForeignNumber, showForeign } from "../utils/foreign-phone.js";
import { AppError } from "../errors/app-error.js";
import type { CollectionMode, Prisma, ReminderKind, ReplyAction } from "../generated/prisma/client.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { todayInIstanbul } from "../utils/istanbul-date.js";
import type { Db } from "./customer-registry.js";
import { codeKeyOf, isFirmRef, unitKeyOf } from "../utils/cari-code.js";

export const MEDIA_TYPES = ["image", "document", "audio", "video", "sticker"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

/**
 * Eski kayıtlarda medya türü saklanmadı; Kapso'nun yazı karşılığından tahmin edilir
 * ("Image attached", "[image]" gibi). Görsel istendiğinde Kapso'dan doğrulanır.
 */
export function guessMediaType(text: string | null | undefined): MediaType | null {
  const t = (text ?? "").trim().toLowerCase();
  if (!t) return null;
  // Kapso: "Image attached (image_x.jpeg) [Size: 3.0 KB | Type: image/jpeg] URL: https://app.kapso.ai/..."
  const m =
    /^(image|photo|document|file|audio|voice|video|sticker) attached\b/.exec(t) ??
    (t.length <= 40 ? /^\[(image|photo|document|file|audio|voice|video|sticker)\]/.exec(t) : null);
  if (!m) return null;
  const word = m[1];
  return word === "photo" ? "image" : word === "file" ? "document" : word === "voice" ? "audio" : (word as MediaType);
}

const MEDIA_SUMMARY: Record<MediaType, string> = {
  image: "📷 Görsel gönderdi",
  document: "📄 Belge gönderdi",
  audio: "🎤 Ses kaydı gönderdi",
  video: "🎬 Video gönderdi",
  sticker: "Çıkartma gönderdi",
};

/** Listelerde gösterilecek cevap yazısı: buton > görsel özeti (+ açıklama) > yazı */
export function replySummary(r: { buttonText: string | null; text: string | null; mediaType?: string | null }) {
  if (r.buttonText) return r.buttonText;
  if (r.mediaType === "reaction") return `${r.text ?? ""} ile tepki verdi`.trim();
  const type = (r.mediaType as MediaType | null | undefined) ?? guessMediaType(r.text);
  if (type) return `${MEDIA_SUMMARY[type] ?? "Dosya gönderdi"}${r.mediaType && r.text ? `: ${r.text}` : ""}`;
  return r.text;
}

export const firmRefOf = (firmKey: string) => firmKey.split("|")[0];

/** 905301130153 → 0530 113 01 53 */
export function trMobile(phone: string) {
  if (isForeignNumber(phone)) return showForeign(phone);
  const d = phone.replace(/\D/g, "").replace(/^90/, "");
  return d.length === 10 ? `0${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8)}` : phone;
}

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
  /** Bu tutarın altındaki bakiyeye (kuruş farkı, küçük artık) kaç aylık olursa olsun mesaj gitmez */
  minBalance: number;
  /**
   * Düzenli ödeyen: son bu kadar günde ödeme geldiyse ve açıkta tek fatura kaldıysa ya da kalan borç
   * gelen ödemenin regularRatio katını geçmiyorsa mesaj gitmez (karar 24 Aralık). 0 = kapalı.
   */
  regularDays: number;
  regularRatio: number;
  minMonths: number;
  resendDays: number;
  /** Mesaj gittikten sonra yeni Excel yüklenmeden (bakiye yeniden okunmadan) tekrar gitmez (karar 24 Aralık) */
  resendAfterImport: boolean;
  maxUnanswered: number;
  /** Son 24 saatte en fazla bu kadar farklı numaraya şablon (WhatsApp numara sınırı) */
  dailyLimit: number;
  /** Bakiye bu kadar günden eskiyse o grup şirketine mesaj gitmez ("Excel bekleniyor") */
  maxBalanceAge: number;
};

export async function getRuleSettings(db: Db): Promise<RuleSettings> {
  const row = await db.receivableRuleSetting.findUnique({ where: { id: 1 } });
  return row
    ? {
        minAmount: Number(row.minAmount),
        minBalance: Number(row.minBalance),
        regularDays: row.regularDays,
        regularRatio: Number(row.regularRatio),
        minMonths: row.minMonths,
        resendDays: row.resendDays,
        resendAfterImport: row.resendAfterImport,
        maxUnanswered: row.maxUnanswered,
        dailyLimit: row.dailyLimit,
        maxBalanceAge: row.maxBalanceAge,
      }
    : { minAmount: 5000, minBalance: 1000, regularDays: 30, regularRatio: 2, minMonths: 3, resendDays: 10, resendAfterImport: true, maxUnanswered: 3, dailyLimit: 250, maxBalanceAge: 14 };
}

export async function updateRuleSettings(db: Db, input: RuleSettings, userId: number) {
  validateRuleSettings(input);
  await db.receivableRuleSetting.upsert({
    where: { id: 1 },
    create: { id: 1, ...input, updatedById: userId },
    update: { ...input, updatedById: userId },
  });
  return getRuleSettings(db);
}

/** Kural ayarları geçerli mi (kaydetmede ve önizlemede) */
export function validateRuleSettings(input: RuleSettings) {
  if (!Number.isFinite(input.minAmount) || input.minAmount < 0 || input.minAmount > 100_000_000) {
    throw badRequest("En az tutar geçerli değil.");
  }
  if (!Number.isFinite(input.minBalance) || input.minBalance < 0 || input.minBalance > input.minAmount) {
    throw badRequest("Küçük bakiye sınırı 0 ile en az borç tutarı arasında olmalı.");
  }
  if (!Number.isInteger(input.regularDays) || input.regularDays < 0 || input.regularDays > 120) {
    throw badRequest("Düzenli ödeme süresi 0 ile 120 gün arasında olmalı (0 = kapalı).");
  }
  if (!Number.isFinite(input.regularRatio) || input.regularRatio < 0 || input.regularRatio > 20) {
    throw badRequest("Düzenli ödemede kalan borç oranı 0 ile 20 kat arasında olmalı.");
  }
  if (!Number.isInteger(input.minMonths) || input.minMonths < 1 || input.minMonths > 36) {
    throw badRequest("Ay sayısı 1 ile 36 arasında olmalı.");
  }
  if (!Number.isInteger(input.maxUnanswered) || input.maxUnanswered < 1 || input.maxUnanswered > 10) {
    throw badRequest("Dönüşsüz mesaj sınırı 1 ile 10 arasında olmalı.");
  }
  if (typeof input.resendAfterImport !== "boolean") {
    throw badRequest("\"Yeni Excel yüklenmeden tekrar gitmesin\" ayarı geçerli değil.");
  }
  if (!Number.isInteger(input.resendDays) || input.resendDays < 1 || input.resendDays > 180) {
    throw badRequest("Tekrar gönderim aralığı 1 ile 180 gün arasında olmalı.");
  }
  if (!Number.isInteger(input.dailyLimit) || input.dailyLimit < 1 || input.dailyLimit > 100_000) {
    throw badRequest("Günlük WhatsApp sınırı 1 ile 100.000 arasında olmalı.");
  }
  if (!Number.isInteger(input.maxBalanceAge) || input.maxBalanceAge < 1 || input.maxBalanceAge > 90) {
    throw badRequest("Bakiyenin en fazla kaç günlük olacağı 1 ile 90 gün arasında olmalı.");
  }
}

/* =================================================================
 * Hatırlatma tarihleri
 * ================================================================= */

type ReminderLike = {
  id: number;
  kind: ReminderKind;
  date: Date | null;
  monthlyDay: number | null;
  everyMonths?: number | null;
};

/** Tekrarlayan hatırlatmanın bugünden itibaren ilk günü */
export function nextMonthlyDate(day: number, today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  if (d <= day) return `${y}-${pad(m)}-${pad(day)}`;
  return m === 12 ? `${y + 1}-01-${pad(day)}` : `${y}-${pad(m + 1)}-${pad(day)}`;
}

/**
 * "N ayda bir" hatırlatmanın bugünden itibaren ilk günü: ilk tarih, sonra N ay, 2N ay…
 * (ayın günü o ayda yoksa ayın son günü: 31 Ocak + 3 ay → 30 Nisan)
 */
export function nextEveryMonthsDate(first: string, every: number, today: string): string {
  if (first >= today) return first;
  const [y, m, d] = first.split("-").map(Number);
  for (let k = 1; k < 600; k++) {
    const total = m - 1 + k * every;
    const yy = y + Math.floor(total / 12);
    const mm = (total % 12) + 1;
    const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    const day = `${yy}-${pad(mm)}-${pad(Math.min(d, last))}`;
    if (day >= today) return day;
  }
  return first;
}

/** Tekrarlayan hatırlatma mı (her ay ya da N ayda bir) */
export const isRecurring = (r: { monthlyDay: number | null; everyMonths?: number | null }) =>
  !!r.monthlyDay || !!r.everyMonths;

/** Tekrarlayan hatırlatmanın adı: "Her ayın 5'i" / "3 ayda bir" */
export const recurringLabel = (r: { monthlyDay: number | null; everyMonths?: number | null }) =>
  r.everyMonths ? `${r.everyMonths} ayda bir` : `Her ayın ${dayPossessive(r.monthlyDay!)}`;

/** Hatırlatmanın sıradaki günü (tek seferlikte kendi tarihi, geçmiş olabilir) */
export function reminderDate(r: ReminderLike, today: string): string {
  if (r.everyMonths && r.date) return nextEveryMonthsDate(dateOnly(r.date)!, r.everyMonths, today);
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
  | "check" // borç yalnız son yüklemede olmayan (eski) bakiyede: kontrol edilmeli
  | "stale" // kurala uyuyor ama bakiye çok eski: güncel Excel bekleniyor
  | "remind_wait" // söz / hatırlatma günü geldi ama o gün ya da sonra yüklenmiş Excel yok
  | "notice"; // "Mesaj gönderme" firması: kurala uyan borcu var, ara ara bakiye uyarısı

export type Decision = {
  status: DecisionStatus;
  label: string;
  reason: string | null;
  /** Borç ÷ aylık fatura tutarı (aylık tutar yoksa boş) */
  months: number | null;
  /** Mesajı gidecek grup şirketleri (send / remind_today); boş = belirtilmemiş şirket */
  units?: (string | null)[];
  /** Hafta sonu: gidecekti ama cumartesi/pazar mesaj gitmez, pazartesi gider */
  weekend?: boolean;
  /** "recent": 15 günlük bekleme sürüyor; "Beklemeyi kaldır" ile elle gönderilebilir */
  canForce?: boolean;
};

/** Cumartesi / pazar (YYYY-MM-DD) */
export const isWeekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

export type FirmState = {
  mode: CollectionMode;
  modeNote: string | null;
  monthlyAmount: number | null;
  reminders: ReminderLike[];
  /** Son başarılı (iletilemeyenler hariç) mesajın günü, YYYY-MM-DD (İstanbul) */
  lastSentDay: string | null;
  /** Son başarılı şablonun anı (ISO): sonra yeni Excel okundu mu */
  lastSentAt?: string | null;
  /** "İşlendi" denmemiş en yeni cevap */
  pendingReply: { action: ReplyAction | null; at: string; id?: number; seenBy?: ReplySeen[] } | null;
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
  /** Müşterinin WhatsApp araması açılamadı, henüz geri aranmadı: kaydın anı (ISO) */
  callback?: string | null;
};

export type ContactStats = {
  sent: number;
  read: number;
  replies: number;
  lastReplyAt: string | null;
  /** Son konuşmadan (cevap ya da ulaşılan arama) beri arka arkaya "ulaşılamadı" aramaları */
  unreachable?: number;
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
 * Mesaj kuralına giren bakiye. Her grup şirketi ayrı bir şirkettir: bir şirketteki alacak
 * başka şirketteki borçtan DÜŞÜLMEZ. balance = borçlu şirketlerin borçları toplamı (artılar),
 * credit = alacaklı şirketlerin alacakları toplamı. "Son yüklemede yok" satırları kullanıcı
 * "borç devam ediyor" demedikçe sayılmaz (unconfirmed).
 */
export function effectiveBalance(
  rows: {
    balance: number | { toString(): string };
    missing: boolean;
    confirmedAt: Date | null;
    unit?: string | null;
    /** Bakiyenin Excel'den okunduğu an (güncellik) */
    seenAt?: Date | null;
    /** Vadesi geçmiş faturalardan (DİA ayrıntılı liste) */
    oldestUnpaid?: Date | null;
    invoiceMonthly?: number | { toString(): string } | null;
    /** Bir önceki yüklemedeki bakiye: düştüyse son Excel'de ödeme geldi */
    prevBalance?: number | { toString(): string } | null;
    /** Açık faturalar (DİA ayrıntılı liste): [{ left, … }] */
    invoices?: unknown;
  }[],
  /** Bu ay gelen ödeme, grup şirketine göre (paymentsThisMonth) */
  monthPaid?: Map<string, number>,
  /** Son N günde gelen ödeme, grup şirketine göre (paymentsRecent; düzenli ödeme kuralı) */
  recentPaid?: Map<string, number>,
) {
  let unconfirmed = 0;
  const byUnit = new Map<string | null, number>();
  const seenByUnit = new Map<string | null, Date>();
  const oldestByUnit = new Map<string | null, Date>();
  const monthlyByUnit = new Map<string | null, number>();
  const paidByUnit = new Map<string | null, number>();
  const leftsByUnit = new Map<string | null, number[]>();
  for (const r of rows) {
    const b = Number(r.balance);
    if (r.missing && !r.confirmedAt) {
      if (b > 0) unconfirmed += b;
    } else {
      const u = r.unit ?? null;
      byUnit.set(u, (byUnit.get(u) ?? 0) + b);
      if (r.seenAt && (!seenByUnit.has(u) || seenByUnit.get(u)! < r.seenAt)) seenByUnit.set(u, r.seenAt);
      if (r.oldestUnpaid && (!oldestByUnit.has(u) || oldestByUnit.get(u)! > r.oldestUnpaid)) oldestByUnit.set(u, r.oldestUnpaid);
      if (r.invoiceMonthly !== null && r.invoiceMonthly !== undefined) {
        monthlyByUnit.set(u, (monthlyByUnit.get(u) ?? 0) + Number(r.invoiceMonthly));
      }
      if (Array.isArray(r.invoices)) {
        const lefts = (r.invoices as { left?: unknown }[]).map((i) => Number(i.left) || 0).filter((l) => l > 0);
        leftsByUnit.set(u, [...(leftsByUnit.get(u) ?? []), ...lefts]);
      }
      // Son Excel'de ödeme: önceki bakiyeden düşüş (yalnız listede okunan satır)
      if (!r.missing && r.prevBalance !== null && r.prevBalance !== undefined) {
        const drop = Number(r.prevBalance) - b;
        if (drop > 0.5) paidByUnit.set(u, (paidByUnit.get(u) ?? 0) + drop);
      }
    }
  }
  const units: UnitBalance[] = [...byUnit].map(([unit, b]) => ({
    unit,
    balance: round2(b),
    seenAt: seenByUnit.has(unit) ? istanbulDay(seenByUnit.get(unit)!) : null,
    oldestUnpaid: oldestByUnit.has(unit) ? oldestByUnit.get(unit)!.toISOString().slice(0, 10) : null,
    invoiceMonthly: monthlyByUnit.has(unit) ? round2(monthlyByUnit.get(unit)!) : null,
    paidInLast: paidByUnit.has(unit) ? round2(paidByUnit.get(unit)!) : null,
    paidThisMonth: monthPaid?.get(unit ?? "") ?? null,
    paidRecent: recentPaid?.get(unit ?? "") ?? null,
    openLefts: leftsByUnit.get(unit) ?? null,
  }));
  const lastRead = rows
    .filter((r) => !r.missing && r.seenAt)
    .reduce<Date | null>((m, r) => (!m || r.seenAt! > m ? r.seenAt! : m), null);
  return {
    /** Bakiyenin Excel'den en son okunduğu an (ISO): mesajdan sonra yeni Excel geldi mi */
    lastReadAt: lastRead ? lastRead.toISOString() : null,
    balance: round2(units.reduce((t, u) => t + Math.max(0, u.balance), 0)),
    credit: round2(units.reduce((t, u) => t + Math.max(0, -u.balance), 0)),
    unconfirmed: round2(unconfirmed),
    /** Grup şirketi başına mesaj kuralına giren bakiye (alacaklı şirket eksi) */
    units,
  };
}

/**
 * seenAt: bakiyenin okunduğu gün (YYYY-MM-DD, İstanbul); bilinmiyorsa güncel sayılır.
 * oldestUnpaid / invoiceMonthly: DİA ayrıntılı listesindeki vadesi geçmiş faturalardan.
 */
export type UnitBalance = {
  unit: string | null;
  balance: number;
  seenAt?: string | null;
  oldestUnpaid?: string | null;
  invoiceMonthly?: number | null;
  /** Son Excel'de gelen ödeme (önceki yüklemeye göre bakiye düşüşü) */
  paidInLast?: number | null;
  /** Bu ay yüklenen Excel'ler arasında gelen ödeme (takvimde bu ay yeşil/sarı) */
  paidThisMonth?: number | null;
  /** Son N günde (Kural: düzenli ödeme süresi) gelen ödeme */
  paidRecent?: number | null;
  /** Açık faturaların kalan tutarları; fatura bilgisi yoksa null */
  openLefts?: number[] | null;
};

/** İki gün arasındaki tam ay sayısı (2026-01-01 → 2026-12-08: 11) */
export function fullMonthsBetween(from: string, to: string) {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.max(0, (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0));
}

/**
 * Grup şirketindeki borç kurala uyuyor mu: tutar ya da birikmiş ay; uymuyorsa null.
 * Ay: faturalar varsa en eski ödenmemiş faturanın tarihinden (gerçek), yoksa
 * borç ÷ aylık tutar (firmada elle girilen; yoksa faturalardan bulunan).
 */
/**
 * Bu ay gelen ödeme: bu ay yüklenen Excel'ler arasında (ve aydan önceki son yüklemeye göre)
 * bakiye düşüşlerinin toplamı; firma → grup şirketi ("" = yok) → tutar. Ödeme takvimindeki
 * bu ayın kutusuyla aynı hesap. Bu ay hiç yükleme yoksa boş.
 */
export async function paymentsThisMonth(db: Db, refs: string[] | null, today: string = todayInIstanbul()) {
  return paymentsSince(db, refs, new Date(`${today.slice(0, 7)}-01T00:00:00+03:00`));
}

/** Son `days` günde yüklenen Excel'ler arasında gelen ödeme (düzenli ödeme kuralı); 0 gün = boş */
export async function paymentsRecent(db: Db, refs: string[] | null, days: number, today: string = todayInIstanbul()) {
  if (days <= 0) return new Map<string, Map<string, number>>();
  return paymentsSince(db, refs, new Date(new Date(`${today}T00:00:00+03:00`).getTime() - days * 86_400_000));
}

/** Bir tarihten sonra yüklenen Excel'ler arasında gelen ödeme (bakiye düşüşleri), firma → grup şirketi → tutar */
async function paymentsSince(db: Db, refs: string[] | null, monthStart: Date) {
  const result = new Map<string, Map<string, number>>();
  const inMonth = await db.receivableImport.findMany({
    where: { createdAt: { gte: monthStart } },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  if (!inMonth.length || (refs && !refs.length)) return result;
  const before = await db.receivableImport.findFirst({
    where: { createdAt: { lt: monthStart } },
    orderBy: { id: "desc" },
    select: { id: true },
  });
  const ids = [...(before ? [before.id] : []), ...inMonth.map((i) => i.id)];
  const order = new Map(ids.map((id, i) => [id, i]));
  const rows = await db.receivableBalance.findMany({
    where: {
      importId: { in: ids },
      missing: false,
      ...(refs ? { OR: refs.map((ref) => ({ firmKey: { startsWith: `${ref}|` } })) } : {}),
    },
    select: { importId: true, firmKey: true, unit: true, balance: true },
  });
  const series = new Map<string, { ref: string; unit: string; values: (number | null)[] }>();
  for (const r of rows) {
    const ref = firmRefOf(r.firmKey);
    const unit = r.unit ?? "";
    const key = `${ref}\u0000${unit}`;
    const item = series.get(key) ?? { ref, unit, values: new Array<number | null>(ids.length).fill(null) };
    const i = order.get(r.importId)!;
    item.values[i] = (item.values[i] ?? 0) + Number(r.balance);
    series.set(key, item);
  }
  for (const { ref, unit, values } of series.values()) {
    let prev: number | null = null;
    let paid = 0;
    for (const v of values) {
      if (v === null) continue;
      if (prev !== null && prev - v > 0.5) paid += prev - v;
      prev = v;
    }
    if (paid > 0.5) {
      const units = result.get(ref) ?? new Map<string, number>();
      units.set(unit, round2(paid));
      result.set(ref, units);
    }
  }
  return result;
}

/** Bu ay ya da son Excel'de gelen ödeme (hangisi büyükse) */
export const recentPayment = (u: UnitBalance) => Math.max(u.paidThisMonth ?? 0, u.paidInLast ?? 0);

/**
 * Düzenli ödüyor (karar 24 Aralık): son `regularDays` günde ödeme geldi ve
 * - açıkta tek fatura kaldı (küçük bakiye sınırının altındaki artıklar sayılmaz), ya da
 * - kalan borç gelen ödemenin `regularRatio` katını geçmiyor.
 * Örn. her ay faturayı bir sonraki ay ödeyen firma: elinde hep bir aylık fatura açık durur.
 */
export function regularPayer(u: UnitBalance, settings: RuleSettings): string | null {
  if (settings.regularDays <= 0 || u.balance <= 0) return null;
  const paid = Math.max(u.paidRecent ?? 0, u.paidInLast ?? 0);
  if (paid <= 0.5) return null;
  const open = u.openLefts ? u.openLefts.filter((l) => l >= settings.minBalance).length : null;
  if (open !== null && open <= 1) {
    return `son ${settings.regularDays} günde ${money(paid)} ödeme geldi, açıkta tek fatura var`;
  }
  if (settings.regularRatio > 0 && u.balance <= paid * settings.regularRatio + 0.5) {
    return `son ${settings.regularDays} günde ${money(paid)} ödeme geldi, kalan borç bunun ${(
      Math.round((u.balance / paid) * 10) / 10
    ).toLocaleString("tr-TR")} katı`;
  }
  return null;
}

export function unitRuleReason(
  u: UnitBalance,
  monthlyAmount: number | null,
  settings: RuleSettings,
  today: string,
): string | null {
  const balance = u.balance;
  if (balance <= 0) return null;
  // Kuruş farkı / küçük artık: kaç aylık olursa olsun mesaj gitmez (karar 24 Aralık)
  if (balance < settings.minBalance) return null;
  // Düzenli ödeyen firma: borç en az tutarı geçse de mesaj gitmez
  if (regularPayer(u, settings)) return null;
  const unpaidMonths = u.oldestUnpaid ? fullMonthsBetween(u.oldestUnpaid, today) : null;
  const monthsText = unpaidMonths !== null && unpaidMonths >= settings.minMonths ? `${unpaidMonths} aydır ödenmiyor` : null;
  if (balance >= settings.minAmount) return [`${money(settings.minAmount)} üzeri`, monthsText].filter(Boolean).join(", ");
  // En az tutarın altında ve bu ay (ya da son Excel'de) ödeme geldiyse: kaç aylık olduğuna
  // bakılmaz, mesaj gitmez; ay değişince kural yine çalışır (karar 17 Aralık)
  if (recentPayment(u) > 0) return null;
  if (monthsText) return monthsText;
  const monthly = monthlyAmount ?? u.invoiceMonthly ?? null;
  if (unpaidMonths === null && monthly && monthly > 0) {
    const months = Math.round((balance / monthly) * 10) / 10;
    if (months >= settings.minMonths) return `${months.toLocaleString("tr-TR")} aylık birikmiş`;
  }
  return null;
}

export function decide(
  input: Parameters<typeof decideRules>[0],
  firm: FirmState,
  settings: RuleSettings,
  today: string,
): Decision {
  const d = decideRules(input, firm, settings, today);
  // Hafta sonu mesaj gitmez: bekleme / söz günü cumartesi-pazar dolduysa pazartesi gider
  if ((d.status === "send" || d.status === "remind_today") && isWeekend(today)) {
    return { ...d, label: "Pazartesi gidecek", reason: `Hafta sonu mesaj gitmez · ${d.reason ?? d.label}`, weekend: true };
  }
  return d;
}

function decideRules(
  input: {
    balance: number;
    hasMobile: boolean;
    mobile?: string | null;
    unconfirmed?: number;
    /** Grup şirketi bakiyeleri; yoksa tüm borç tek şirket sayılır */
    units?: UnitBalance[];
    /** Bakiyenin Excel'den en son okunduğu an (ISO) */
    lastReadAt?: string | null;
  },
  firm: FirmState,
  settings: RuleSettings,
  today: string,
): Decision {
  // Aylık tutar: firmada elle girilen; yoksa faturalardan bulunan (grup şirketlerinin toplamı)
  const invoiceMonthly = (input.units ?? []).reduce((t, u) => t + (u.invoiceMonthly ?? 0), 0);
  const monthlyFor = firm.monthlyAmount ?? (invoiceMonthly > 0 ? invoiceMonthly : null);
  const months =
    monthlyFor && monthlyFor > 0 && input.balance > 0 ? Math.round((input.balance / monthlyFor) * 10) / 10 : null;
  const result = (status: DecisionStatus, label: string, reason: string | null = null): Decision => ({
    status,
    label,
    reason,
    months,
  });

  const units: UnitBalance[] = input.units?.length ? input.units : [{ unit: null, balance: input.balance }];
  const owedUnits = units.filter((u) => u.balance > 0);

  if (input.balance <= 0) {
    if (input.unconfirmed && input.unconfirmed > 0) {
      return result(
        "check",
        "Yeni listede yok",
        `Son yüklenen listede yok (eski bakiye ${money(input.unconfirmed)}): mesaj gitmez. Borç sürüyorsa "Borç devam ediyor" ile mesaj listesine alınabilir`,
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
  // Müşteri WhatsApp'tan aradı, açılamadı: geri aranana kadar aranacaklarda (mesaj gitmez)
  if (firm.callback) {
    return result(
      "call",
      "Geri aranacak",
      `WhatsApp'tan aradı, açılamadı (${trFormat(istanbulDay(new Date(firm.callback)))}): geri arayıp sonucu girin`,
    );
  }
  if (firm.snooze && firm.snooze.until > today) {
    return result("waiting", `Bekliyor: ${trFormat(firm.snooze.until)}`, firm.snooze.reason);
  }
  // "Mesaj gönderme" / "Sadece aransın": WhatsApp hiç gitmez, söz / hatırlatma takibi yok;
  // eski bakiye ve tutar kuralı yine bakılır. Kurala uyunca "Sadece aransın" → "Aranacak",
  // "Mesaj gönderme" → "Bakiye uyarısı" ("Gördüm" denince tekrar-gönderim süresi kadar susar)
  const callMode = firm.mode !== "NORMAL";
  const modeName = firm.mode === "NO_MESSAGE" ? "Mesaj gönderilmez" : "Sadece aransın";
  const withNote = (text: string) => [firm.modeNote, text].filter(Boolean).join(" · ");

  if (!callMode && firm.reminders.length) {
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
      if (!input.hasMobile) return result("no_mobile", "Numara yok", `${reason} geldi ama cep numarası yok`);
      // Ödediyse mesaj gitmesin: söz günü ya da sonra yüklenmiş Excel'deki bakiyeyle gider
      // (o Excel ödendiğini gösterirse söz kendiliğinden "ödendi" kapanır)
      const fresh = owedUnits.filter((u) => !u.seenAt || u.seenAt >= due.date);
      if (!fresh.length) {
        return result(
          "remind_wait",
          "Hatırlatma günü · Excel bekleniyor",
          `${reason}. O gün ya da sonra yüklenmiş Excel yok: güncel Excel yüklenince ödediyse söz kapanır, ödemediyse hatırlatma gider`,
        );
      }
      return { ...result("remind_today", "Bugün hatırlatılacak", reason), units: fresh.map((u) => u.unit) };
    }
    const next = dated[0];
    return result(
      "waiting",
      `Bekliyor: ${trFormat(next.date)}`,
      next.r.kind === "PROMISE" ? "Ödeme sözü verdi" : isRecurring(next.r) ? recurringLabel(next.r) : "Müşteri bu tarihi istedi",
    );
  }

  // Mesajdan sonra: en az resendDays gün ve (ayarlıysa) yeni Excel yüklenip bakiye yeniden okunmalı
  const tooSoon = !!firm.lastSentDay && daysBetween(firm.lastSentDay, today) < settings.resendDays;
  const noNewExcel =
    settings.resendAfterImport &&
    !!firm.lastSentAt &&
    !(input.lastReadAt && input.lastReadAt > firm.lastSentAt);
  if (!callMode && firm.lastSentDay && (tooSoon || noNewExcel)) {
    return {
      ...result(
        "recent",
        `Gönderildi: ${trFormat(firm.lastSentDay)}`,
        tooSoon
          ? `${settings.resendDays} gün dolmadan tekrar gitmez`
          : "Yeni Excel yüklenince kurala yeniden bakılır; o zamana kadar tekrar gitmez",
      ),
      // Aynı gün ikinci mesaj hiçbir zaman gitmez
      canForce: firm.lastSentDay !== today,
    };
  }

  if (!callMode && firm.unanswered >= settings.maxUnanswered) {
    return result(
      "call",
      "Aranmalı",
      `${firm.unanswered} mesaja dönüş yok${firm.contact.read ? ` (${firm.contact.read} okundu)` : ", hiç okunmadı"}`,
    );
  }

  // Kural grup şirketi başına: her şirketin kendi bakiyesi. Bakiyesi çok eski (Excel
  // yüklenmemiş) şirkete mesaj gitmez: "Excel bekleniyor"
  const named = units.some((u) => u.unit);
  const reasons: string[] = [];
  const sendUnits: (string | null)[] = [];
  const staleUnits: string[] = [];
  for (const u of [...units].sort((a, b) => b.balance - a.balance)) {
    const why = unitRuleReason(u, firm.monthlyAmount, settings, today);
    if (!why) continue;
    const age = u.seenAt ? daysBetween(u.seenAt, today) : 0;
    if (age > settings.maxBalanceAge) {
      staleUnits.push(`${u.unit ?? "Bakiye"} ${age} gün önceki Excel'den (${trFormat(u.seenAt!)})`);
      continue;
    }
    reasons.push(named && u.unit ? `${u.unit}: ${why}` : why);
    sendUnits.push(u.unit);
  }
  const failed = !!firm.failedPhone && !!input.mobile && firm.failedPhone === input.mobile && !callMode;
  // Son mesaj bu numaraya iletilemedi (WhatsApp yok / eski sürüm / engel): aranacaklara düşer.
  // Numara değişince (İletişim sekmesi) kendiliğinden kalkar, yeni numaraya mesaj gider.
  const unreachable = () =>
    result(
      "call",
      "Aranacak · mesaj ulaşılamadı",
      `WhatsApp mesajı ${trMobile(firm.failedPhone!)} numarasına ulaşılamadı: arayıp WhatsApp kullanan numarayı alın (İletişim sekmesinden öncelikli yapın)`,
    );
  // "Mesaj gönderme": eski bakiye de uyarıda görünür (mesaj gitmeyeceği için Excel beklenmez)
  if (firm.mode === "NO_MESSAGE" && !reasons.length && staleUnits.length) {
    return result("notice", "Bakiye uyarısı", withNote(`${modeName} · ${staleUnits.join(" · ")}`));
  }
  if (callMode && reasons.length) {
    return firm.mode === "NO_MESSAGE"
      ? result("notice", "Bakiye uyarısı", withNote(`${modeName} · ${reasons.join(" · ")}`))
      : result("call", "Aranacak", withNote(`${modeName} · ${reasons.join(" · ")}`));
  }
  if (!reasons.length && staleUnits.length) {
    if (failed) return unreachable();
    return result(
      "stale",
      "Excel bekleniyor",
      `${staleUnits.join(" · ")}: ${settings.maxBalanceAge} günden eski bakiyeyle ${callMode ? "aranmaz" : "mesaj gitmez"}, güncel Excel'i yükleyin`,
    );
  }
  if (!reasons.length) {
    const owed = units.filter((u) => u.balance > 0).length;
    if (callMode) return result(firm.mode === "NO_MESSAGE" ? "no_message" : "below", `${modeName} · kurala uymuyor`, firm.modeNote);
    const paidHold = units.some((u) => u.balance > 0 && u.balance < settings.minAmount && recentPayment(u) > 0);
    // Düzenli ödüyor: ödeme geliyor, elde hep bir aylık fatura açık (karar 24 Aralık)
    const regular = units
      .map((u) => ({ u, why: regularPayer(u, settings) }))
      .filter((x): x is { u: UnitBalance; why: string } => !!x.why);
    if (regular.length) {
      return result(
        "below",
        "Düzenli ödüyor · mesaj gitmez",
        regular.map(({ u, why }) => (named && u.unit ? `${u.unit}: ${why}` : why)).join(" · "),
      );
    }
    // Bütün borcu küçük artık (ör. ₺0,40 kuruş farkı, ₺12): mesaj gitmez
    const tiny = owed > 0 && units.every((u) => u.balance <= 0 || u.balance < settings.minBalance);
    if (tiny && !paidHold) {
      return result(
        "below",
        "Küçük bakiye · mesaj gitmez",
        `Kalan borç ${money(settings.minBalance)} altında (kuruş farkı ya da küçük artık); kaç aylık olursa olsun mesaj gitmez`,
      );
    }
    return result(
      "below",
      paidHold ? "Bu ay ödeme geldi · mesaj gitmez" : "Kurala uymuyor",
      [
        units.some((u) => u.balance > 0 && u.balance < settings.minAmount && recentPayment(u) > 0)
          ? `Bu ay ödeme geldi (${units
              .filter((u) => recentPayment(u) > 0)
              .map((u) => money(recentPayment(u)))
              .join(", ")}); ${money(settings.minAmount)} altı borca ay sonuna kadar mesaj gitmez`
          : null,
        owed > 1 ? "Hiçbir grup şirketindeki borç kuralı tutmuyor" : null,
        firm.monthlyAmount || units.some((u) => u.oldestUnpaid || u.invoiceMonthly)
          ? null
          : "Aylık fatura tutarı girilmemiş; yalnızca tutar kuralı uygulandı",
      ]
        .filter(Boolean)
        .join(". ") || null,
    );
  }
  if (failed) return unreachable();
  const note = staleUnits.length ? ` (gitmeyecek: ${staleUnits.join(" · ")})` : "";
  return input.hasMobile
    ? { ...result("send", "Mesaj gidecek", reasons.join(" · ") + note), units: sendUnits }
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

/** Bekleyen cevabı firma penceresinde gören kişi */
export type ReplySeen = { name: string; at: string };

export type LastReply = { action: ReplyAction | null; text: string | null; at: string; handled: boolean };

export type FirmSummary = {
  mode: CollectionMode;
  modeNote: string | null;
  monthlyAmount: number | null;
  /** En yakın açık hatırlatma */
  reminder: { kind: ReminderKind; date: string; monthlyDay: number | null; everyMonths?: number | null } | null;
  /** Son WhatsApp mesajı */
  lastMessage: LastMessage | null;
  /** İşlenmemiş cevap */
  reply: { action: ReplyAction | null; text: string | null; at: string; seenBy: ReplySeen[] } | null;
  contact: ContactStats & { unanswered: number };
  /** Bugün bu firma için bir iş yapıldı */
  actedToday: boolean;
  /** Son WhatsApp cevabı (işlenmiş olsa da) */
  lastReply?: LastReply | null;
  snooze: { until: string; reason: string | null } | null;
  /** Aynı cep numarasını kullanan diğer firmalar (numara = sohbet) */
  sharedWith: string[];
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
        select: { id: true, kind: true, date: true, monthlyDay: true, everyMonths: true },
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
        select: { id: true, action: true, receivedAt: true, text: true, buttonText: true, mediaType: true },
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
    select: { firmId: true, text: true, buttonText: true, mediaType: true, action: true, receivedAt: true, handledAt: true },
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
  // Arka arkaya "ulaşılamadı" aramaları (ulaşılan arama, müşterinin WhatsApp'tan araması ya da WhatsApp cevabı sayacı sıfırlar)
  const callLogs = await db.receivableFirmLog.findMany({
    where: {
      firm: { firmRef: { in: firmRefs } },
      OR: [{ text: { startsWith: CALL_LOG_PREFIX } }, { text: { startsWith: INCOMING_CALL_PREFIX } }],
    },
    orderBy: { createdAt: "desc" },
    select: { firmId: true, text: true, createdAt: true },
  });
  const callsByFirm = new Map<number, typeof callLogs>();
  for (const l of callLogs) callsByFirm.set(l.firmId, [...(callsByFirm.get(l.firmId) ?? []), l]);
  /** Son başarılı arama (ulaşılan: konuşuldu / ödedi dedi) */
  const lastTalkOf = (firmId: number) =>
    (callsByFirm.get(firmId) ?? []).find((l) => !l.text.startsWith(UNREACHABLE_LOG) && !l.text.startsWith(MISSED_CALL_LOG))
      ?.createdAt ?? null;
  const unreachableOf = (firmId: number, lastReply: Date | null) => {
    let n = 0;
    for (const l of callsByFirm.get(firmId) ?? []) {
      if (!l.text.startsWith(UNREACHABLE_LOG) || (lastReply && l.createdAt < lastReply)) break;
      n++;
    }
    return n;
  };
  const sentByFirm = new Map<number, { sentAt: Date; status: string }[]>();
  for (const m of sentRows) sentByFirm.set(m.firmId, [...(sentByFirm.get(m.firmId) ?? []), m]);

  const map = new Map<
    string,
    FirmState & { lastMessage: LastMessage | null; replyText: string | null; sharedWith?: string[] }
  >();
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
      // En son arama kaydı "açılamadı" ise geri aranacak (sonra girilen her arama sonucu kapatır)
      callback: (() => {
        const l = callsByFirm.get(f.id)?.[0];
        return l && l.text.startsWith(MISSED_CALL_LOG) ? l.createdAt.toISOString() : null;
      })(),
      lastSentDay: ok ? istanbulDay(ok) : null,
      lastSentAt: ok ? ok.toISOString() : null,
      pendingReply: reply ? { action: reply.action, at: reply.receivedAt.toISOString(), id: reply.id } : null,
      failedPhone: m?.status === "FAILED" ? m.phone : null,
      ...(() => {
        const sent = sentByFirm.get(f.id) ?? [];
        const r = replyByFirm.get(f.id);
        const lastReply = r?._max.receivedAt ?? null;
        return {
          // Aynı gün giden mesajlar (grup şirketi başına ayrı şablon) tek tur sayılır. Sayaç
          // WhatsApp cevabında ya da telefonda görüşülünce (konuşuldu / ödedi dedi) sıfırlanır.
          unanswered: (() => {
            const talked = lastTalkOf(f.id);
            const since = [lastReply, talked].filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];
            return new Set(sent.filter((x) => !since || x.sentAt > since).map((x) => istanbulDay(x.sentAt))).size;
          })(),
          contact: {
            sent: sent.length,
            read: sent.filter((x) => x.status === "READ").length,
            replies: r?._count._all ?? 0,
            lastReplyAt: lastReply?.toISOString() ?? null,
            unreachable: unreachableOf(f.id, lastReply),
          },
        };
      })(),
      replyText: reply ? replySummary(reply) : null,
      lastReply: (() => {
        const r = lastReplyByFirm.get(f.id);
        return r
          ? {
              action: r.action,
              text: replySummary(r),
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
  await applyPhoneConversations(db, firmRefs, map);
  await applyReplySeen(db, map);
  return map;
}

/**
 * WhatsApp'taki gibi numara = sohbet. Aynı cep numarası birden çok firmada kayıtlıysa
 * (ör. mali müşavir) o numaradan gelen işlenmemiş cevap numaradaki BÜTÜN firmaları
 * "Cevap verdi" yapar; cevap birinde işlenince hepsinde işlenir (handlePendingReplies).
 * sharedWith: numarayı paylaşan diğer firmalar (son yüklemeye göre).
 */
async function applyPhoneConversations(
  db: Db,
  firmRefs: string[],
  map: Map<string, FirmState & { lastMessage: LastMessage | null; replyText: string | null; sharedWith?: string[] }>,
) {
  const last = await db.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  if (!last) return;
  const rows = await db.receivableBalance.findMany({
    where: { importId: last.id, mobile: { not: null } },
    select: { firmKey: true, mobile: true, title: true },
  });
  const wanted = new Set(firmRefs);
  const firmsByPhone = new Map<string, Map<string, string>>();
  const phonesByRef = new Map<string, Set<string>>();
  for (const r of rows) {
    const ref = firmRefOf(r.firmKey);
    const byRef = firmsByPhone.get(r.mobile!) ?? new Map<string, string>();
    byRef.set(ref, r.title);
    firmsByPhone.set(r.mobile!, byRef);
    if (wanted.has(ref)) phonesByRef.set(ref, (phonesByRef.get(ref) ?? new Set<string>()).add(r.mobile!));
  }
  const phones = [...new Set([...phonesByRef.values()].flatMap((set) => [...set]))];
  const pending = phones.length
    ? await db.receivableReply.findMany({
        where: { handledAt: null, firmId: { not: null }, phone: { in: phones } },
        orderBy: { receivedAt: "desc" },
        select: { id: true, phone: true, action: true, receivedAt: true, text: true, buttonText: true, mediaType: true },
      })
    : [];
  const latestByPhone = new Map<string, (typeof pending)[number]>();
  for (const r of pending) if (!latestByPhone.has(r.phone)) latestByPhone.set(r.phone, r);

  for (const [ref, own] of phonesByRef) {
    const shared = new Map<string, string>();
    for (const phone of own) {
      for (const [other, title] of firmsByPhone.get(phone) ?? []) if (other !== ref) shared.set(other, title);
    }
    const reply = [...own]
      .map((phone) => latestByPhone.get(phone))
      .filter((r): r is NonNullable<typeof r> => !!r)
      .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())[0];
    if (!shared.size && !reply) continue;
    const state = map.get(ref) ?? { ...DEFAULT_FIRM_STATE, lastMessage: null, replyText: null };
    state.sharedWith = [...shared.values()].sort((a, b) => a.localeCompare(b, "tr"));
    if (reply && (!state.pendingReply || state.pendingReply.at < reply.receivedAt.toISOString())) {
      state.pendingReply = { action: reply.action, at: reply.receivedAt.toISOString(), id: reply.id };
      state.replyText = replySummary(reply);
    }
    map.set(ref, state);
  }
}

/** Bekleyen cevabı kimlerin gördüğü (ilk gören önce) */
async function applyReplySeen(db: Db, map: Map<string, FirmState>) {
  const ids = [...new Set([...map.values()].map((s) => s.pendingReply?.id).filter((id): id is number => !!id))];
  if (!ids.length) return;
  const rows = await db.receivableReplySeen.findMany({
    where: { replyId: { in: ids } },
    orderBy: { seenAt: "asc" },
    select: { replyId: true, seenAt: true, user: { select: { firstName: true, lastName: true } } },
  });
  const byReply = new Map<number, ReplySeen[]>();
  for (const r of rows) {
    byReply.set(r.replyId, [...(byReply.get(r.replyId) ?? []), { name: userName(r.user) ?? "", at: r.seenAt.toISOString() }]);
  }
  for (const state of map.values()) {
    if (state.pendingReply?.id) state.pendingReply.seenBy = byReply.get(state.pendingReply.id) ?? [];
  }
}

/**
 * Firma penceresi açıldı: bekleyen (işlenmemiş) cevapları bu kişi gördü. Numara = sohbet:
 * aynı numaradan gelip başka firmaya bağlanan bekleyen cevaplar da. Yeni görülen varsa
 * firma geçmişine bir satır yazılır (pencereyi tekrar açmak yeni satır yazmaz).
 */
export async function markRepliesSeen(db: Db, firmRef: string, userId: number) {
  const firm = await db.receivableFirm.findUnique({ where: { firmRef }, select: { id: true } });
  if (!firm) return { count: 0 };
  const phones = await phonesOfFirm(db, firmRef, firm.id);
  const pending = await db.receivableReply.findMany({
    where: { handledAt: null, OR: [{ firmId: firm.id }, ...(phones.length ? [{ phone: { in: phones } }] : [])] },
    select: { id: true },
  });
  if (!pending.length) return { count: 0 };
  const created = await db.receivableReplySeen.createMany({
    data: pending.map((r) => ({ replyId: r.id, userId })),
    skipDuplicates: true,
  });
  if (created.count) {
    await db.receivableFirmLog.create({
      data: { firmId: firm.id, userId, text: `WhatsApp cevabını gördü (${created.count} mesaj)` },
    });
  }
  return { count: created.count };
}

/**
 * "Okunmadı yap" (WhatsApp'taki gibi): sohbet yeniden "Görülmedi" olur, listede yeşil görünür ve
 * Bugün → Cevap verdi'de üste çıkar (herkes için). Bekleyen cevap varsa "gördü" kayıtları silinir;
 * hepsi işlendiyse son 60 günde gelen en son cevap yeniden "işlenmedi" yapılır.
 */
export async function markRepliesUnseen(db: Db, firmRef: string, userId: number) {
  const firm = await db.receivableFirm.findUnique({ where: { firmRef }, select: { id: true } });
  if (!firm) throw badRequest("Bu firmadan gelen WhatsApp mesajı yok.");
  const phones = await phonesOfFirm(db, firmRef, firm.id);
  const where = { OR: [{ firmId: firm.id }, ...(phones.length ? [{ phone: { in: phones } }] : [])] };
  let ids = (await db.receivableReply.findMany({ where: { ...where, handledAt: null }, select: { id: true } })).map(
    (r) => r.id,
  );
  if (!ids.length) {
    const last = await db.receivableReply.findFirst({
      where: { ...where, receivedAt: { gte: new Date(Date.now() - INBOX_DAYS * 86_400_000) } },
      orderBy: { receivedAt: "desc" },
      select: { id: true },
    });
    if (!last) throw badRequest("Bu firmadan son 60 günde gelen WhatsApp mesajı yok.");
    await db.receivableReply.update({ where: { id: last.id }, data: { handledAt: null, handledById: null } });
    ids = [last.id];
  }
  await db.receivableReplySeen.deleteMany({ where: { replyId: { in: ids } } });
  await db.receivableFirmLog.create({ data: { firmId: firm.id, userId, text: "WhatsApp sohbetini okunmadı olarak işaretledi" } });
  return getFirmDetail(db, firmRef);
}

/**
 * Firmanın WhatsApp numaraları (numara = sohbet): son yüklemedeki cep numaraları + firmaya
 * gelmiş cevapların numaraları. Firmanın henüz kaydı yoksa (firmId boş) yalnız yüklemeden.
 */
export async function phonesOfFirm(db: Db, firmRef: string, firmId: number | null): Promise<string[]> {
  const last = await db.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  const [rows, replies] = await Promise.all([
    last
      ? db.receivableBalance.findMany({
          where: { importId: last.id, firmKey: { startsWith: `${firmRef}|` }, mobile: { not: null } },
          select: { mobile: true },
        })
      : [],
    firmId ? db.receivableReply.findMany({ where: { firmId }, select: { phone: true }, distinct: ["phone"] }) : [],
  ]);
  return [...new Set([...rows.map((r) => r.mobile!), ...replies.map((r) => r.phone)])];
}

async function firmPhones(db: Db, firmId: number): Promise<string[]> {
  const firm = await db.receivableFirm.findUnique({ where: { id: firmId }, select: { firmRef: true } });
  return firm ? phonesOfFirm(db, firm.firmRef, firmId) : [];
}

/**
 * Firmanın bekleyen WhatsApp cevaplarını işler. Numara = sohbet: aynı numaradan gelen
 * (numarayı paylaşan diğer firmalara bağlı) bekleyen cevaplar da işlenir.
 */
export async function handlePendingReplies(db: Db, firmId: number, userId: number | null, at: Date = new Date()) {
  const phones = await firmPhones(db, firmId);
  return db.receivableReply.updateMany({
    where: { handledAt: null, OR: [{ firmId }, ...(phones.length ? [{ phone: { in: phones } }] : [])] },
    data: { handledAt: at, handledById: userId },
  });
}

export function summarizeFirm(
  state: FirmState & { lastMessage?: LastMessage | null; replyText?: string | null; sharedWith?: string[] },
  today: string,
): FirmSummary {
  const next = state.reminders
    .map((r) => ({ kind: r.kind, date: reminderDate(r, today), monthlyDay: r.monthlyDay, everyMonths: r.everyMonths ?? null }))
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  return {
    mode: state.mode,
    modeNote: state.modeNote,
    monthlyAmount: state.monthlyAmount,
    reminder: next ?? null,
    lastMessage: state.lastMessage ?? null,
    reply: state.pendingReply
      ? {
          action: state.pendingReply.action,
          text: state.replyText ?? null,
          at: state.pendingReply.at,
          seenBy: state.pendingReply.seenBy ?? [],
        }
      : null,
    contact: { ...state.contact, unanswered: state.unanswered },
    lastReply: state.lastReply ?? null,
    actedToday: state.actedToday,
    snooze: state.snooze && state.snooze.until > today ? state.snooze : null,
    sharedWith: state.sharedWith ?? [],
  };
}

/* =================================================================
 * Firma penceresi: ayar, hatırlatmalar, geçmiş
 * ================================================================= */

/** Firmanın en son yüklemedeki toplam bakiyesi ve son ünvanı (birimler toplanır) */
/** Firma ekranında açık fatura */
export type FirmInvoice = {
  unit: string | null;
  type: string;
  date: string | null;
  no: string | null;
  amount: number | null;
  paid: number | null;
  left: number;
};

async function currentFirmBalance(db: Db, firmRef: string) {
  const last = await db.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true, createdAt: true } });
  if (!last) {
    return {
      balance: 0,
      credit: 0,
      unconfirmed: 0,
      units: [] as UnitBalance[],
      title: null as string | null,
      hasMobile: false,
      mobile: null as string | null,
      invoices: [] as FirmInvoice[],
      invoicesFrom: null as string | null,
      dia: [] as { unit: string | null; info: Record<string, string | number | null> }[],
    };
  }
  const rows = await db.receivableBalance.findMany({
    where: { importId: last.id, firmKey: { startsWith: `${firmRef}|` } },
    select: {
      balance: true,
      title: true,
      mobile: true,
      missing: true,
      confirmedAt: true,
      unit: true,
      seenAt: true,
      oldestUnpaid: true,
      invoiceMonthly: true,
      prevBalance: true,
      invoices: true,
      invoicesFrom: true,
      dia: true,
    },
  });
  // Faturalar ve DİA bilgisi son Excel'de okunan satırlardan: "son yüklemede yok" diye taşınan eski
  // satırın (ör. aynı firmanın grup şirketi seçilmeden yüklenmiş eski dosyası) faturaları tekrar sayılmaz
  const fresh = rows.some((r) => !r.missing) ? rows.filter((r) => !r.missing) : rows;
  const seenInvoice = new Set<string>();
  return {
    ...effectiveBalance(
      rows.map((r) => ({ ...r, seenAt: r.seenAt ?? last.createdAt })),
      (await paymentsThisMonth(db, [firmRef])).get(firmRef),
      (await paymentsRecent(db, [firmRef], (await getRuleSettings(db)).regularDays)).get(firmRef),
    ),
    title: rows[0]?.title ?? null,
    hasMobile: rows.some((r) => !!r.mobile),
    mobile: rows.find((r) => r.mobile)?.mobile ?? null,
    /** Açık faturalar tek tek (DİA ayrıntılı liste), grup şirketiyle; aynı fatura bir kez */
    invoices: fresh
      .flatMap((r) => ((r.invoices as Omit<FirmInvoice, "unit">[] | null) ?? []).map((i) => ({ ...i, unit: r.unit })))
      .filter((i) => {
        const key = [i.type, i.no ?? "", i.date ?? "", i.amount ?? "", i.left ?? ""].join("|");
        if (seenInvoice.has(key)) return false;
        seenInvoice.add(key);
        return true;
      })
      .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "")),
    /** Faturalar son ayrıntılı listeden taşındıysa o listenin tarihi (son yükleme özet liste) */
    invoicesFrom: fresh.find((r) => r.invoicesFrom)?.invoicesFrom?.toISOString() ?? null,
    /** DİA'daki diğer sütunlar (yalnız gösterilir), grup şirketi başına */
    dia: fresh
      .filter((r) => r.dia)
      .map((r) => ({ unit: r.unit, info: r.dia as Record<string, string | number | null> })),
  };
}

const userName = (u: { firstName: string; lastName: string } | null) =>
  u ? `${u.firstName} ${u.lastName}`.trim() : null;

/**
 * Firma kaydındaki (Kişiler) görüşülen kişiler: müşteri ziyareti, Check-Up ve DİA cari kartından
 * aktarılanlar. Firma, son yüklemelerdeki eşleşmeden (cari kodu → Kokpit firması) bulunur.
 */
/** Cari Borçlar firmasının Kişiler'deki firma kaydı (Customer.id); bulunamazsa undefined */
export async function firmCustomerId(db: Db, firmRef: string) {
  const balance = await db.receivableBalance.findFirst({
    where: { firmKey: { startsWith: `${firmRef}|` }, customerId: { not: null } },
    orderBy: { id: "desc" },
    select: { customer: { select: { id: true, mergedIntoId: true } } },
  });
  let customerId = balance?.customer?.mergedIntoId ?? balance?.customer?.id;
  // Bakiye satırı firmaya bağlı değilse cari kodundan (k:<grup şirketi>:<kod>; iletişim aktarımında açılan firmalar)
  const ref = /^k:([^:]*):(.+)$/.exec(firmRef);
  if (!customerId && ref) {
    const code = await db.customerCode.findUnique({
      where: { unitKey_code: { unitKey: unitKeyOf(ref[1]), code: codeKeyOf(ref[2]) } },
      select: { customer: { select: { id: true, mergedIntoId: true } } },
    });
    customerId = code?.customer.mergedIntoId ?? code?.customer.id;
  }
  return customerId;
}

async function registryContactsOf(db: Db, firmRef: string) {
  const customerId = await firmCustomerId(db, firmRef);
  if (!customerId) return [];
  const rows = await db.customerContact.findMany({
    where: { customerId },
    orderBy: { lastSeenAt: "desc" },
    take: 40,
    select: {
      id: true,
      fullName: true,
      role: true,
      phone: true,
      email: true,
      sourceType: true,
      lastSeenAt: true,
      // Onay bekleyen silme talebi (en fazla bir tane açık olur)
      deleteRequests: {
        where: { status: "PENDING" },
        take: 1,
        select: { id: true, reason: true, createdAt: true, requestedBy: { select: { firstName: true, lastName: true } } },
      },
    },
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.fullName,
    role: c.role,
    phone: c.phone,
    email: c.email,
    source: c.sourceType,
    /** DİA kişilerinin tarihi anlamlı değil (2000) */
    seenAt: c.sourceType === "CARI" ? null : c.lastSeenAt.toISOString(),
    deleteRequest: c.deleteRequests[0]
      ? {
          id: c.deleteRequests[0].id,
          reason: c.deleteRequests[0].reason,
          requestedAt: c.deleteRequests[0].createdAt.toISOString(),
          requestedBy: c.deleteRequests[0].requestedBy
            ? `${c.deleteRequests[0].requestedBy.firstName} ${c.deleteRequests[0].requestedBy.lastName}`
            : null,
        }
      : null,
  }));
}

export async function getFirmDetail(db: Db, firmRef: string) {
  const [firm, current, settings] = await Promise.all([
    db.receivableFirm.findUnique({
      where: { firmRef },
      select: {
        id: true,
        mode: true,
        modeNote: true,
        monthlyAmount: true,
        mobileOverride: true,
        assignee: { select: { id: true, firstName: true, lastName: true } },
        notes: {
          where: { deletedAt: null },
          // En yeni not önce: tarihe göre (Excel'den aktarılan eski notların id'si büyük olabilir)
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 100,
          select: {
            id: true,
            text: true,
            createdAt: true,
            updatedAt: true,
            user: { select: { id: true, firstName: true, lastName: true } },
          },
        },
        contacts: {
          orderBy: [{ isPrimary: "desc" }, { id: "asc" }],
          select: { id: true, name: true, mobile: true, email: true, isPrimary: true, note: true, updatedAt: true },
        },
        reminders: {
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            id: true,
            kind: true,
            date: true,
            monthlyDay: true,
      everyMonths: true,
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
  const state: FirmState & { sharedWith?: string[] } =
    (await loadFirmStates(db, [firmRef])).get(firmRef) ?? DEFAULT_FIRM_STATE;
  const phones = await phonesOfFirm(db, firmRef, firm?.id ?? null);
  const registryContacts = await registryContactsOf(db, firmRef);
  const [messages, replies] = await Promise.all([
    firm
      ? db.receivableMessage.findMany({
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
            mediaType: true,
            mediaMime: true,
            mediaName: true,
            mediaStoredName: true,
            status: true,
            error: true,
            sentAt: true,
            deliveredAt: true,
            readAt: true,
            failedAt: true,
            wamid: true,
            replyTo: true,
            sentBy: { select: { firstName: true, lastName: true } },
          },
        })
      : [],
    // Numara = sohbet: bu firmanın numarasından gelip başka firmaya bağlanan cevaplar da
    firm || phones.length
      ? db.receivableReply.findMany({
          where: { OR: [...(firm ? [{ firmId: firm.id }] : []), ...(phones.length ? [{ phone: { in: phones } }] : [])] },
          orderBy: { receivedAt: "desc" },
          take: 30,
          select: {
            id: true,
            firm: { select: { id: true, title: true } },
            phone: true,
            text: true,
            buttonText: true,
            mediaType: true,
            mediaMime: true,
            mediaName: true,
            action: true,
            receivedAt: true,
            handledAt: true,
            handledBy: { select: { firstName: true, lastName: true } },
            wamid: true,
            replyTo: true,
            seen: {
              orderBy: { seenAt: "asc" },
              select: { seenAt: true, user: { select: { firstName: true, lastName: true } } },
            },
          },
        })
      : [],
  ]);
  const quotes = await quotedMessages(db, [...messages, ...replies].map((m) => m.replyTo));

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
    /** Açık faturalar ve DİA'daki diğer sütunlar (yalnız gösterilir) */
    invoices: current.invoices,
    invoicesFrom: current.invoicesFrom,
    dia: current.dia,
    /** WhatsApp numarası (90XXXXXXXXXX) ve Kokpit'ten mi girildi */
    mobile: current.mobile,
    mobileOverride: !!firm?.mobileOverride,
    /** İletişim kişileri; öncelikli olanın numarasına mesaj gider */
    contacts: (firm?.contacts ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      mobile: c.mobile,
      email: c.email,
      isPrimary: c.isPrimary,
      note: c.note,
      updatedAt: c.updatedAt.toISOString(),
    })),
    /** Kişiler firma kaydında (ziyaret, Check-Up, DİA cari kartı): yalnız gösterilir */
    registryContacts,
    /** Firmaya yazılan notlar, en yeni önce */
    notes: (firm?.notes ?? []).map((n) => ({
      id: n.id,
      text: n.text,
      createdAt: n.createdAt.toISOString(),
      edited: n.updatedAt.getTime() - n.createdAt.getTime() > 1000,
      user: userName(n.user) ?? "Kokpit (otomatik)",
      userId: n.user?.id ?? null,
    })),
    /** Firmaya özel sorumlu (Tahsilat Takibi atamasının yerine geçer) */
    assignee: firm?.assignee ? { id: firm.assignee.id, name: userName(firm.assignee)! } : null,
    reminders: (firm?.reminders ?? []).map((r) => ({
      id: r.id,
      kind: r.kind,
      date: dateOnly(r.date),
      monthlyDay: r.monthlyDay,
      everyMonths: r.everyMonths ?? null,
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
      /** Kokpit'ten gönderilen dosya; kopyası /messages/:id/media */
      media:
        m.mediaType && m.mediaStoredName
          ? { type: m.mediaType as "image" | "document", mime: m.mediaMime, name: m.mediaName }
          : null,
      status: m.status,
      error: m.error,
      sentAt: m.sentAt.toISOString(),
      deliveredAt: m.deliveredAt?.toISOString() ?? null,
      readAt: m.readAt?.toISOString() ?? null,
      failedAt: m.failedAt?.toISOString() ?? null,
      sentBy: userName(m.sentBy),
      wamid: m.wamid,
      /** Alıntıyla yanıt: yanıtlanan mesajın wamid'i (özeti quotes'ta) */
      replyTo: m.replyTo,
    })),
    replies: replies.map((r) => {
      // Eski kayıtta tür yok: Kapso'nun "Image attached" gibi yazısından tahmin
      const guessed = r.mediaType ? null : guessMediaType(r.text);
      const reaction = r.mediaType === "reaction";
      return {
      id: r.id,
      phone: r.phone,
      text: r.text,
      buttonText: r.buttonText,
      /** Görsel / belge: GET /receivables/replies/:id/media ile alınır */
      /** Emoji tepkisi (👍): cevap değil, sohbette küçük etiket olarak gösterilir */
      reaction: reaction ? r.text : null,
      media: reaction ? null : r.mediaType || guessed ? { type: r.mediaType ?? guessed!, mime: r.mediaMime, name: r.mediaName, guessed: !!guessed } : null,
      action: r.action,
      receivedAt: r.receivedAt.toISOString(),
      handledAt: r.handledAt?.toISOString() ?? null,
      handledBy: userName(r.handledBy),
      /** Firma penceresinde görenler (ilk gören önce) */
      seenBy: r.seen.map((x) => ({ name: userName(x.user) ?? "", at: x.seenAt.toISOString() })),
      /** Aynı numaradan, başka bir firmaya bağlanmış cevap */
      otherFirm: r.firm && r.firm.id !== firm?.id ? r.firm.title : null,
      wamid: r.wamid,
      /** Müşteri bir mesajı alıntılayarak yazdıysa o mesajın wamid'i (özeti quotes'ta) */
      replyTo: r.replyTo,
      };
    }),
    /** Alıntılanan mesajların kısa özeti (wamid → kimden + metin); eski mesajlar da bulunur */
    quotes,
    sharedWith: state.sharedWith ?? [],
    logs: (firm?.logs ?? []).map((l) => ({
      id: l.id,
      text: l.text,
      createdAt: l.createdAt.toISOString(),
      user: userName(l.user),
    })),
  };
}

/** Alıntılanan mesajların özeti: bizden giden (şablon / elle) ya da müşterinin cevabı */
export type QuotedMessage = { from: "us" | "customer"; text: string };
async function quotedMessages(db: Db, wamids: (string | null)[]): Promise<Record<string, QuotedMessage>> {
  const ids = [...new Set(wamids.filter((w): w is string => !!w))];
  if (!ids.length) return {};
  const [sent, received] = await Promise.all([
    db.receivableMessage.findMany({
      where: { wamid: { in: ids } },
      select: { wamid: true, manual: true, text: true, mediaType: true, mediaName: true, balance: true },
    }),
    db.receivableReply.findMany({
      where: { wamid: { in: ids } },
      select: { wamid: true, text: true, buttonText: true, mediaType: true, mediaName: true },
    }),
  ]);
  const out: Record<string, QuotedMessage> = {};
  for (const m of sent) {
    if (!m.wamid) continue;
    const text = !m.manual
      ? `Bakiye hatırlatma şablonu${m.balance !== null ? ` · ₺${Number(m.balance).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ""}`
      : m.mediaType
        ? `${m.mediaType === "image" ? "📷" : "📄"} ${m.mediaName ?? "Dosya"}${m.text ? ` · ${m.text}` : ""}`
        : (m.text ?? "");
    out[m.wamid] = { from: "us", text: text.slice(0, 300) };
  }
  for (const r of received) out[r.wamid] = { from: "customer", text: (replySummary(r) ?? "").slice(0, 300) };
  return out;
}

async function ensureFirm(db: Db, firmRef: string, title: string) {
  if (!isFirmRef(firmRef)) throw badRequest("Firma anahtarı geçersiz.");
  return db.receivableFirm.upsert({
    where: { firmRef },
    create: { firmRef, title: title.slice(0, 500) },
    update: {},
    select: { id: true, mode: true, modeNote: true, monthlyAmount: true },
  });
}

/** Türkiye cep numarası → 90XXXXXXXXXX (Excel okumasıyla aynı kural); geçersizse boş */
export function normalizeMobile(text: string): string | null {
  for (const part of text.split(/[\/,;|\n]+|\s-\s/)) {
    let d = part.replace(/\D/g, "");
    if (d.startsWith("00")) d = d.slice(2);
    if (d.length === 12 && d.startsWith("90")) d = d.slice(2);
    else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
    if (/^5\d{9}$/.test(d)) return `90${d}`;
  }
  return null;
}

const showMobile = (m: string | null) =>
  !m ? "yok" : isForeignNumber(m) ? showForeign(m) : `0${m.slice(2, 5)} ${m.slice(5, 8)} ${m.slice(8, 10)} ${m.slice(10)}`;

/**
 * Cep numarasını Kokpit'ten güncelle. Son yüklemedeki satırlara hemen, sonraki Excel
 * yüklemelerinde de uygulanır (Excel'deki numaranın yerine geçer). mobile boş → Excel'deki
 * numaraya dönülür. Numara değişince "İletilemedi" kendiliğinden kalkar (yeni numara denenir).
 */
export async function updateFirmMobile(prisma: Db, input: { firmRef: string; mobile: string | null }, userId: number) {
  // Türkiye cep numarası (+90 kendiliğinden) ya da ülke koduyla yazılmış yabancı numara
  const mobile = input.mobile === null ? null : (foreignPhone(input.mobile) ?? normalizeMobile(input.mobile));
  if (input.mobile !== null && !mobile) {
    throw badRequest("Geçerli bir cep numarası girin (ör. 0532 123 45 67). Yabancı numarayı ülke koduyla yazın (ör. +49 176 1234 5678).");
  }
  await applyMobileOverride(prisma, input.firmRef, mobile, userId);
  return getFirmDetail(prisma, input.firmRef);
}

/**
 * Kokpit'ten girilen numarayı firmaya yazar (mobile: 90XXXXXXXXXX ya da null = Excel'deki numara).
 * Son yüklemedeki satırlar hemen güncellenir; sonraki yüklemelerde de uygulanır. Firma geçmişine
 * not düşer (label: "Ayşe Yılmaz" gibi iletişim kişisinin adı).
 */
export async function applyMobileOverride(
  prisma: Db,
  firmRef: string,
  mobile: string | null,
  userId: number,
  label?: string,
) {
  const input = { firmRef };
  const last = await prisma.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  if (!last) throw badRequest("Önce bakiye listesi yüklenmeli.");
  const rows = await prisma.receivableBalance.findMany({
    where: { importId: last.id, firmKey: { startsWith: `${input.firmRef}|` } },
    select: { id: true, title: true, mobile: true, phoneRaw: true },
  });
  if (!rows.length) throw badRequest("Firma son yüklemede yok.");
  const ensured = await ensureFirm(prisma, input.firmRef, rows[0].title);
  const firm = await prisma.receivableFirm.findUniqueOrThrow({ where: { id: ensured.id }, select: { id: true, mobileOverride: true } });
  const before = rows.find((r) => r.mobile)?.mobile ?? null;

  await prisma.receivableFirm.update({ where: { id: firm.id }, data: { mobileOverride: mobile } });
  for (const r of rows) {
    const next = mobile ?? (r.phoneRaw ? normalizeMobile(r.phoneRaw) : null);
    if (next !== r.mobile) await prisma.receivableBalance.update({ where: { id: r.id }, data: { mobile: next } });
  }
  const after = mobile ?? rows.map((r) => (r.phoneRaw ? normalizeMobile(r.phoneRaw) : null)).find(Boolean) ?? null;
  if (before === after && (firm.mobileOverride ?? null) === mobile) return;
  await prisma.receivableFirmLog.create({
    data: {
      firmId: firm.id,
      text: mobile
        ? `Mesaj gidecek numara: ${showMobile(before)} → ${showMobile(after)}${label ? ` (${label})` : ""} (Excel yüklemelerinde de bu numara kullanılır)`
        : `Cep numarası Excel'deki numaraya döndü: ${showMobile(after)}`,
      userId,
    },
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
    // "Gördüm" beklemesi yalnız bakiye uyarısı içindir: mod değişince kalkar
    const { snoozeReason } = await prisma.receivableFirm.findUniqueOrThrow({
      where: { id: firm.id },
      select: { snoozeReason: true },
    });
    if (snoozeReason === SEEN_REASON) {
      data.snoozeUntil = null;
      data.snoozeReason = null;
    }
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
    /** N ayda bir (2-12): ilk tarih "date" */
    everyMonths?: number | null;
    note?: string | null;
  },
  userId: number,
) {
  const today = todayInIstanbul();
  const monthly = input.monthlyDay ?? null;
  const every = input.everyMonths ?? null;
  if (every !== null) {
    if (!Number.isInteger(every) || every < 2 || every > 12) throw badRequest("Aralık 2 ile 12 ay arasında olmalı.");
    if (monthly !== null) throw badRequest("Her ay ve N ayda bir birlikte seçilemez.");
    if (input.kind === "PROMISE") throw badRequest("Ödeme sözü tek bir tarih için girilir.");
  }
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
    // Söz alındı: firma ile konuşuldu, bekleyen WhatsApp cevapları (aynı numaradakiler de) işlenmiş sayılır
    await handlePendingReplies(prisma, firm.id, userId);
  }
  await prisma.receivableReminder.create({
    data: {
      firmId: firm.id,
      kind: input.kind,
      date: monthly === null ? new Date(`${input.date}T00:00:00Z`) : null,
      monthlyDay: monthly,
      everyMonths: every,
      note,
      balanceAtStart: balance,
      createdById: userId,
    },
  });
  const what =
    every !== null
      ? `${every} ayda bir hatırlatma eklendi (ilki ${trFormat(input.date!)})`
      : monthly !== null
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
    select: { id: true, status: true, firmId: true, kind: true, date: true, monthlyDay: true,
      everyMonths: true, firm: { select: { firmRef: true } } },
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
  const what = isRecurring(reminder)
    ? `${recurringLabel(reminder)} hatırlatması`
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

export type CallOutcome = "unreachable" | "paid_claim" | "talked" | "seen" | "missed";

/** Arama sonucu firma geçmişine bu metinlerle yazılır ("N kez ulaşılamadı" sayacı buradan) */
const CALL_LOG_PREFIX = "Arandı: ";
/** Müşteri WhatsApp'tan aradı (numara telefondaki WhatsApp Business'ta da açık; arama Kokpit'e gelmez, elle yazılır) */
const INCOMING_CALL_PREFIX = "WhatsApp'tan aradı: ";
/** Müşterinin WhatsApp araması açılamadı: geri arayıp sonuç girilene kadar "Geri aranacak" */
const MISSED_CALL_LOG = "WhatsApp'tan aradı: açılamadı, geri aranacak";
const SEEN_REASON = "Bakiye uyarısı görüldü";
const UNREACHABLE_LOG = "Arandı: ulaşılamadı";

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
  input: { firmRef: string; outcome: CallOutcome; note?: string | null; incoming?: boolean },
  userId: number,
) {
  // Müşteri WhatsApp'tan aradı: yalnız "konuşuldu" / "ödedim dedi" (açılan arama)
  if (input.incoming && input.outcome !== "talked" && input.outcome !== "paid_claim" && input.outcome !== "missed") {
    throw badRequest("Gelen arama için sonuç: konuşuldu, ödedim dedi ya da açılamadı.");
  }
  if (input.outcome === "missed" && !input.incoming) throw badRequest("Sonuç geçersiz.");
  const today = todayInIstanbul();
  const { resendDays } = await getRuleSettings(prisma);
  // Açılamadı: bekletme yok, yalnız kayıt; firma "Geri aranacak" olur (aranacaklar)
  if (input.outcome === "missed") {
    const note = input.note?.trim().slice(0, 500) || null;
    const { title } = await currentFirmBalance(prisma, input.firmRef);
    const firm = await ensureFirm(prisma, input.firmRef, title ?? input.firmRef);
    await prisma.receivableFirmLog.create({
      data: { firmId: firm.id, text: `${MISSED_CALL_LOG}${note ? ` · ${note}` : ""}`, userId },
    });
    return getFirmDetail(prisma, input.firmRef);
  }
  const plan: Record<Exclude<CallOutcome, "missed">, { days: number; text: string; reason: string }> = {
    seen: { days: resendDays, text: "Bakiye uyarısı görüldü", reason: SEEN_REASON },
    unreachable: { days: 1, text: UNREACHABLE_LOG, reason: "Arandı, ulaşılamadı; yarın tekrar" },
    paid_claim: { days: 7, text: "Arandı: ödediğini söyledi", reason: "Ödediğini söyledi; Excel'de kontrol edilecek" },
    talked: { days: 7, text: "Arandı: konuşuldu", reason: "Konuşuldu" },
  };
  const base = plan[input.outcome as Exclude<CallOutcome, "missed">];
  if (!base) throw badRequest("Sonuç geçersiz.");
  const p = input.incoming
    ? {
        ...base,
        text: base.text.replace(CALL_LOG_PREFIX, INCOMING_CALL_PREFIX),
        reason: `WhatsApp'tan aradı; ${base.reason.charAt(0).toLocaleLowerCase("tr-TR")}${base.reason.slice(1)}`,
      }
    : base;
  const note = input.note?.trim().slice(0, 500) || null;
  const { title } = await currentFirmBalance(prisma, input.firmRef);
  const firm = await ensureFirm(prisma, input.firmRef, title ?? input.firmRef);
  const until = addDays(today, p.days);
  await prisma.receivableFirm.update({
    where: { id: firm.id },
    data: { snoozeUntil: new Date(`${until}T00:00:00Z`), snoozeReason: note ? `${p.reason} · ${note}` : p.reason },
  });
  if (input.outcome !== "unreachable" && input.outcome !== "seen") {
    await handlePendingReplies(prisma, firm.id, userId);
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
      everyMonths: true,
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
    // Grup şirketleri ayrı: alacaklı şirket borçtan düşülmez
    balances.set(ref, round2((balances.get(ref) ?? 0) + Math.max(0, r.balance)));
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
      if (isRecurring(r)) {
        actions.push({
          ...base,
          type: "monthly_paid",
          text: `${recurringLabel(r)} hatırlatması: ${closed} (${change})${now <= 0 ? ", borç olmadıkça mesaj gitmez" : ""}`,
        });
      } else {
        const what = r.kind === "PROMISE" ? "Ödeme sözü tutuldu" : "Hatırlatma kapandı";
        actions.push({ ...base, type: "paid", text: `${what}: ${closed} (${change})` });
      }
    } else if (isRecurring(r) && now > before + 0.5) {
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

/* =================================================================
 * WhatsApp gelen kutusu (WhatsApp Web gibi): son 60 günde cevap yazan firmaların sohbetleri,
 * son hareket (gelen ya da giden) en üstte. Canlı güncelleme için hafif "değişti mi" damgası.
 * ================================================================= */

const INBOX_DAYS = 60;

export type InboxItem = {
  firmRef: string;
  title: string;
  phone: string;
  /** Son hareket: gelen cevap ya da bizden giden (şablon / elle yazılan / dosya) */
  last: { dir: "in" | "out"; text: string; at: string; status: string | null };
  /** Son 60 günde müşteri yazdı mı */
  replied: boolean;
  /** Bizden giden son mesaj (yoksa boş): durumu, zamanı, gönderen */
  lastOut: { status: string; at: string; by: string | null } | null;
  /** Son giden mesajdan sonra müşteri yazmadı (giden mesaj varsa) */
  noReplyAfterOut: boolean;
  /** Müşterinin WhatsApp araması açılamadı, geri aranmadı: kaydın anı (ISO) */
  callback: string | null;
  /** İşlenmemiş cevap sayısı */
  pending: number;
  /** Bekleyen cevabı kimse açmadı */
  unseen: boolean;
  seenBy: ReplySeen[];
  /** Serbest cevap yazılabilecek son an (müşterinin son mesajı + 24 saat) */
  windowUntil: string | null;
};

/**
 * WhatsApp sekmesi: son 60 günde mesaj giden ya da cevap yazan bütün firmalar (son hareket üstte).
 * Ekran süzgeçleri: cevap verenler, tüm gönderilenler, okudu cevap yok, okumadı, iletilemedi.
 */
export async function inboxConversations(db: Db, allowed: Set<string> | null): Promise<InboxItem[]> {
  const since = new Date(Date.now() - INBOX_DAYS * 86_400_000);
  const scope = allowed ? { firm: { firmRef: { in: [...allowed] } } } : {};
  const [replies, outs, calls] = await Promise.all([
    db.receivableReply.findMany({
      where: { firmId: { not: null }, receivedAt: { gte: since }, ...scope },
      orderBy: { receivedAt: "desc" },
      select: {
        firmId: true,
        phone: true,
        text: true,
        buttonText: true,
        mediaType: true,
        receivedAt: true,
        handledAt: true,
        firm: { select: { firmRef: true, title: true } },
        seen: {
          orderBy: { seenAt: "asc" },
          select: { seenAt: true, user: { select: { firstName: true, lastName: true } } },
        },
      },
    }),
    // Firma başına son giden mesaj (son 60 gün)
    db.receivableMessage.findMany({
      where: { sentAt: { gte: since }, ...scope },
      orderBy: [{ firmId: "asc" }, { sentAt: "desc" }],
      distinct: ["firmId"],
      select: {
        firmId: true,
        phone: true,
        manual: true,
        text: true,
        mediaType: true,
        mediaName: true,
        sentAt: true,
        status: true,
        sentBy: { select: { firstName: true, lastName: true } },
        firm: { select: { firmRef: true, title: true } },
      },
    }),
    // Firma başına son arama kaydı: "açılamadı" ise geri aranacak
    db.receivableFirmLog.findMany({
      where: {
        createdAt: { gte: since },
        OR: [{ text: { startsWith: CALL_LOG_PREFIX } }, { text: { startsWith: INCOMING_CALL_PREFIX } }],
        ...scope,
      },
      orderBy: [{ firmId: "asc" }, { createdAt: "desc" }],
      distinct: ["firmId"],
      select: { firmId: true, text: true, createdAt: true },
    }),
  ]);
  const callbackByFirm = new Map(
    calls.filter((l) => l.text.startsWith(MISSED_CALL_LOG)).map((l) => [l.firmId, l.createdAt.toISOString()]),
  );
  const byFirm = new Map<number, typeof replies>();
  for (const r of replies) {
    if (!r.firm) continue;
    byFirm.set(r.firmId!, [...(byFirm.get(r.firmId!) ?? []), r]);
  }
  const outByFirm = new Map(outs.map((m) => [m.firmId, m]));
  const items: InboxItem[] = [];
  for (const firmId of new Set([...byFirm.keys(), ...outByFirm.keys()])) {
    const list = byFirm.get(firmId) ?? [];
    const lastIn = list[0];
    const pending = list.filter((r) => !r.handledAt);
    const out = outByFirm.get(firmId);
    const firm = lastIn?.firm ?? out!.firm;
    const outText = out
      ? out.manual
        ? out.mediaType
          ? `${out.mediaType === "image" ? "📷" : "📄"} ${out.mediaName ?? "Dosya"}${out.text ? `: ${out.text}` : ""}`
          : (out.text ?? "")
        : "Bakiye hatırlatma şablonu"
      : "";
    const outNewer = !!out && (!lastIn || out.sentAt > lastIn.receivedAt);
    const windowEnd = lastIn ? lastIn.receivedAt.getTime() + 24 * 3_600_000 : 0;
    items.push({
      firmRef: firm.firmRef,
      title: firm.title,
      phone: trMobile(lastIn?.phone ?? out!.phone),
      last: outNewer
        ? { dir: "out", text: outText, at: out!.sentAt.toISOString(), status: out!.status }
        : { dir: "in", text: replySummary(lastIn!) ?? "", at: lastIn!.receivedAt.toISOString(), status: null },
      replied: !!lastIn,
      lastOut: out ? { status: out.status, at: out.sentAt.toISOString(), by: userName(out.sentBy) } : null,
      noReplyAfterOut: outNewer,
      callback: callbackByFirm.get(firmId) ?? null,
      pending: pending.length,
      unseen: pending.some((r) => r.seen.length === 0),
      seenBy: (pending[0]?.seen ?? []).map((x) => ({ name: userName(x.user) ?? "", at: x.seenAt.toISOString() })),
      windowUntil: windowEnd > Date.now() ? new Date(windowEnd).toISOString() : null,
    });
  }
  return items.sort((a, b) => b.last.at.localeCompare(a.last.at)).slice(0, 3000);
}

/**
 * Canlı güncelleme damgası: ekran birkaç saniyede bir sorar, değiştiyse yeniden yükler.
 * - reply: görülebilen en son gelen cevabın numarası (artınca yeni mesaj sesi çalar)
 * - work: bekleyen sayısı / görüldü / işlendi değişince değişir (listeler yenilenir)
 * - chat: giden mesaj ve iletildi / okundu tikleri (açık sohbet yenilenir)
 */
export async function inboxStamp(db: Db, allowed: Set<string> | null) {
  const scope = allowed ? { firm: { firmRef: { in: [...allowed] } } } : { firmId: { not: null } };
  const [lastReply, replyAgg, pending, seen, msg] = await Promise.all([
    db.receivableReply.findFirst({ where: scope, orderBy: { id: "desc" }, select: { id: true } }),
    db.receivableReply.aggregate({ _max: { handledAt: true } }),
    db.receivableReply.count({ where: { handledAt: null } }),
    db.receivableReplySeen.aggregate({ _max: { id: true } }),
    db.receivableMessage.aggregate({ _max: { id: true, deliveredAt: true, readAt: true, failedAt: true } }),
  ]);
  const t = (d: Date | null | undefined) => d?.getTime() ?? 0;
  return {
    reply: lastReply?.id ?? 0,
    work: `${pending}:${t(replyAgg._max.handledAt)}:${seen._max.id ?? 0}`,
    chat: `${msg._max.id ?? 0}:${t(msg._max.deliveredAt)}:${t(msg._max.readAt)}:${t(msg._max.failedAt)}`,
  };
}

/* =================================================================
 * WhatsApp gönderim sayıları (Genel durum kartı): bugün / bu hafta / bu ay / toplam,
 * son 30 günde iletilme, okunma ve cevap oranı, gün gün döküm, kim gönderdi, hata nedenleri.
 * Türkiye saati (UTC+3, yaz saati yok) ile gün sınırları.
 * ================================================================= */

const TR_OFFSET_MS = 3 * 3_600_000;
/** Türkiye saatine göre günün başlangıcı (UTC Date) */
function trDayStart(d: Date) {
  const t = new Date(d.getTime() + TR_OFFSET_MS);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) - TR_OFFSET_MS);
}
const trDayKey = (d: Date) => new Date(d.getTime() + TR_OFFSET_MS).toISOString().slice(0, 10);

export type MessageStats = {
  periods: Record<"today" | "week" | "month" | "total", { template: number; manual: number }>;
  /** Son 30 gün, yalnız bakiye hatırlatmaları (şablon) */
  last30: { template: number; delivered: number; read: number; failed: number; phones: number; replied: number };
  /** Son 14 gün, eskiden yeniye */
  daily: { day: string; template: number; manual: number; failed: number }[];
  /** Son 30 gün, kim gönderdi (toplu gönderimi başlatan ya da cevabı yazan) */
  byUser: { name: string; template: number; manual: number }[];
  /** Son 30 gün, iletilemeyen mesajların nedenleri */
  failures: { error: string; count: number }[];
  /** Günlük sınır (Kural) */
  dailyLimit: number;
};

export async function messageStats(db: Db, allowed: Set<string> | null): Promise<MessageStats> {
  const scope = allowed ? { firm: { firmRef: { in: [...allowed] } } } : {};
  const now = new Date();
  const today = trDayStart(now);
  const trNow = new Date(now.getTime() + TR_OFFSET_MS);
  const week = new Date(today.getTime() - ((trNow.getUTCDay() + 6) % 7) * 86_400_000); // pazartesi
  const month = new Date(Date.UTC(trNow.getUTCFullYear(), trNow.getUTCMonth(), 1) - TR_OFFSET_MS);
  const since30 = new Date(today.getTime() - 29 * 86_400_000);
  const since14 = new Date(today.getTime() - 13 * 86_400_000);

  const count = (manual: boolean, from?: Date) =>
    db.receivableMessage.count({ where: { ...scope, manual, ...(from ? { sentAt: { gte: from } } : {}) } });
  const [tT, tM, wT, wM, mT, mM, aT, aM, recent, rules] = await Promise.all([
    count(false, today),
    count(true, today),
    count(false, week),
    count(true, week),
    count(false, month),
    count(true, month),
    count(false),
    count(true),
    db.receivableMessage.findMany({
      where: { ...scope, sentAt: { gte: since30 } },
      select: {
        phone: true,
        manual: true,
        status: true,
        error: true,
        sentAt: true,
        sentBy: { select: { firstName: true, lastName: true } },
      },
    }),
    getRuleSettings(db),
  ]);

  // Cevap oranı: hatırlatma gönderilen numaralardan kaçı sonraki 7 gün içinde yazdı (tepki hariç)
  const templates = recent.filter((m) => !m.manual);
  const firstSent = new Map<string, Date>();
  for (const m of templates) {
    const prev = firstSent.get(m.phone);
    if (!prev || m.sentAt < prev) firstSent.set(m.phone, m.sentAt);
  }
  const replies = firstSent.size
    ? await db.receivableReply.findMany({
        where: {
          phone: { in: [...firstSent.keys()] },
          receivedAt: { gte: since30 },
          OR: [{ mediaType: null }, { mediaType: { not: "reaction" } }],
        },
        select: { phone: true, receivedAt: true },
      })
    : [];
  const repliedPhones = new Set(
    replies
      .filter((r) => {
        const sent = firstSent.get(r.phone);
        return sent && r.receivedAt >= sent && r.receivedAt.getTime() - sent.getTime() <= 7 * 86_400_000;
      })
      .map((r) => r.phone),
  );

  const daily = new Map<string, { template: number; manual: number; failed: number }>();
  for (let i = 0; i < 14; i++) daily.set(trDayKey(new Date(since14.getTime() + i * 86_400_000)), { template: 0, manual: 0, failed: 0 });
  const users = new Map<string, { template: number; manual: number }>();
  const errors = new Map<string, number>();
  for (const m of recent) {
    const d = daily.get(trDayKey(m.sentAt));
    if (d) {
      if (m.manual) d.manual++;
      else d.template++;
      if (m.status === "FAILED") d.failed++;
    }
    const name = userName(m.sentBy) ?? (m.manual ? "Kapso panelinden" : "Otomatik");
    const u = users.get(name) ?? { template: 0, manual: 0 };
    if (m.manual) u.manual++;
    else u.template++;
    users.set(name, u);
    if (m.status === "FAILED") {
      const e = (m.error ?? "Neden bildirilmedi").slice(0, 160);
      errors.set(e, (errors.get(e) ?? 0) + 1);
    }
  }

  return {
    periods: {
      today: { template: tT, manual: tM },
      week: { template: wT, manual: wM },
      month: { template: mT, manual: mM },
      total: { template: aT, manual: aM },
    },
    last30: {
      template: templates.length,
      delivered: templates.filter((m) => m.status === "DELIVERED" || m.status === "READ").length,
      read: templates.filter((m) => m.status === "READ").length,
      failed: templates.filter((m) => m.status === "FAILED").length,
      phones: firstSent.size,
      replied: repliedPhones.size,
    },
    daily: [...daily].map(([day, v]) => ({ day, ...v })),
    byUser: [...users]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.template + b.manual - (a.template + a.manual)),
    failures: [...errors]
      .map(([error, n]) => ({ error, count: n }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
    dailyLimit: rules.dailyLimit,
  };
}
