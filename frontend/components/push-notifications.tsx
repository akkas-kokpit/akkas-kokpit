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
