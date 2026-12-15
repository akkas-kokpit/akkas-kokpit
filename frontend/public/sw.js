/*
 * Koqpit servis çalışanı: yalnız telefon / bilgisayar bildirimleri (Web Push).
 * Sayfa önbelleği tutmaz; uygulamanın çalışmasına başka bir etkisi yoktur.
 */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }

  const title = data.title || "Koqpit";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/icons/koqpit-192.png",
      // Android üst çubuğundaki küçük simge: saydam zeminli logo. Çoğu
      // Android onu tek renk çizer; renk destekleyen telefonda renkli görünür.
      badge: "/icons/koqpit-badge-96.png",
      tag: data.tag || undefined,
      renotify: !!data.tag,
      data: { url: data.url || "/" },
    }),
  );
});

// Bildirime basınca: Koqpit açıksa o pencere öne gelir ve sayfaya gider, değilse açılır
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(
    (event.notification.data && event.notification.data.url) || "/",
    self.location.origin,
  ).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          if ("navigate" in client) {
            try {
              await client.navigate(target);
            } catch {
              // Bazı tarayıcılar kontrol edilmeyen pencerede navigate'e izin vermez
            }
          }
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
