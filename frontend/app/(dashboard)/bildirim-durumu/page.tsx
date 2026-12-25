"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  getPushDiagnostics,
  requestAndSubscribe,
  sendTestPush,
  type PushDiagnostics,
  type TestPushType,
} from "@/lib/push";

/**
 * Bildirim durum sayfası: menüde yok; ana sayfadaki "Telefon bildirimleri
 * kapalı" kartının "Ayrıntılar" bağlantısıyla açılır (/bildirim-durumu).
 * Telefonda bildirim gelmiyorsa hangi adımda takıldığını gösterir; izni elle
 * isteme düğmesi vardır.
 */
export default function PushStatusPage() {
  const [info, setInfo] = useState<PushDiagnostics | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    getPushDiagnostics()
      .then(setInfo)
      .catch((error: Error) => setMessage(`Durum okunamadı: ${error.message}`));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function handleRequest() {
    setBusy(true);
    setMessage(await requestAndSubscribe());
    setBusy(false);
    refresh();
  }

  async function handleTest(type: TestPushType) {
    setBusy(true);
    try {
      const result = await sendTestPush(type);
      setMessage(
        result.delivered > 0
          ? `Deneme bildirimi ${result.delivered} cihaza gönderildi.`
          : "Bildirim hiçbir cihaza ulaşmadı. Önce bu cihazı kaydedin.",
      );
    } catch (error) {
      setMessage(`Gönderilemedi: ${(error as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const rows: [string, string, boolean | null][] = info
    ? [
      ["Cihaz", info.device + (info.iosVersion ? ` (iOS ${info.iosVersion})` : ""), null],
      ["Ana ekrandan açık", info.standalone ? "Evet" : "Hayır", info.device !== "iPhone / iPad" || info.standalone],
      ["Tarayıcı destekliyor", info.supported ? "Evet" : "Hayır", info.supported],
      ["Bildirim izni", info.permission, info.permission === "granted"],
      ["Sunucuda bildirim kurulu", info.serverKey ? "Evet" : "Hayır", info.serverKey],
      ["Bildirim servisi", info.serviceWorker, info.serviceWorker === "activated"],
      ["Bu cihaz kayıtlı", info.subscription ? "Evet" : "Hayır", info.subscription],
    ]
    : [];

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      <h1 className="text-xl font-semibold">Bildirim durumu</h1>
      <p className="text-sm text-muted-foreground">
        Bu cihazda telefon bildiriminin hangi adımda olduğunu gösterir.
      </p>

      <dl className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {info === null ? (
          <div className="p-4 text-sm text-muted-foreground">Kontrol ediliyor…</div>
        ) : (
          rows.map(([label, value, ok]) => (
            <div key={label} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <dt className="text-muted-foreground">{label}</dt>
              <dd
                className={
                  ok === null
                    ? "font-medium"
                    : ok
                      ? "font-medium text-emerald-700 dark:text-emerald-400"
                      : "font-medium text-destructive"
                }
              >
                {value}
              </dd>
            </div>
          ))
        )}
      </dl>

      <div className="flex flex-col gap-2">
        <Button type="button" onClick={() => void handleRequest()} disabled={busy}>
          İzin iste ve bu cihazı kaydet
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void handleTest("daily-entry")}
          disabled={busy}
        >
          Deneme: araç planı hatırlatması
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void handleTest("daily-report")}
          disabled={busy}
        >
          Deneme: rapor hatırlatması
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void handleTest("greeting")}
          disabled={busy}
        >
          Deneme: yılbaşı kutlaması
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void handleTest("greeting-mirac")}
          disabled={busy}
        >
          Deneme: Miraç Kandili kutlaması
        </Button>
        <Button type="button" variant="ghost" onClick={refresh} disabled={busy}>
          Durumu yenile
        </Button>
      </div>

      {info && (
        <p className="text-[11px] break-all text-muted-foreground">{info.userAgent}</p>
      )}

      {message && (
        <p role="status" className="rounded-lg bg-secondary px-3 py-2 text-sm">
          {message}
        </p>
      )}
    </div>
  );
}