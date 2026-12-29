"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { BIRTHDAY_PREVIEW_HREF } from "@/lib/birthday";
import {
  getPushDiagnostics,
  getPushGreetings,
  requestAndSubscribe,
  sendTestPush,
  type PushDiagnostics,
  type PushGreeting,
  type TestPushType,
} from "@/lib/push";

/** "2027-01-04" → "4 Ocak 2027 Pazartesi"; doğum gününde gün kişiye göre değişir */
function formatDay(day: string | null) {
  if (!day) return "Herkesin kendi doğum gününde";
  return new Date(`${day}T12:00:00`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
  });
}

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
  const [greetings, setGreetings] = useState<PushGreeting[]>([]);

  const refresh = useCallback(() => {
    getPushDiagnostics()
      .then(setInfo)
      .catch((error: Error) => setMessage(`Durum okunamadı: ${error.message}`));
  }, []);

  useEffect(() => {
    refresh();
    getPushGreetings()
      .then(setGreetings)
      .catch(() => setGreetings([]));
  }, [refresh]);

  async function handleRequest() {
    setBusy(true);
    setMessage(await requestAndSubscribe());
    setBusy(false);
    refresh();
  }

  async function handleTest(type: TestPushType, greetingId?: string) {
    setBusy(true);
    try {
      const result = await sendTestPush(type, greetingId);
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
        <Button type="button" variant="ghost" onClick={refresh} disabled={busy}>
          Durumu yenile
        </Button>
      </div>

      {greetings.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Kutlama bildirimleri</h2>
          <p className="text-sm text-muted-foreground">
            Gününde bildirimi açık olan herkese gider. &quot;Dene&quot; yalnız sana gönderir.
          </p>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {greetings.map((greeting) => (
              <li key={greeting.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{greeting.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDay(greeting.day)}, {String(greeting.hour).padStart(2, "0")}:00
                  </p>
                  {greeting.day === null && (
                    <Link
                      href={BIRTHDAY_PREVIEW_HREF}
                      className="text-xs font-medium text-primary underline underline-offset-2"
                    >
                      Hediye kutusunu gör
                    </Link>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleTest("greeting", greeting.id)}
                  disabled={busy}
                  aria-label={`Dene: ${greeting.title}, ${formatDay(greeting.day)}`}
                >
                  Dene
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {info && (
        <p className="text-[11px] break-all text-muted-foreground">{info.userAgent}</p>
      )}

      {/* Liste uzun olduğu için sonuç hep ekranın altında görünür */}
      {message && (
        <p
          role="status"
          className="sticky bottom-3 rounded-lg border border-border bg-secondary px-3 py-2 text-sm shadow-lg"
        >
          {message}
        </p>
      )}
    </div>
  );
}