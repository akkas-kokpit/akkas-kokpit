import type { CompactCalendar, DecisionStatus, ReceivableRow } from "@/lib/receivables";

/**
 * Tahsilat Yönetimi ekranlarının ortak hesapları: firma başına tek satır,
 * iş sırası grupları, ödeme durumu ve risk sınıfı.
 */

export type Part = {
  unit: string | null;
  balance: number;
  /** Son yüklenen dosyada yoktu (eski bakiye) */
  missing: boolean;
  /** Eski bakiye için "bakiye güncel" denildi */
  confirmed: boolean;
  seenAt: string;
  previousBalance: number | null;
  isNew: boolean;
};

export type DisplayRow = ReceivableRow & {
  /** Seçili grup şirketlerinin dökümü */
  parts: Part[];
  /** Hiçbir satırda grup şirketi yok */
  unsplit: boolean;
  /** Kontrol edilmemiş eski bakiye (son yüklemede olmayan) toplamı */
  unchecked: number;
  /** Eski bakiyelerin en eski okunma tarihi */
  oldestMissing: string | null;
  /** Dosyadan okunan bakiyelerin önceki yüklemeye göre değişimi (− ödeme geldi, + yeni borç); bilinmiyorsa null */
  change: number | null;
  /** Dosyadan okunan bakiyelerin en eski okunma tarihi */
  oldestSeen: string | null;
  /** Alacaklı olunan grup şirketlerindeki alacak toplamı (borçtan düşülmez) */
  credit: number;
};

export const unitKey = (u: string) => u.toLocaleUpperCase("tr-TR").trim();

/** Satırın grup şirketi: yalnız yüklenen dosyadan (Kokpit kaydına bakılmaz) */
export const rowUnits = (r: ReceivableRow) => (r.unit ? [r.unit] : []);

export const normalize = (value: string) =>
  value
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .trim();

/**
 * Firma başına tek satır: seçili grup şirketlerinin (boşsa hepsinin) bakiyesi toplanır.
 */
export function groupByFirm(rows: ReceivableRow[], units: Set<string> | null): DisplayRow[] {
  const map = new Map<string, DisplayRow>();
  const partOf = (r: ReceivableRow): Part => ({
    unit: r.unit,
    balance: r.balance,
    missing: r.missing,
    confirmed: !!r.confirmedAt,
    seenAt: r.seenAt,
    previousBalance: r.previousBalance,
    isNew: r.isNew,
  });
  for (const r of rows) {
    if (units && !rowUnits(r).some((u) => units.has(unitKey(u)))) continue;
    const g = map.get(r.firmRef);
    if (!g) {
      map.set(r.firmRef, {
        ...r,
        parts: [partOf(r)],
        unsplit: !r.unit,
        unchecked: 0,
        oldestMissing: null,
        change: null,
        oldestSeen: null,
        credit: 0,
      });
      continue;
    }
    g.parts.push(partOf(r));
    g.balance = Math.round((g.balance + r.balance) * 100) / 100;
    g.previousBalance =
      g.previousBalance === null && r.previousBalance === null
        ? null
        : Math.round(((g.previousBalance ?? 0) + (r.previousBalance ?? 0)) * 100) / 100;
    if (r.dueDate && (!g.dueDate || r.dueDate < g.dueDate)) g.dueDate = r.dueDate;
    if (r.overdueDays !== null && (g.overdueDays === null || r.overdueDays > g.overdueDays)) g.overdueDays = r.overdueDays;
    if (r.oldestUnpaid && (!g.oldestUnpaid || r.oldestUnpaid < g.oldestUnpaid)) g.oldestUnpaid = r.oldestUnpaid;
    if (r.openInvoices) g.openInvoices = (g.openInvoices ?? 0) + r.openInvoices;
    if (r.invoiceMonthly) g.invoiceMonthly = round2((g.invoiceMonthly ?? 0) + r.invoiceMonthly);
    g.carryOver = g.carryOver || r.carryOver;
    g.dia ??= r.dia;
    g.mobile ??= r.mobile;
    g.phoneRaw ??= r.phoneRaw;
    if (r.code && g.code && !g.code.split(", ").includes(r.code)) g.code = `${g.code}, ${r.code}`;
    g.code ??= r.code;
  }
  for (const g of map.values()) {
    // Grup şirketleri ayrı şirketler: firmanın borcu yalnız borçlu şirketlerin toplamı,
    // alacaklı şirketin alacağı borçtan düşülmez (ayrıca "credit")
    g.balance = round2(g.parts.reduce((t, p) => t + Math.max(0, p.balance), 0));
    g.credit = round2(g.parts.reduce((t, p) => t + Math.max(0, -p.balance), 0));
    g.parts.sort((a, b) => b.balance - a.balance);
    g.unit = g.parts.map((p) => p.unit).filter(Boolean).join(", ") || null;
    g.unsplit = g.parts.every((p) => !p.unit);
    const fresh = g.parts.filter((p) => !p.missing);
    const old = g.parts.filter((p) => p.missing);
    g.missing = old.length > 0 && fresh.length === 0;
    g.unchecked = round2(old.filter((p) => !p.confirmed && p.balance > 0).reduce((t, p) => t + p.balance, 0));
    g.oldestMissing = old.map((p) => p.seenAt).sort()[0] ?? null;
    g.oldestSeen = fresh.map((p) => p.seenAt).sort()[0] ?? null;
    g.isNew = fresh.length > 0 && fresh.every((p) => p.isNew);
    const known = fresh.filter((p) => p.previousBalance !== null);
    const delta = round2(known.reduce((t, p) => t + Math.max(0, p.balance) - Math.max(0, p.previousBalance!), 0));
    g.change = known.length && Math.abs(delta) >= 1 ? delta : null;
  }
  return [...map.values()];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/* ---------- Bugünkü iş sırası ---------- */

export type TaskKind = "replied" | "check" | "promise" | "call" | "nomobile" | "send" | "stale" | "notice";

export const TASK_TITLES: Record<TaskKind, string> = {
  replied: "Cevap verdi",
  check: "Yeni listede yok",
  call: "Aranacak",
  nomobile: "Cep numarası yok · aranmalı",
  send: "Mesaj gidecek",
  promise: "Hatırlatma günü",
  stale: "Excel bekleniyor",
  notice: "Bakiye uyarısı",
};

export function taskKind(status: DecisionStatus): TaskKind | null {
  if (status === "replied") return "replied";
  if (status === "check") return "check";
  if (status === "call") return "call";
  if (status === "no_mobile") return "nomobile";
  if (status === "remind_today" || status === "remind_wait") return "promise";
  if (status === "send") return "send";
  if (status === "stale") return "stale";
  if (status === "notice") return "notice";
  return null;
}

/* ---------- Ödeme durumu (takvimden) ---------- */

export type PayTone = "bad" | "warn" | "good" | "none";

/** "2026-01-01" → bugün arası tam ay (mesaj kuralındaki "X aydır ödenmiyor" ile aynı) */
const fullMonthsSince = (from: string, to: string) => {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.max(0, (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0));
};
const istanbulToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

/**
 * Durum etiketi: en eski ödenmemiş faturaya göre "11 aydır ödenmiyor" (mesaj kuralıyla aynı sayı).
 * Fatura bilgisi yoksa ödeme takviminden.
 */
export function payStatus(
  c: CompactCalendar | undefined,
  row?: { balance: number; oldestUnpaid?: string | null },
): { label: string; tone: PayTone } {
  if (row && row.balance > 0 && row.oldestUnpaid) {
    const months = fullMonthsSince(row.oldestUnpaid, istanbulToday());
    if (months >= 1) return { label: `${months} aydır ödenmiyor`, tone: months >= 3 ? "bad" : "warn" };
    return { label: "Vadesi yeni geçti", tone: "good" };
  }
  if (!c || c.known === 0) return { label: "Bilgi yok", tone: "none" };
  if (c.streak >= 2) return { label: `${c.streak} aydır ödemiyor`, tone: "bad" };
  // 1-2 aylık bilgiyle "düzenli" denmez
  if (c.known < 3) return { label: "Bilgi az", tone: "none" };
  if (c.paidCount === 0) return { label: `${c.known} ayda ödeme görülmedi`, tone: "bad" };
  if (c.streak === 1) return { label: "Son ay ödemedi", tone: "warn" };
  if (c.known >= 3 && c.paidCount / c.known < 0.75) return { label: "Düzensiz", tone: "warn" };
  return { label: "Düzenli", tone: "good" };
}

export type Risk = "high" | "mid" | "low" | "unknown";

export const RISK_META: Record<Risk, { title: string; hint: string; bar: string; text: string }> = {
  high: { title: "Yüksek risk", hint: "4+ aydır ödemiyor", bar: "bg-red-500", text: "text-red-700" },
  mid: { title: "Takip", hint: "2–3 ay ya da düzensiz", bar: "bg-amber-400", text: "text-amber-700" },
  low: { title: "Düzenli", hint: "her ay ödüyor", bar: "bg-emerald-500", text: "text-emerald-700" },
  unknown: { title: "Bilgi az", hint: "3 aydan az ödeme bilgisi", bar: "bg-slate-300", text: "text-slate-600" },
};

/**
 * Risk: takvimde art arda ödenmeyen ay; takvim yoksa bakiye geçmişindeki "N aydır ödeme yok".
 */
export function riskOf(r: ReceivableRow, c: CompactCalendar | undefined): Risk {
  if (c && c.known > 0) {
    if (c.streak >= 4 || (c.paidCount === 0 && c.known >= 4)) return "high";
    if (c.known < 3) return c.streak >= 2 ? "mid" : "unknown";
    if (c.streak >= 2 || c.paidCount === 0 || (c.known >= 3 && c.paidCount / c.known < 0.75)) return "mid";
    return "low";
  }
  const months = r.payment?.months ?? 0;
  if (r.payment && months >= 4) return "high";
  if (r.payment && months >= 2) return "mid";
  return "unknown";
}

/** "14 bin", "1,2 mn" */
export function shortMoney(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} mn`;
  if (n >= 1_000) return `${(n / 1_000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} bin`;
  return Math.round(n).toLocaleString("tr-TR");
}
