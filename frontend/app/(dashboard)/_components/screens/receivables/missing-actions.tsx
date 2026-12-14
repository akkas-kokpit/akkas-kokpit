"use client";

import { useState } from "react";
import { Check, CheckCheck } from "lucide-react";

import { formatMoney, resolveMissingBalance } from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "../../confirm-dialog";
import type { DisplayRow } from "./rows";

/**
 * Son yüklenen Excel'de olmayan (eski) bakiye için iki seçenek:
 * - "Borç devam ediyor": eski bakiye onaylanır, kurala uyuyorsa mesaj gidebilir.
 * - "Ödedi": önce sorulur; onaylanınca bakiye 0 olur. Firma hiçbir durumda silinmez
 *   (geçmişi ve mesajları kalır, aramada bulunur).
 * İşlem bitince ne olduğunu anlatan kısa not onDone ile verilir.
 */
export function MissingActions({
  row,
  units,
  disabled,
  size = "sm",
  onDone,
  onError,
}: {
  row: DisplayRow;
  /** Şirket sayfası: yalnız bu grup şirketleri */
  units: string[] | null;
  disabled?: boolean;
  size?: "sm" | "md";
  onDone: (note: string) => void | Promise<void>;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const old = row.parts.filter((p) => p.missing && !p.confirmed && p.balance > 0);
  const amount = old.reduce((t, p) => t + p.balance, 0);
  const which = old.map((p) => p.unit ?? "grup şirketi belirtilmemiş").join(", ");

  async function run(action: "confirm" | "close") {
    setBusy(true);
    try {
      await resolveMissingBalance(row.firmRef, action, units);
      setAsking(false);
      await onDone(
        action === "confirm"
          ? `${row.title}: borç devam ediyor olarak onaylandı (${formatMoney(amount)}). Kurala uyuyorsa artık "Mesaj gidecek" listesinde.`
          : `${row.title}: bakiye sıfırlandı (${formatMoney(amount)} → 0). Firma silinmedi; Tüm firmalar'da aratınca bulunur, geçmişi firma panelinde.`,
      );
    } catch (err) {
      setAsking(false);
      onError(err instanceof Error ? err.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  const btn = cn(
    "inline-flex items-center justify-center gap-1 rounded-md border font-medium transition-colors disabled:opacity-40 [&_svg]:size-3.5",
    size === "sm" ? "h-7 px-2 text-xs" : "h-8 px-3 text-xs",
  );
  return (
    <>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          className={cn(btn, "border-primary bg-primary text-primary-foreground hover:bg-primary/90")}
          title="DİA'ya baktım, bu borç hâlâ duruyor: eski bakiye onaylanır, mesaj gidebilir"
          disabled={disabled || busy || !old.length}
          onClick={() => void run("confirm")}
        >
          <CheckCheck aria-hidden />
          Borç devam ediyor
        </button>
        <button
          type="button"
          className={cn(btn, "border-border bg-card hover:bg-muted")}
          title="Borç ödenmiş: bakiye 0 olur (önce sorulur). Firma silinmez."
          disabled={disabled || busy || !old.length}
          onClick={() => setAsking(true)}
        >
          <Check aria-hidden />
          Ödedi
        </button>
      </div>
      <ConfirmDialog
        open={asking}
        tone="default"
        title="Bakiye sıfırlansın mı?"
        confirmLabel="Evet, sıfırla"
        busyLabel="Kaydediliyor…"
        isBusy={busy}
        onConfirm={() => void run("close")}
        onCancel={() => setAsking(false)}
      >
        <b>{row.title}</b> firmasının {which} bakiyesi <b>{formatMoney(amount)}</b> son yüklenen Excel&apos;de yoktu.
        Ödendiyse bakiyesi <b>0</b> yapılır ve bu firmaya tahsilat mesajı gitmez.
        <span className="mt-2 block">
          Firma <b>silinmez</b>: geçmişi, mesajları ve notları kalır; aradığınızda bulunur. Sonraki Excel&apos;de borçla
          gelirse yeniden listeye girer.
        </span>
      </ConfirmDialog>
    </>
  );
}
