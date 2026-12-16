"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BellRing, Loader2, Share, SquarePlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  IPHONE_DENIED_HELP,
  getPushDiagnostics,
  prepareServiceWorker,
  reportPushStatus,
  requestAndSubscribe,
  setupPushOnFirstTap,
  syncPushSubscription,
  type PushDiagnostics,
} from "@/lib/push";

/**
 * Giriş yapılmış her sayfada: bildirim izni verilmiş cihazı giriş yapan
 * kişiye bağlar (izin sormaz, ekranda bir şey göstermez). İzin telefonun
 * ayarlarından sonradan açıldıysa abonelik burada kendiliğinden oluşur.
 */
export function PushSync() {
  useEffect(() => {
    prepareServiceWorker();
    // Kayıttan sonra cihazın durumu (ve varsa hatası) sunucuya yazılır
    const run = () =>
      void syncPushSubscription()
        .then(() => reportPushStatus())
        .catch(() => undefined);
    run();

    // İzin sonradan verilirse (site ayarı, telefonun ayarları) ya da uygulamaya
    // geri dönülürse sayfa yenilenmeden de kayıt yapılır
    const onVisible = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", onVisible);

    let status: PermissionStatus | null = null;
    const onPermissionChange = () => run();
    navigator.permissions
      ?.query({ name: "notifications" })
      .then((result) => {
        status = result;
        result.addEventListener("change", onPermissionChange);
      })
      .catch(() => undefined);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      status?.removeEventListener("change", onPermissionChange);
    };
  }, []);
  return null;
}

/**
 * Rapor yazanlar için: ekranda ayrı bir pencere yok. Kişi sayfada ilk
 * dokunduğunda telefonun kendi "Koqpit bildirim göndermek istiyor" sorusu
 * çıkar (tarayıcılar izni yalnız bir dokunuşla sorabiliyor). Sonrası telefonun
 * ayarlarına bağlıdır: Ayarlar > Bildirimler > Koqpit.
 */
export function PushAutoSetup() {
  useEffect(() => setupPushOnFirstTap(), []);
  return null;
}

/**
 * Ana sayfa: bu cihazda bildirim açık değilse en üstte kart. Neden açık
 * olmadığını söyler ve tek dokunuşla açtırır; açılınca kart kaybolur.
 * iPhone'da Koqpit ana ekrana eklenmemişse ekleme adımlarını gösterir.
 * Sunucuda bildirim kurulu değilse hiç görünmez.
 */
export function PushHomeCard() {
  const [info, setInfo] = useState<PushDiagnostics | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(() => {
    getPushDiagnostics()
      .then(setInfo)
      .catch(() => setInfo(null));
  }, []);

  useEffect(() => {
    refresh();
    // Telefonun ayarlarından dönünce durum yenilensin
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  if (!info || !info.serverKey) return null;
  if (info.permission === "granted" && info.subscription) return null;

  async function enable() {
    setBusy(true);
    setMessage(null);
    const result = await requestAndSubscribe();
    setBusy(false);
    if (result !== "Kayıt tamam.") setMessage(result);
    refresh();
  }

  const isIphone = info.device === "iPhone / iPad";
  let text: string;
  let action: "enable" | "install" | "settings" | null = null;

  if (isIphone && !info.standalone) {
    text =
      "Rapor hatırlatmalarının telefonuna bildirim olarak gelmesi için Koqpit'i ana ekrana ekleyip oradan açman gerekiyor:";
    action = "install";
  } else if (!info.supported) {
    text =
      isIphone && info.iosVersion
        ? `Bu iPhone'da (iOS ${info.iosVersion}) bildirim desteklenmiyor. iOS 16.4 ya da üstüne güncellemen gerekiyor.`
        : "Bu tarayıcı bildirimi desteklemiyor. Telefonda Chrome ya da ana ekrana eklenmiş Koqpit kullan.";
  } else if (info.permission === "denied") {
    text = isIphone
      ? IPHONE_DENIED_HELP
      : "Bu tarayıcıda Koqpit bildirimleri engellenmiş. Adres çubuğundaki kilit simgesinden Bildirimler'i açıp sayfayı yenile.";
    action = "settings";
  } else {
    text = "Günlük raporun gönderilmediğinde akşam telefonuna hatırlatma gelsin.";
    action = "enable";
  }

  return (
    <section
      aria-label="Telefon bildirimleri"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
          <BellRing className="size-5" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="text-[15px] font-semibold leading-snug">Telefon bildirimleri kapalı</h2>
          <p className="text-sm text-muted-foreground">{text}</p>
        </div>
      </div>

      {action === "install" && (
        <ol className="flex flex-col gap-1.5 pl-1 text-[13px] text-muted-foreground">
          <li className="flex items-center gap-2">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-foreground">1</span>
            <span>Safari&apos;de alttaki <Share className="inline size-3.5 align-[-2px]" aria-label="Paylaş" /> Paylaş düğmesine dokun.</span>
          </li>
          <li className="flex items-center gap-2">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-foreground">2</span>
            <span><SquarePlus className="inline size-3.5 align-[-2px]" aria-hidden /> &quot;Ana Ekrana Ekle&quot;yi seç.</span>
          </li>
          <li className="flex items-center gap-2">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-foreground">3</span>
            <span>Ana ekrandaki Koqpit&apos;i aç; bu kart orada &quot;Bildirimleri aç&quot; diyecek.</span>
          </li>
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {action === "enable" && (
          <Button type="button" onClick={() => void enable()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <BellRing className="size-4" aria-hidden />}
            Bildirimleri aç
          </Button>
        )}
        <Link
          href="/bildirim-durumu"
          className="text-[13px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Ayrıntılar
        </Link>
      </div>

      {message && (
        <p role="status" className="text-[13px] text-destructive">
          {message}
        </p>
      )}
    </section>
  );
}
