"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  canSendNow,
  daysSince,
  formatDay,
  STALE_DAYS,
  startSendJob,
  type KapsoStatus,
  type SendJob,
  templateFor,
  templateMoney,
} from "@/lib/receivables";

import type { DisplayRow } from "./rows";

/**
 * WhatsApp gönderimi: kuralın "Mesaj gidecek / Bugün hatırlatılacak" dediği
 * firmalar (birimler tek firma sayılır). Önce özet ve örnek mesaj gösterilir,
 * onaylanınca Kapso'ya gönderilir; sonuç (gönderildi / hata / atlandı) aynı pencerede.
 */

type Target = {
  firmRef: string;
  title: string;
  balance: number;
  mobile: string;
  reminder: boolean;
  /** Borçlu grup şirketleri; kontrol edilmemiş eski bakiyeler (son yüklemede yok) hariç */
  units: { unit: string | null; balance: number; seenAt: string }[];
  /** Mesaj gitmeyecek eski bakiyeler */
  unchecked: { unit: string | null; balance: number }[];
};

/** Gönderilecek firmalar (firma başına satırlar; şirket sayfasında yalnız o şirketin bakiyesi) */
export function sendTargets(rows: DisplayRow[]): Target[] {
  return rows
    .filter((r) => canSendNow(r.decision))
    .map((r) => ({
      firmRef: r.firmRef,
      title: r.title,
      balance: r.balance,
      mobile: r.mobile ?? "",
      reminder: r.decision.status === "remind_today",
      // Kuralın seçtiği şirketler: bakiyesi eski (Excel bekleniyor) ya da kurala uymayan şirkete gitmez
      units: r.parts
        .filter((p) => p.balance > 0 && (!p.missing || p.confirmed))
        .filter((p) => !r.decision.units || r.decision.units.some((u) => (u ?? "") === (p.unit ?? "")))
        .map((p) => ({ unit: p.unit, balance: p.balance, seenAt: p.seenAt })),
      unchecked: r.parts.filter((p) => p.balance > 0 && p.missing && !p.confirmed),
    }))
    .sort((a, b) => b.balance - a.balance);
}

export function SendDialog({
  open,
  targets,
  kapso,
  units,
  today,
  dailyLimit,
  onClose,
  onStarted,
}: {
  open: boolean;
  targets: Target[];
  kapso: KapsoStatus;
  /** Şirket sayfasından: yalnız bu grup şirketlerinin borçlarına */
  units: string[] | null;
  today: string;
  /** Kural: son 24 saatte en fazla bu kadar farklı numara */
  dailyLimit: number;
  onClose: () => void;
  /** Gönderim sunucuda başladı (ilerleme şeridi gösterilir) */
  onStarted: (job: SendJob) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const batch = targets;
  const reminders = batch.filter((t) => t.reminder).length;
  const sample = batch[0];
  // Grup şirketi başına mesaj: borcu olan her şirket ayrı şablon
  const owed = (t: Target) => t.units;
  let messageCount = 0;
  const missing = new Map<string, number>();
  /** 7 günden eski dosyadan gelen bakiyeler: grup şirketi → en eski tarih */
  const stale = new Map<string, string>();
  let unchecked = 0;
  for (const t of batch) {
    unchecked += t.unchecked.length;
    for (const u of owed(t)) {
      if (templateFor(kapso, u.unit)) {
        messageCount++;
        if (daysSince(u.seenAt, today) >= STALE_DAYS) {
          const key = u.unit ?? "Grup şirketi yok";
          if (!stale.has(key) || stale.get(key)! > u.seenAt) stale.set(key, u.seenAt);
        }
      } else {
        const key = u.unit ?? "Grup şirketi belirtilmemiş";
        missing.set(key, (missing.get(key) ?? 0) + 1);
      }
    }
  }

  function close() {
    if (busy) return;
    setError(null);
    onClose();
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const job = await startSendJob(
        batch.map((t) => t.firmRef),
        units,
      );
      onStarted(job);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gönderim başlatılamadı.");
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
          <h2 className="text-base font-semibold">WhatsApp mesajı gönderilsin mi?</h2>
        </div>

        {(
          <>
            <p className="text-sm">
              <b>{batch.length.toLocaleString("tr-TR")}</b> firmaya Kapso üzerinden şablon mesajı gidecek
              {reminders > 0 && ` (${reminders} tanesi müşterinin istediği gün hatırlatması)`}.
            </p>
            <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-950">
              Gönderim sunucuda <b>arka planda</b> sırayla yapılır; ilerleme ekranın üstünde görünür, sayfayı
              kapatabilirsiniz. <b>Günlük sınır: {dailyLimit.toLocaleString("tr-TR")} kişi</b> (son 24 saat; Kural&apos;dan
              değişir). Sınır dolunca gönderim durur, kalan firmalar ertesi gün yine &quot;Mesaj gidecek&quot; listesinde
              olur.
            </p>
            <p className="text-xs text-muted-foreground">
              Toplam <b className="text-foreground">{messageCount}</b> mesaj: firmanın borcu olan her grup şirketinden,
              o şirketin şablonu ve IBAN&apos;ıyla ayrı mesaj gider.
            </p>
            {sample && (
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
                <p className="mb-1 font-medium text-muted-foreground">
                  Örnek: {sample.title}
                  {sample.mobile && ` · +${sample.mobile}`}
                </p>
                <ul className="space-y-1">
                  {owed(sample).map((u, i) => {
                    const template = templateFor(kapso, u.unit);
                    return (
                      <li key={i}>
                        <b>{u.unit ?? "Grup şirketi yok"}</b>
                        {template ? (
                          <>
                            {" "}
                            → <code>{template}</code> · {"{{1}}"} <b>{sample.title}</b> · {"{{2}}"}{" "}
                            <b>{templateMoney(Math.round(u.balance * 100) / 100)}</b> TL
                          </>
                        ) : (
                          <span className="text-amber-700"> · şablon tanımlı değil, mesaj gitmez</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {missing.size > 0 && (
              <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  Şablonu olmadığı için gitmeyecek borçlar:{" "}
                  {[...missing].map(([unit, n]) => `${unit} (${n} firma)`).join(", ")}. Şablon Meta&apos;da onaylanınca
                  sunucudaki KAPSO_TEMPLATES ayarına eklenmeli.
                </span>
              </p>
            )}
            {stale.size > 0 && (
              <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  Eski bakiye: {[...stale].map(([u, d]) => `${u} ${formatDay(d)} tarihli dosyadan`).join(", ")}. Müşteri bu
                  arada ödemiş olabilir; göndermeden önce güncel Excel&apos;i yüklemeniz iyi olur.
                </span>
              </p>
            )}
            {unchecked > 0 && (
              <p className="text-xs text-muted-foreground">
                {unchecked} eski bakiye (son yüklemede yok, kontrol edilmedi) mesaja girmez.
              </p>
            )}
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              <li>Aynı gün giden mesajlar &quot;cevapsız mesaj&quot; sayımında tek mesaj sayılır.</li>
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

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button variant="outline" className="h-10 px-4" onClick={close} disabled={busy}>
            Vazgeç
          </Button>
          <Button
            className="h-10 px-4 font-semibold"
            onClick={() => void send()}
            disabled={busy || !kapso.canSend || messageCount === 0}
          >
            {busy ? "Başlatılıyor…" : `${batch.length.toLocaleString("tr-TR")} firmaya ${messageCount.toLocaleString("tr-TR")} mesaj gönder`}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
