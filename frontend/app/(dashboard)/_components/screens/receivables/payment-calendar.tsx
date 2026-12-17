"use client";

import { Check, Minus, X } from "lucide-react";

import { formatMoney, GONE_LABEL, monthLong, monthShort, type PaymentCalendar, type PaymentMonth } from "@/lib/receivables";
import { cn } from "@/lib/utils";

/**
 * Ödeme takvimi: son 12 ay, her ay bir kutu.
 * Yeşil = ödedi, kırmızı = ödemedi, mavi = listeden çıktı (son Excel'de yok, ödeme bilgisi
 * gelmedi; ödendi sayılmaz), açık gri = borcu yoktu, kesikli = bilgi yok.
 * "~" = tahsilat dosyası yok, bakiye değişiminden tahmin.
 */

const short = (n: number) => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} mn`;
  if (n >= 1_000) return `${(n / 1_000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} bin`;
  return Math.round(n).toLocaleString("tr-TR");
};

const STYLE: Record<PaymentMonth["status"], string> = {
  paid: "border-emerald-200 bg-emerald-50 text-emerald-800",
  partial: "border-amber-200 bg-amber-50 text-amber-900",
  unpaid: "border-red-200 bg-red-50 text-red-800",
  gone: "border-sky-300 bg-sky-50 text-sky-800",
  nodebt: "border-slate-200 bg-slate-50 text-slate-500",
  none: "border-dashed border-slate-200 bg-transparent text-slate-400",
};

function cellTitle(m: PaymentMonth) {
  const parts = [monthLong(m.month)];
  const fromInvoices = m.openLeft !== undefined;
  if (m.cash) {
    parts.push(
      m.status === "paid" || m.status === "partial"
        ? `Bu ay gelen para: ${formatMoney(m.paid ?? 0)}` +
            (m.invoiced ? ` / fatura ${formatMoney(m.invoiced)}` : "") +
            (m.status === "partial" ? ` — eksik ${formatMoney(m.invoiced! - (m.paid ?? 0))}` : " — tamamı geldi")
        : m.status === "unpaid"
          ? "Bu ay para gelmedi (yüklemelerde bakiye düşmedi)"
          : "",
    );
  } else if (m.status === "paid") {
    parts.push(
      fromInvoices
        ? `Fatura ödendi: ${formatMoney(m.paid ?? 0)}`
        : `${m.estimated ? "Tahmini ödeme" : "Tahsilat"}: ${formatMoney(m.paid ?? 0)}`,
    );
  }
  if (m.status === "partial" && !m.cash) parts.push(`Kısmen ödedi: ${formatMoney(m.paid ?? 0)} ödendi, ${formatMoney(m.openLeft ?? 0)} açık`);
  if (m.status === "unpaid" && !m.cash) parts.push(fromInvoices ? `Fatura ödenmedi: ${formatMoney(m.openLeft ?? 0)} açık` : "Ödeme yok");
  if (m.closed)
    parts.push(`${formatMoney(m.closed)} tutarındaki fatura son Excel'de yok: ödeme bilgisi gelmedi, ödendi sayılmadı`);
  if (m.status === "gone") parts.push(GONE_LABEL);
  if (m.status === "nodebt") parts.push("Borcu yoktu");
  if (m.status === "none") parts.push(m.pending ? "Bu ay henüz ödeme görülmedi" : "Bilgi yok");
  if (m.invoiced) parts.push(`Fatura: ${formatMoney(m.invoiced)}`);
  if (m.balance !== null && m.openLeft === undefined) parts.push(`Ay sonu bakiye: ${formatMoney(m.balance)}`);
  if (fromInvoices) parts.push("DİA faturalarından (Fatura Tutarı / Tahsil Edilen / Kalan)");
  if (m.cash && m.status !== "none") parts.push("Yükleme olmayan ayda gelen para, sonraki yüklemenin ayında görünür");
  else if (m.estimated && m.status !== "none") parts.push("Bakiye yüklemelerinden tahmin");
  return parts.join("\n");
}

export function summaryText(c: PaymentCalendar): string {
  const s = c.summary;
  if (s.source === "none" || s.known === 0) return "Ödeme bilgisi yok";
  const unpaid = s.known - s.paid;
  const parts = [s.paid ? `${s.paid} ay ödedi${s.partial ? ` (${s.partial} ay kısmen)` : ""}` : "Hiç ödeme görülmedi"];
  if (s.paid && unpaid) parts[0] += `, ${unpaid} ay ödemedi`;
  if (s.lastPaidMonth) parts.push(`son ödeme ${monthLong(s.lastPaidMonth)}`);
  if (s.unpaidStreak >= 2) parts.push(`${s.unpaidStreak} aydır ödeme yok`);
  return parts.join(" · ");
}

/** calendar: undefined = yükleniyor, null = alınamadı (gösterilmez) */
export function PaymentCalendarStrip({
  calendar,
  compact = false,
}: {
  calendar: PaymentCalendar | null | undefined;
  /** Tek satır: ay adı ve ödenen tutar; açıklama yok (firma panelinin kısa görünümü) */
  compact?: boolean;
}) {
  if (calendar === undefined)
    return <div className={cn("animate-pulse rounded-lg bg-muted/40", compact ? "h-[38px]" : "h-[74px]")} />;
  if (!calendar) return null;
  const s = calendar.summary;
  const estimated = s.source === "estimate" || s.source === "mixed";
  if (compact) {
    return (
      <section className="flex flex-col gap-0.5" aria-label="Ödeme takvimi">
        <p
          className={cn(
            "text-[11px]",
            s.unpaidStreak >= 3 ? "font-medium text-red-700" : "text-muted-foreground",
          )}
        >
          <span className="font-semibold text-foreground">Ödeme takvimi:</span> {summaryText(calendar)}
          {estimated && <span className="text-muted-foreground"> · ~ tahmin</span>}
        </p>
        <ol className="grid grid-cols-12 gap-0.5">
          {calendar.months.map((m) => (
            <li
              key={m.month}
              title={cellTitle(m)}
              className={cn(
                "flex items-center justify-center gap-0.5 rounded border px-0.5 py-0.5 text-[10px] leading-none",
                STYLE[m.status],
                m.estimated && m.status !== "none" && "border-dashed",
              )}
            >
              <span>{monthShort(m.month)}</span>
              {m.status === "unpaid" ? (
                <X className="size-3" aria-label="ödemedi" />
              ) : m.status === "gone" ? (
                <b aria-label={GONE_LABEL}>?</b>
              ) : m.status === "paid" || m.status === "partial" ? (
                <Check className="size-3" aria-label={m.status === "partial" ? "kısmen ödedi" : "ödedi"} />
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-1.5" aria-label="Ödeme takvimi">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 className="text-xs font-semibold">Ödeme takvimi · son 12 ay</h3>
        <p
          className={cn(
            "text-[11px] font-medium",
            s.unpaidStreak >= 3 ? "text-red-700" : s.paid ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {summaryText(calendar)}
        </p>
      </div>
      <ol className="grid grid-cols-12 gap-1">
        {calendar.months.map((m) => (
          <li
            key={m.month}
            title={cellTitle(m)}
            className={cn("flex flex-col items-center rounded-md border px-0.5 py-1 leading-tight", STYLE[m.status], m.estimated && m.status !== "none" && "border-dashed")}
          >
            <span className="text-[10px]">{monthShort(m.month)}</span>
            {m.status === "paid" || m.status === "partial" ? (
              <Check className="size-3.5" aria-label={m.status === "partial" ? "kısmen ödedi" : "ödedi"} />
            ) : m.status === "unpaid" ? (
              <X className="size-3.5" aria-label="ödemedi" />
            ) : m.status === "gone" ? (
              <span className="text-[11px] font-bold leading-[14px]" aria-label={GONE_LABEL}>?</span>
            ) : (
              <Minus className="size-3.5" aria-label={m.status === "nodebt" ? "borcu yoktu" : "bilgi yok"} />
            )}
            <span className="min-h-[13px] text-[10px] font-medium tabular-nums">
              {(m.status === "paid" || m.status === "partial") && m.paid
                ? `${m.estimated ? "~" : ""}${short(m.paid)}`
                : m.pending
                  ? "bu ay"
                  : ""}
            </span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
        <Legend className="border-emerald-200 bg-emerald-50">Ödedi</Legend>
        <Legend className="border-amber-200 bg-amber-50">Kısmen ödedi</Legend>
        <Legend className="border-red-200 bg-red-50">Ödemedi</Legend>
        <Legend className="border-sky-300 bg-sky-50">{GONE_LABEL} (son Excel&apos;de yok, ödeme bilgisi yok)</Legend>
        <Legend className="border-slate-200 bg-slate-50">Borcu yoktu</Legend>
        <Legend className="border-dashed border-slate-300">Bilgi yok</Legend>
        {estimated && (
          <span>
            Kesikli kutu ve <b>~</b>: bakiye değişiminden tahmin. Kesin bilgi için tahsilat dosyası yükleyin.
          </span>
        )}
      </div>
    </section>
  );
}

function Legend({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn("inline-block size-2.5 rounded-sm border", className)} aria-hidden />
      {children}
    </span>
  );
}
