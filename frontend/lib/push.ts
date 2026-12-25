/**
 * Telefon / bilgisayar bildirimi (Web Push).
 *
 * Ayrı bir ayar ekranı yoktur: kişi sayfada ilk dokunduğunda telefonun kendi
 * izin sorusu çıkar; sonrası telefonun ayarlarına bağlıdır (Ayarlar >
 * Bildirimler > Koqpit). İzin kaldırılınca sunucu aboneliği kendiliğinden
 * siler, yeniden verilince bir sonraki açılışta abonelik kendiliğinden oluşur.
 *
 * iPhone'da yalnız ana ekrana eklenmiş Koqpit'te çalışır (iOS 16.4+).
 * Android ve bilgisayarda Chrome / Edge / Firefox'ta çalışır.
 */
import { apiFetch } from "@/lib/api";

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
  } catch (error) {
    noteError("servis", error);
    return null;
  }
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration(SW_URL);
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/**
 * Açılışta bildirim servisini (service worker) önceden kurar; izin sormaz.
 * iPhone izni, servis kurulu bir uygulamada daha sağlıklı soruyor.
 */
export function prepareServiceWorker(): void {
  if (!supported()) return;
  if (isIos() && !isStandalone()) return;
  void registerServiceWorker();
}

let publicKeyCache: string | null | undefined;

async function serverPublicKey(): Promise<string | null> {
  if (publicKeyCache !== undefined) return publicKeyCache;
  const result = await apiFetch<{ publicKey: string | null }>("/push/public-key");
  // Yalnız anahtar varsa saklanır: sunucuya sonradan eklenirse yenilemeden alınır
  if (result.publicKey) publicKeyCache = result.publicKey;
  return result.publicKey;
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

/** İzin verilmiş cihazda aboneliği oluşturur (yoksa) ve sunucuya kaydeder */
async function subscribeAndSave(): Promise<void> {
  const publicKey = await serverPublicKey();
  if (!publicKey) return;

  const registration =
    (await registerServiceWorker()) ??
    (await navigator.serviceWorker.getRegistration(SW_URL));
  if (!registration) throw new Error("Bildirim servisi kurulamadı");
  await navigator.serviceWorker.ready;

  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));

  await saveOnServer(subscription);
}

/**
 * Her girişte: izin verilmişse (ilk dokunuşta ya da sonradan telefonun
 * ayarlarından) abonelik bu kişiye bağlanır; yoksa oluşturulur.
 */
let syncing: Promise<void> | null = null;

export async function syncPushSubscription(): Promise<void> {
  if (!supported() || Notification.permission !== "granted") return;
  if (isIos() && !isStandalone()) return;
  // Aynı anda birden fazla çağrı (açılış + geri dönüş) tek kayıt yapar
  if (!syncing) {
    syncing = subscribeAndSave()
      .catch((error) => noteError("kayıt", error))
      .finally(() => {
        syncing = null;
      });
  }
  await syncing;
}

const ASKED_KEY = "koqpit:push-asked-at";
/** İzin sorusu kapatılırsa (ne evet ne hayır) en erken 1 gün sonra yeniden sorulur */
const ASK_AGAIN_MS = 24 * 60 * 60 * 1000;

/**
 * Sayfada ilk dokunuşta telefonun kendi bildirim izni sorusunu açar.
 * Ayrı bir pencere göstermez. İzin verilmiş / engellenmişse hiçbir şey yapmaz;
 * o noktadan sonrası telefonun ayarlarına bağlıdır. Temizleme fonksiyonu döner.
 */
export function setupPushOnFirstTap(): () => void {
  if (!supported() || Notification.permission !== "default") return () => undefined;
  // iPhone: bildirim yalnız ana ekrana eklenmiş Koqpit'te çalışır
  if (isIos() && !isStandalone()) return () => undefined;
  try {
    const at = Number(window.localStorage.getItem(ASKED_KEY) ?? 0);
    if (Date.now() - at < ASK_AGAIN_MS) return () => undefined;
  } catch {
    // Saklanamıyorsa her açılışta bir kez sorulabilir
  }

  let active = false;
  /** Sayfa kapandı / bileşen kaldırıldı: anahtar sonradan gelse de dinleme başlamaz */
  let cancelled = false;
  // Yalnız "click": iPhone, kaydırma sonundaki dokunuşu (touchend) gerçek bir
  // dokunuş saymaz; o anda sorulan izni soru göstermeden "reddedildi" yapar ve
  // bir daha sordurmaz. Click yalnız gerçek dokunuşta (düğme, bağlantı) gelir.
  const events = ["click"] as const;

  const onTap = () => {
    remove();
    // İzin sorusu dokunuşun içinde, beklemeden açılmalı (iPhone şartı)
    void Promise.resolve(Notification.requestPermission())
      .then((permission) => {
        if (permission === "granted") {
          void subscribeAndSave()
            .catch((error) => noteError("kayıt", error))
            .finally(() => void reportPushStatus().catch(() => undefined));
          return;
        }
        void reportPushStatus().catch(() => undefined);
        if (permission === "default") {
          // Soru kapatıldı (ne evet ne hayır): ertesi gün yeniden sorulur.
          // Soru hiç açılamadıysa işaretlenmez, bir sonraki açılışta yine denenir.
          try {
            window.localStorage.setItem(ASKED_KEY, String(Date.now()));
          } catch {
            // önemli değil
          }
        }
      })
      .catch((error) => {
        noteError("izin", error);
        void reportPushStatus().catch(() => undefined);
      });
  };

  function remove() {
    cancelled = true;
    if (!active) return;
    active = false;
    for (const name of events) document.removeEventListener(name, onTap, true);
  }

  // Sunucuda bildirim kuruluysa dinlemeye başla
  void serverPublicKey()
    .then((key) => {
      if (cancelled || !key || Notification.permission !== "default") return;
      active = true;
      for (const name of events) document.addEventListener(name, onTap, true);
    })
    .catch(() => undefined);

  return remove;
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

/* ---------------- Bildirim durum sayfası (/bildirim-durumu) ---------------- */

export type PushDiagnostics = {
  userAgent: string;
  device: string;
  iosVersion: string | null;
  standalone: boolean;
  supported: boolean;
  permission: string;
  serverKey: boolean;
  serviceWorker: string;
  subscription: boolean;
};

/** Bu cihazdaki bildirim durumu: her adım ayrı (sorun nerede görünsün) */
export async function getPushDiagnostics(): Promise<PushDiagnostics> {
  const ua = navigator.userAgent;
  const ios = isIos();
  const version = ua.match(/OS (\d+)[_.](\d+)/);
  const registration =
    "serviceWorker" in navigator
      ? await navigator.serviceWorker.getRegistration(SW_URL).catch(() => undefined)
      : undefined;
  const subscription = await registration?.pushManager
    ?.getSubscription()
    .catch(() => null);

  return {
    userAgent: ua,
    device: ios ? "iPhone / iPad" : /Android/.test(ua) ? "Android" : "Bilgisayar",
    iosVersion: ios && version ? `${version[1]}.${version[2]}` : null,
    standalone: isStandalone(),
    supported: supported(),
    permission: "Notification" in window ? Notification.permission : "yok",
    serverKey: !!(await serverPublicKey().catch(() => null)),
    serviceWorker: registration
      ? (registration.active?.state ?? "kurulu, aktif değil")
      : "yok",
    subscription: !!subscription,
  };
}

/** iPhone'da izin bir kez reddedildiyse Koqpit bir daha soramaz; yol budur */
export const IPHONE_DENIED_HELP =
  "Bu iPhone'da Koqpit bildirim izni kapalı. Ayarlar → Bildirimler → Koqpit'ten aç. " +
  "Listede Koqpit yoksa: ana ekrandaki Koqpit simgesini sil, Safari'de " +
  "koqpit.akkasgroup.com'u açıp Paylaş → Ana Ekrana Ekle ile yeniden ekle, " +
  "açınca ana sayfadaki \"Bildirimleri aç\" düğmesine dokun.";

/**
 * Durum sayfasındaki "İzin iste ve kaydol": izin sorusunu doğrudan bu
 * dokunuşla açar, sonra cihazı kaydeder. Hata olursa mesajını döner.
 */
export async function requestAndSubscribe(): Promise<string> {
  if (!supported()) {
    return isIos() && !isStandalone()
      ? "iPhone'da bildirim yalnız ana ekrana eklenmiş Koqpit'te çalışır."
      : "Bu tarayıcı bildirimi desteklemiyor (iPhone'da iOS 16.4 ve üstü gerekir).";
  }
  try {
    window.localStorage.removeItem(ASKED_KEY);
  } catch {
    // önemli değil
  }
  // İzin sorusu dokunuşun içinde, beklemeden açılmalı (iPhone şartı)
  const result = await requestAndSubscribeInner();
  void reportPushStatus().catch(() => undefined);
  return result;
}

async function requestAndSubscribeInner(): Promise<string> {
  let permission: NotificationPermission;
  try {
    permission = await Notification.requestPermission();
  } catch (error) {
    noteError("izin", error);
    return `İzin sorulamadı: ${(error as Error).message}`;
  }
  if (permission === "denied" && isIos()) return IPHONE_DENIED_HELP;
  if (permission !== "granted") return `İzin verilmedi (${permission}).`;
  try {
    await subscribeAndSave();
    if (await currentSubscription()) return "Kayıt tamam.";
    noteError("kayıt", new Error("Abonelik oluşmadı"));
    return "Kayıt oluşmadı.";
  } catch (error) {
    noteError("kayıt", error);
    return `Kayıt hatası: ${(error as Error).name} ${(error as Error).message}`;
  }
}

export type TestPushType = "daily-report" | "daily-entry" | "greeting";

/** Bildirimi gönderilecek kutlama; günü kişiye göre değişen doğum gününde day null */
export type PushGreeting = { id: string; day: string | null; hour: number; title: string };

export async function getPushGreetings(): Promise<PushGreeting[]> {
  return (await apiFetch<{ greetings: PushGreeting[] }>("/push/greetings")).greetings;
}

/** Deneme: kişinin bildirim açık bütün cihazlarına */
export async function sendTestPush(
  type: TestPushType = "daily-report",
  greetingId?: string,
): Promise<{ delivered: number; failed: number }> {
  return apiFetch<{ delivered: number; failed: number }>("/push/test", {
    method: "POST",
    body: JSON.stringify({ type, greetingId }),
  });
}

/* ---------------- Cihaz durumunu sunucuya yazma ---------------- */

const DEVICE_KEY = "koqpit:device-id";
const STATUS_SENT_KEY = "koqpit:push-status-sent";
/** Durum değişmediyse en fazla 12 saatte bir yazılır */
const STATUS_RESEND_MS = 12 * 60 * 60 * 1000;

/** Bildirim kurulurken alınan son hata: sunucuya yazılınca temizlenir */
let lastError: string | null = null;

function noteError(step: string, error: unknown): void {
  const e = error as { name?: string; message?: string } | null;
  lastError = `${step}: ${e?.name ?? "Hata"} ${e?.message ?? String(error)}`.slice(0, 500);
}

function deviceId(): string | null {
  try {
    let id = window.localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      window.localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

let reporting: Promise<void> | null = null;

/**
 * Bu cihazın bildirim durumunu (izin, kayıt, son hata) sunucuya yazar.
 * Kimde bildirim çalışmıyor ve neden, sunucudan listelenebilsin diye.
 */
export function reportPushStatus(): Promise<void> {
  if (!reporting) {
    reporting = reportPushStatusInner().finally(() => {
      reporting = null;
    });
  }
  return reporting;
}

async function reportPushStatusInner(): Promise<void> {
  const id = deviceId();
  if (!id) return;
  const info = await getPushDiagnostics();
  if (!info.serverKey) return;

  const body = JSON.stringify({
    deviceId: id,
    device: info.device,
    iosVersion: info.iosVersion,
    standalone: info.standalone,
    permission: info.permission,
    serviceWorker: info.serviceWorker,
    subscribed: info.subscription,
    error: lastError,
  });

  try {
    const previous = JSON.parse(window.localStorage.getItem(STATUS_SENT_KEY) ?? "null") as
      | { body: string; at: number }
      | null;
    if (previous && previous.body === body && Date.now() - previous.at < STATUS_RESEND_MS) return;
  } catch {
    // okunamıyorsa yine gönderilir
  }

  await apiFetch<null>("/push/status", { method: "POST", body, skipAuthRedirect: true });
  lastError = null;
  try {
    window.localStorage.setItem(STATUS_SENT_KEY, JSON.stringify({ body, at: Date.now() }));
  } catch {
    // önemli değil
  }
}
