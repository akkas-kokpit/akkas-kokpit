"use client";

import { useEffect } from "react";

import { setupPushOnFirstTap, syncPushSubscription } from "@/lib/push";

/**
 * Giriş yapılmış her sayfada: bildirim izni verilmiş cihazı giriş yapan
 * kişiye bağlar (izin sormaz, ekranda bir şey göstermez). İzin telefonun
 * ayarlarından sonradan açıldıysa abonelik burada kendiliğinden oluşur.
 */
export function PushSync() {
  useEffect(() => {
    void syncPushSubscription();

    // İzin sonradan verilirse (site ayarı, telefonun ayarları) ya da uygulamaya
    // geri dönülürse sayfa yenilenmeden de kayıt yapılır
    const onVisible = () => {
      if (document.visibilityState === "visible") void syncPushSubscription();
    };
    document.addEventListener("visibilitychange", onVisible);

    let status: PermissionStatus | null = null;
    const onPermissionChange = () => void syncPushSubscription();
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
