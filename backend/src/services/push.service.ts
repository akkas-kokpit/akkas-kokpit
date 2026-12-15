/**
 * Telefon / bilgisayar bildirimi (Web Push).
 *
 * Koqpit telefona uygulama olarak eklendiğinde (PWA) ya da tarayıcıda açıkken
 * kişi "Bildirimleri aç" der; tarayıcı bir abonelik (endpoint + anahtarlar)
 * verir, burada saklanır. Sunucu bu aboneliğe bildirim gönderir; telefon
 * kilitliyken de bildirim olarak düşer.
 *
 * iPhone: yalnız ana ekrana eklenmiş Koqpit'te (iOS 16.4+) çalışır.
 * Android / bilgisayar: Chrome, Edge, Firefox.
 *
 * Ayarlar (.env), anahtarlar bir kez üretilir:
 *   npx web-push generate-vapid-keys
 * - VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY
 * - VAPID_SUBJECT: iletişim adresi (ör. mailto:bilgi@akkasgroup.com)
 * Anahtarlar değişirse eski abonelikler geçersiz olur, herkes bildirimi
 * yeniden açar.
 */
import webpush from "web-push";

import { prisma } from "../config/env.js";

export type PushPayload = {
  title: string;
  body: string;
  /** Bildirime basınca açılacak sayfa */
  url: string;
  /** Aynı etiketli yeni bildirim eskisinin yerine geçer */
  tag?: string;
};

let configured: boolean | null = null;

/** VAPID anahtarları tanımlı mı? (yoksa bildirim gönderilemez) */
export function pushConfigured(): boolean {
  if (configured !== null) return configured;
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    configured = false;
    return false;
  }
  try {
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || "mailto:bilgi@akkasgroup.com",
      publicKey,
      privateKey,
    );
    configured = true;
  } catch (error) {
    console.error("[bildirim] VAPID anahtarları geçersiz:", error);
    configured = false;
  }
  return configured;
}

export function pushPublicKey(): string | null {
  return pushConfigured() ? (process.env.VAPID_PUBLIC_KEY ?? null) : null;
}

export async function saveSubscription(
  userId: number,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  userAgent: string | null,
): Promise<void> {
  // Aynı cihaz başka hesapla açılırsa abonelik son giren kişiye geçer
  await prisma.pushSubscription.upsert({
    where: { endpoint: subscription.endpoint },
    create: {
      userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
    },
    update: {
      userId,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
      lastUsedAt: new Date(),
    },
  });
}

export async function removeSubscription(
  userId: number,
  endpoint: string,
): Promise<void> {
  await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
}

/**
 * Kişinin bütün cihazlarına bildirim gönderir. Geçersizleşen abonelikler
 * (uygulama silinmiş, izin kaldırılmış) silinir. Ulaşılan cihaz sayısını döner.
 */
export async function sendPushToUser(
  userId: number,
  payload: PushPayload,
): Promise<{ delivered: number; failed: number; error?: string }> {
  if (!pushConfigured()) {
    return { delivered: 0, failed: 0, error: "VAPID anahtarları tanımlı değil" };
  }

  const subscriptions = await prisma.pushSubscription.findMany({
    where: { userId },
  });

  let delivered = 0;
  let failed = 0;
  let lastError: string | undefined;

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(payload),
          // Telefon kapalıysa 12 saat içinde açılınca düşer
          { TTL: 12 * 60 * 60, urgency: "high" },
        );
        delivered += 1;
        await prisma.pushSubscription.update({
          where: { id: sub.id },
          data: { lastUsedAt: new Date() },
        });
      } catch (error) {
        failed += 1;
        const status = (error as { statusCode?: number }).statusCode;
        lastError = `${status ?? ""} ${(error as Error).message}`.trim().slice(0, 300);
        // 404 / 410: abonelik artık yok (izin kaldırıldı, uygulama silindi)
        if (status === 404 || status === 410) {
          await prisma.pushSubscription
            .delete({ where: { id: sub.id } })
            .catch(() => undefined);
        }
      }
    }),
  );

  return { delivered, failed, error: lastError };
}
