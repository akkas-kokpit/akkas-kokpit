"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, MessageCircle, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  formatDate,
  formatMoney,
  MAX_PER_SEND,
  sendReceivableMessages,
  type KapsoStatus,
  type ReceivableRow,
  type SendResult,
} from "@/lib/receivables";

/**
 * WhatsApp gönderimi: kuralın "Mesaj gidecek / Bugün hatırlatılacak" dediği
 * firmalar (birimler tek firma sayılır). Önce özet ve örnek mesaj gösterilir,
 * onaylanınca Kapso'ya gönderilir; sonuç (gönderildi / hata / atlandı) aynı pencerede.
 */

type Target = { firmRef: string; title: string; balance: number; mobile: string; reminder: boolean };

/** Satırlardan gönderilecek firmalar: firma başına tek kayıt, bakiye toplamı */
export function sendTargets(rows: ReceivableRow[]): Target[] {
  const map = new Map<string, Target>();
  for (const r of rows) {
    if (r.decision.status !== "send" && r.decision.status !== "remind_today") continue;
    const t = map.get(r.firmRef) ?? {
      firmRef: r.firmRef,
      title: r.title,
      balance: 0,
      mobile: r.mobile ?? "",
      reminder: r.decision.status === "remind_today",
    };
    t.balance = Math.round((t.balance + r.balance) * 100) / 100;
    t.mobile ||= r.mobile ?? "";
    map.set(r.firmRef, t);
  }
  return [...map.values()].sort((a, b) => b.balance - a.balance);
}

export function SendDialog({
  open,
  targets,
  kapso,
  today,
  onClose,
  onSent,
}: {
  open: boolean;
  targets: Target[];
  kapso: KapsoStatus;
  today: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const batch = targets.slice(0, MAX_PER_SEND);
  const reminders = batch.filter((t) => t.reminder).length;
  const sample = batch[0];

  function close() {
    if (busy) return;
    setResult(null);
    setError(null);
    onClose();
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      setResult(await sendReceivableMessages(batch.map((t) => t.firmRef)));
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gönderilemedi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className="m-auto max-h-[90vh] w-[calc(100%-32px)] max-w-[560px] overflow-y-auto rounded-xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/40"
    >
      <div className="flex flex-col gap-4 p-6">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
            <MessageCircle className="size-5" aria-hidden />
          </span>
          <h2 className="text-base font-semibold">{result ? "Gönderim tamamlandı" : "WhatsApp mesajı gönderilsin mi?"}</h2>
        </div>

        {!result && (
          <>
            <p className="text-sm">
              <b>{batch.length}</b> firmaya Kapso üzerinden şablon mesajı gidecek
              {reminders > 0 && ` (${reminders} tanesi müşterinin istediği gün hatırlatması)`}.
              {targets.length > batch.length &&
                ` Bir seferde en fazla ${MAX_PER_SEND} firma gönderilir; kalan ${targets.length - batch.length} firma için tekrar basın.`}
            </p>
            {sample && (
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
                <p className="mb-1 font-medium text-muted-foreground">
                  Şablona giden değerler (ör. {sample.title}, {sample.mobile && `+${sample.mobile}`}):
                </p>
                <p>
                  {"{{1}}"} ünvan: <b>{sample.title}</b>
                  <br />
                  {"{{2}}"} bakiye: <b>{formatMoney(sample.balance).replace("₺", "").trim()}</b>
                  <br />
                  {"{{3}}"} tarih: <b>{formatDate(today)}</b>
                </p>
                <p className="mt-2 text-muted-foreground">
                  Şablon: <code>{kapso.template}</code>
                  {reminders > 0 && (
                    <>
                      {" "}
                      · hatırlatma: <code>{kapso.reminderTemplate}</code>
                    </>
                  )}
                </p>
              </div>
            )}
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              <li>Mesajdaki bakiye firmanın bütün alt carilerinin (birimlerinin) toplamıdır.</li>
              <li>Gönderilenlere tekrar mesaj, kuraldaki gün sayısı dolmadan gitmez.</li>
              <li>Cevap veren firmalar listede &quot;Cevap verdi&quot; olarak görünür; cevabı Kapso&apos;dan yazın.</li>
              <li>Bu arada başkası gönderdiyse ya da cevap geldiyse o firma kendiliğinden atlanır.</li>
            </ul>
            {!kapso.canSend && (
              <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                Kapso bağlantısı sunucuda ayarlanmamış (KAPSO_API_KEY, KAPSO_PHONE_NUMBER_ID). Ayarlanınca
                gönderim açılır.
              </p>
            )}
          </>
        )}

        {result && (
          <div className="flex flex-col gap-3 text-sm">
            <p className="flex items-center gap-2">
              <CircleCheck className="size-4 text-emerald-600" aria-hidden />
              <b>{result.sent}</b> mesaj Kapso&apos;ya iletildi. İletildi / okundu bilgisi birkaç dakika içinde listeye
              gelir.
            </p>
            {result.failed.length > 0 && (
              <details open className="text-xs">
                <summary className="cursor-pointer font-medium text-red-700">{result.failed.length} mesaj gönderilemedi</summary>
                <ul className="mt-1 space-y-1">
                  {result.failed.slice(0, 50).map((f, i) => (
                    <li key={i}>
                      <b>{f.title}</b>: {f.error}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {result.skipped.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground">{result.skipped.length} firma atlandı</summary>
                <ul className="mt-1 space-y-1">
                  {result.skipped.slice(0, 50).map((f, i) => (
                    <li key={i}>
                      <b>{f.title}</b>: {f.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex justify-end gap-2">
          {result ? (
            <Button className="h-10 px-4" onClick={close}>
              Tamam
            </Button>
          ) : (
            <>
              <Button variant="outline" className="h-10 px-4" onClick={close} disabled={busy}>
                Vazgeç
              </Button>
              <Button
                className="h-10 px-4 font-semibold"
                onClick={() => void send()}
                disabled={busy || !kapso.canSend || batch.length === 0}
              >
                {busy ? "Gönderiliyor…" : `${batch.length} firmaya gönder`}
              </Button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
