import type { CompactCalendar, DecisionStatus, ReceivableRow } from "@/lib/receivables";

/**
 * Tahsilat Yönetimi ekranlarının ortak hesapları: firma başına tek satır,
 * iş sırası grupları, ödeme durumu ve risk sınıfı.
 */

export type DisplayRow = ReceivableRow & {
  /** Seçili grup şirketlerinin dökümü */
  parts: { unit: string | null; balance: number }[];
  /** Hiçbir satırda grup şirketi yok */
  unsplit: boolean;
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
  for (const r of rows) {
    if (units && !rowUnits(r).some((u) => units.has(unitKey(u)))) continue;
    const g = map.get(r.firmRef);
    if (!g) {
      map.set(r.firmRef, { ...r, parts: [{ unit: r.unit, balance: r.balance }], unsplit: !r.unit });
      continue;
    }
    g.parts.push({ unit: r.unit, balance: r.balance });
    g.balance = Math.round((g.balance + r.balance) * 100) / 100;
    g.previousBalance =
      g.previousBalance === null && r.previousBalance === null
        ? null
        : Math.round(((g.previousBalance ?? 0) + (r.previousBalance ?? 0)) * 100) / 100;
    if (r.dueDate && (!g.dueDate || r.dueDate < g.dueDate)) g.dueDate = r.dueDate;
    if (r.overdueDays !== null && (g.overdueDays === null || r.overdueDays > g.overdueDays)) g.overdueDays = r.overdueDays;
    g.mobile ??= r.mobile;
    g.phoneRaw ??= r.phoneRaw;
    if (r.code && g.code && !g.code.split(", ").includes(r.code)) g.code = `${g.code}, ${r.code}`;
    g.code ??= r.code;
  }
  for (const g of map.values()) {
    g.parts.sort((a, b) => b.balance - a.balance);
    g.unit = g.parts.map((p) => p.unit).filter(Boolean).join(", ") || null;
    g.unsplit = g.parts.every((p) => !p.unit);
  }
  return [...map.values()];
}

/* ---------- Bugünkü iş sırası ---------- */

export type TaskKind = "replied" | "call" | "nomobile" | "send";

export const TASK_TITLES: Record<TaskKind, string> = {
  replied: "Cevap verdi",
  call: "Aranacak",
  nomobile: "Cep numarası yok · aranmalı",
  send: "Mesaj gidecek",
};

export function taskKind(status: DecisionStatus): TaskKind | null {
  if (status === "replied") return "replied";
  if (status === "call") return "call";
  if (status === "no_mobile") return "nomobile";
  if (status === "send" || status === "remind_today") return "send";
  return null;
}

/* ---------- Ödeme durumu (takvimden) ---------- */

export type PayTone = "bad" | "warn" | "good" | "none";

export function payStatus(c: CompactCalendar | undefined): { label: string; tone: PayTone } {
  if (!c || c.known === 0) return { label: "Bilgi yok", tone: "none" };
  if (c.streak >= 2) return { label: `${c.streak} aydır ödemiyor`, tone: "bad" };
  // 1-2 aylık bilgiyle "düzenli" denmez
  if (c.known < 3) return { label: "Bilgi az", tone: "none" };
  if (c.paidCount === 0) return { label: "Hiç ödemedi", tone: "bad" };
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
