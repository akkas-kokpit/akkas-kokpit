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
  // Alacaklı olunan şirket: borçtan düşülmez, bilgi olarak gösterilir
  const credits = row.parts.filter((p) => p.balance < 0);
  if (credits.length) {
    tags.push({
      key: "credit",
      text: `Alacak: ${credits.map((p) => `${p.unit ?? "şirketsiz"} ${shortMoney(-p.balance)}`).join(", ")}`,
      title: "Bu grup şirketinde firma alacaklı. Grup şirketleri ayrı olduğu için alacak, diğer şirketlerdeki borçtan düşülmez.",
      tone: "bg-sky-50 text-sky-800",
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

/** "2026-01-01" → "2026-12-08" arası tam ay */
const fullMonths = (from: string, to: string) => {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.max(0, (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0));
};

/**
 * Vadesi geçmiş faturalardan (DİA ayrıntılı listesi): "11 aydır ödenmiyor · 11 fatura".
 * Fatura bilgisi olmayan satırda hiçbir şey göstermez.
 */
export function InvoiceTag({ row, today, className }: { row: DisplayRow; today: string; className?: string }) {
  if (!row.oldestUnpaid || row.balance <= 0) return null;
  const months = fullMonths(row.oldestUnpaid, today);
  const text = [
    months >= 1 ? `${months} aydır ödenmiyor` : "Vadesi yeni geçti",
    row.openInvoices ? `${row.openInvoices} fatura` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const title = [
    `En eski ödenmemiş fatura: ${formatDay(row.oldestUnpaid)}`,
    row.carryOver ? "geçen yıldan devreden borç var" : null,
    row.openInvoices ? `${row.openInvoices} vadesi geçmiş fatura açık` : null,
    row.invoiceMonthly ? `aylık fatura ${formatMoney(row.invoiceMonthly)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span
      title={title}
      className={cn(
        "inline-block whitespace-nowrap rounded px-1 text-[10px] font-medium",
        months >= 3 ? "bg-red-100 text-red-800" : months >= 1 ? "bg-amber-100 text-amber-900" : "bg-muted text-muted-foreground",
        className,
      )}
    >
      {text}
    </span>
  );
}
