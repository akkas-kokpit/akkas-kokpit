/**
 * Telefon / bilgisayar bildirimi (Web Push).
 *
 * iPhone'da yalnız ana ekrana eklenmiş Koqpit'te çalışır (iOS 16.4+).
 * Android ve bilgisayarda Chrome / Edge / Firefox'ta çalışır.
 */
import { apiFetch } from "@/lib/api";

export type PushState =
  /** Tarayıcı desteklemiyor */
  | "unsupported"
  /** iPhone / iPad: önce Koqpit'i ana ekrana eklemek gerekir */
  | "ios-needs-install"
  /** Sunucuda bildirim kurulmamış (VAPID anahtarı yok) */
  | "server-off"
  /** Kişi bildirimi engellemiş: tarayıcı / telefon ayarından açılır */
  | "denied"
  /** Açılabilir */
  | "off"
  /** Bu cihazda açık */
  | "on";

const SW_URL = "/sw.js";

function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPadOS 13+ kendini Mac gibi tanıtır
  return (
    /iPhone|iPad|iPod/.test(ua) ||
    (ua.includes("Macintosh") && navigator.maxTouchPoints > 1)
  );
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function supported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** Servis çalışanını kaydeder (bildirim için gerekli; sayfa önbelleği tutmaz) */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register(SW_URL, { scope: "/" });
  } catch {
    return null;
  }
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration(SW_URL);
  return (await registration?.pushManager.getSubscription()) ?? null;
}

let publicKeyCache: string | null | undefined;

async function serverPublicKey(): Promise<string | null> {
  if (publicKeyCache !== undefined) return publicKeyCache;
  const result = await apiFetch<{ publicKey: string | null }>("/push/public-key");
  publicKeyCache = result.publicKey;
  return publicKeyCache;
}

/** Bu cihazdaki bildirim durumu */
export async function getPushState(): Promise<PushState> {
  if (typeof window === "undefined") return "unsupported";
  if (!supported()) {
    return isIos() && !isStandalone() ? "ios-needs-install" : "unsupported";
  }
  if (isIos() && !isStandalone()) return "ios-needs-install";
  if (!(await serverPublicKey().catch(() => null))) return "server-off";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission === "granted" && (await currentSubscription())) {
    return "on";
  }
  return "off";
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function saveOnServer(subscription: PushSubscription): Promise<void> {
  const json = subscription.toJSON();
  await apiFetch<null>("/push/subscriptions", {
    method: "POST",
    body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
  });
}

/**
 * Bildirimi açar: izin ister, cihazı sunucuya kaydeder.
 * Bir düğmeye basınca çağrılmalı (iPhone izni yalnız dokunuşla sorar).
 */
export async function enablePush(): Promise<PushState> {
  const publicKey = await serverPublicKey();
  if (!publicKey) return "server-off";

  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";

  const registration =
    (await registerServiceWorker()) ??
    (await navigator.serviceWorker.getRegistration(SW_URL));
  if (!registration) throw new Error("Bildirim servisi başlatılamadı.");
  await navigator.serviceWorker.ready;

  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));

  await saveOnServer(subscription);
  return "on";
}

/** Bu cihazda bildirimi kapatır */
export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await apiFetch<null>("/push/subscriptions", {
    method: "DELETE",
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  }).catch(() => undefined);
  await subscription.unsubscribe().catch(() => undefined);
}

/**
 * Giriş yapılınca: bu cihazda bildirim açıksa abonelik bu kişiye bağlanır
 * (cihazda başka hesap açıldıysa bildirimler yeni kişiye gelsin).
 */
export async function syncPushSubscription(): Promise<void> {
  if (!supported() || Notification.permission !== "granted") return;
  await registerServiceWorker();
  const subscription = await currentSubscription();
  if (subscription) await saveOnServer(subscription).catch(() => undefined);
}

/** Çıkışta: bu cihaz artık bu kişiye bildirim almasın */
export async function forgetPushSubscription(): Promise<void> {
  if (!supported()) return;
  const subscription = await currentSubscription().catch(() => null);
  if (!subscription) return;
  await apiFetch<null>("/push/subscriptions", {
    method: "DELETE",
    body: JSON.stringify({ endpoint: subscription.endpoint }),
    skipAuthRedirect: true,
  }).catch(() => undefined);
}

/** Deneme bildirimi: kişinin bütün cihazlarına */
export async function sendTestPush(): Promise<{ delivered: number; failed: number }> {
  return apiFetch<{ delivered: number; failed: number }>("/push/test", {
    method: "POST",
  });
}
