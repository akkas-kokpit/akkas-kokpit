import { daysSince, formatDay, formatMoney, STALE_DAYS } from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { shortMoney, type DisplayRow } from "./rows";

/**
 * Bakiyenin güncelliği, bakiyenin yanında küçük etiketler:
 * - "Son yüklemede yok · 20.11": firma son dosyada yoktu, eski bakiyesiyle duruyor (kontrol edilmeli)
 * - "Eski · onaylı": eski bakiye için "bakiye güncel" denildi
 * - "Yeni": firma bu dosyayla ilk kez geldi
 * - "↓ 6 bin" ödeme geldi / "↑ 2 bin" yeni borç (önceki yüklemeye göre)
 * - "12 gün önce": bakiye 7 günden eski dosyadan
 */
export function FreshTag({ row, today, className }: { row: DisplayRow; today: string; className?: string }) {
  const tags: { key: string; text: string; title: string; tone: string }[] = [];
  const missingDay = row.oldestMissing ? formatDay(row.oldestMissing).slice(0, 5) : "";

  if (row.unchecked > 0) {
    tags.push({
      key: "missing",
      text: `Son yüklemede yok · ${missingDay}`,
      title: `${formatMoney(row.unchecked)} eski bakiye (${missingDay} tarihli dosyadan). Kontrol edilene kadar mesaj gitmez.`,
      tone: "bg-amber-100 text-amber-900",
    });
  } else if (row.parts.some((p) => p.missing && p.confirmed && p.balance === 0 && (p.previousBalance ?? 0) > 0)) {
    tags.push({
      key: "zeroed",
      text: `Ödendi · sıfırlandı`,
      title: `Son yüklenen Excel'de yoktu; ödendi denildi, bakiye 0 yapıldı (önceki ${formatMoney(
        row.parts.reduce((t, p) => t + (p.missing && p.balance === 0 ? (p.previousBalance ?? 0) : 0), 0),
      )})`,
      tone: "bg-emerald-100 text-emerald-800",
    });
  } else if (row.parts.some((p) => p.missing && p.confirmed && p.balance > 0)) {
    tags.push({
      key: "confirmed",
      text: `Eski · onaylı · ${missingDay}`,
      title: "Son yüklenen Excel'de yoktu; borç devam ediyor olarak onaylandı",
      tone: "bg-muted text-muted-foreground",
    });
  }
  if (row.isNew && !row.missing) {
    tags.push({ key: "new", text: "Yeni", title: "Bu firma son dosyayla ilk kez geldi", tone: "bg-sky-100 text-sky-800" });
  }
  if (row.change !== null) {
    const paid = row.change < 0;
    tags.push({
      key: "change",
      text: `${paid ? "↓" : "↑"} ${shortMoney(Math.abs(row.change))}`,
      title: `Önceki yüklemeye göre ${formatMoney(Math.abs(row.change))} ${paid ? "düştü (ödeme geldi)" : "arttı (yeni borç)"}`,
      tone: paid ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground",
    });
  }
  const age = row.oldestSeen ? daysSince(row.oldestSeen, today) : 0;
  if (age >= STALE_DAYS) {
    tags.push({
      key: "stale",
      text: `${age} gün önce`,
      title: `Bu bakiye ${formatDay(row.oldestSeen!)} tarihli dosyadan; güncel olmayabilir`,
      tone: "bg-amber-50 text-amber-800",
    });
  }
  if (!tags.length) return null;
  return (
    <span className={cn("inline-flex flex-wrap justify-end gap-1", className)}>
      {tags.map((t) => (
        <span key={t.key} title={t.title} className={cn("whitespace-nowrap rounded px-1 py-px text-[10px] font-medium", t.tone)}>
          {t.text}
        </span>
      ))}
    </span>
  );
}
