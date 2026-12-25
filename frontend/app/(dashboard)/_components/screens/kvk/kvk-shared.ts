import type { KvkDocument, KvkFirm } from "@/lib/kvk";

/**
 * Tablodaki renkler: KVK YÖNETİM Excel'indekiyle aynı anlamda. Renk elle
 * seçilmez; firmanın fatura, başlama ve takip bilgisinden gelir (kvkTone).
 */
export type KvkTone =
  | "MONTHLY"
  | "PERIODIC"
  | "YEARLY"
  | "YEARLY_NEW"
  | "WAITING"
  | "PROBLEM"
  | "NOT_STARTED";

export const KVK_TONES: Record<
  KvkTone,
  { label: string; meaning: string; cell: string; dot: string }
> = {
  MONTHLY: {
    label: "Aylık takip",
    meaning: "Aylık düzenli gidiliyor",
    cell: "bg-[#f6c6ad] text-[#0b2a33]",
    dot: "bg-[#f6c6ad]",
  },
  PERIODIC: {
    label: "2-3 ayda bir",
    meaning: "Aylık ücretli, 2-3 ayda bir gidiliyor",
    cell: "bg-[#76e3ff] text-[#0b2a33]",
    dot: "bg-[#76e3ff]",
  },
  YEARLY: {
    label: "Yıllık takip",
    meaning: "Yıllık takip ediliyor",
    cell: "bg-[#92d050] text-[#0b2a33]",
    dot: "bg-[#92d050]",
  },
  YEARLY_NEW: {
    label: "Yeni yıllık",
    meaning: "Yıllık firma, ilk yılında",
    cell: "bg-white text-[#0b2a33]",
    dot: "bg-white",
  },
  WAITING: {
    label: "Fatura bekliyor",
    meaning: "Yıllık sözleşmesi uzadı, fatura henüz kesilmedi",
    cell: "bg-[#0070c0] text-white",
    dot: "bg-[#0070c0]",
  },
  PROBLEM: {
    label: "Fatura sorunlu",
    meaning: "İade fatura geldi ya da fatura kesilemiyor",
    cell: "bg-[#e02020] text-white",
    dot: "bg-[#e02020]",
  },
  NOT_STARTED: {
    label: "Başlanamadı",
    meaning: "Yeni alındı, işlemlere başlanamadı",
    cell: "bg-[#666666] text-white",
    dot: "bg-[#666666]",
  },
};

export const KVK_TONE_KEYS = Object.keys(KVK_TONES) as KvkTone[];

/** Birden çok durum varsa en önemlisi görünür: fatura sorunu, başlanamadı, fatura bekliyor, takip */
export function kvkTone(
  firm: Pick<KvkFirm, "billing" | "notStarted" | "tracking">,
): KvkTone {
  if (firm.billing === "PROBLEM") return "PROBLEM";
  if (firm.notStarted) return "NOT_STARTED";
  if (firm.billing === "WAITING") return "WAITING";
  return firm.tracking;
}

/** Excel'de adın başındaki işaret: * her ay gidilmeli; 3/4/6 başlangıç yılı; T yeniden başladı */
export function firmPrefix(
  firm: Pick<KvkFirm, "mustVisitMonthly" | "startYear" | "returning">,
): string {
  const year = firm.startYear ? String(firm.startYear % 10) : "";
  return `${firm.mustVisitMonthly ? "*" : ""}${year}${firm.returning ? "T" : ""}`;
}

export const KVK_DOCUMENTS: Record<KvkDocument, string> = {
  NONE: "Yok",
  COPY: "Taranmışı var, aslı yok",
  ORIGINAL: "Var",
};

export const KVK_TRACKING_LABELS = {
  MONTHLY: "Aylık",
  PERIODIC: "2-3 ayda bir",
  YEARLY: "Yıllık",
  YEARLY_NEW: "Yeni yıllık",
} as const;

export const KVK_BILLING_LABELS = {
  OK: "Sorun yok",
  WAITING: "Fatura bekliyor",
  PROBLEM: "Fatura sorunlu",
} as const;

/**
 * Sayfa, tek ekrana sığsın diye İSG sayfaları gibi %82 ölçekte çizilir;
 * açılan pencereler normal boyutta kalır.
 */
export const KVK_ZOOM_CLASS = "[zoom:0.82] [&_dialog]:[zoom:1.2195]";

/** Kaç gün kala "yaklaşıyor" sayılır */
export const KVK_SOON_DAYS = 30;

export const isOverdue = (firm: KvkFirm) =>
  firm.renewal.daysLeft !== null && firm.renewal.daysLeft < 0;
export const isSoon = (firm: KvkFirm) =>
  firm.renewal.daysLeft !== null &&
  firm.renewal.daysLeft >= 0 &&
  firm.renewal.daysLeft <= KVK_SOON_DAYS;

export function daysText(days: number | null): string {
  if (days === null) return "Tarih yok";
  if (days === 0) return "Bugün";
  return days < 0 ? `${-days} gün geçti` : `${days} gün kaldı`;
}

/** "2026-12-05" ya da zaman damgası → "05.12.2026" */
export function formatKvkDate(value: string | null): string {
  if (!value) return "–";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

const fold = (value: string) =>
  value
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/** Türkçe karakter ve büyük/küçük harf fark etmez */
export function matchesKvkSearch(firm: KvkFirm, query: string): boolean {
  const text = fold(`${firm.displayName} ${firm.name}`);
  return fold(query)
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Bir hata oluştu.";
}
