"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Sparkles } from "lucide-react";

import { apiFetch } from "@/lib/api";

import {
  findNavigationItem,
  isActivePath,
  navigationItems,
} from "../_lib/navigation";

/**
 * Menüdeki "Yeni" işareti (simgenin köşesinde parlayan yıldız). İki yerden gelir:
 *
 * 1) Yeni özellik: navigation.ts'te maddeye `newUntil: "2027-01-04"` yazılır;
 *    o günün sonuna kadar herkeste (sayfayı görebilenlerde) görünür.
 *    Kişi sayfayı bir kez açınca onda kaybolur (tarayıcıda hatırlanır).
 * 2) Girilmemiş sayfa: kişinin yetkisi olup HİÇ girmediği sayfalar, ilk girişe
 *    kadar. Kişiler, Demirbaş, Günlük Raporlar ve ÇSYS'de hiç çıkmaz
 *    (sunucu: QUIET_NEW_PERMISSIONS).
 *    Sunucu: GET /auth/me/new-permissions. Bir kez girince sunucuya yazılır
 *    (POST /auth/me/known-permissions): her cihazda kalkar; rol değişse ya da
 *    yetki alınıp yeniden verilse de bir daha çıkmaz.
 */

const SEEN_STORAGE_KEY = "akkas-nav-new-seen";
const CHANGED_EVENT = "akkas-nav-new-changed";

type NewReason = { key: string; title: string };

/* ---------- 1) Yeni özellikler (navigation.ts) ---------- */

/** Yeni işaretli sayfalar: href → "YYYY-MM-DD" */
const FEATURE_UNTIL: Record<string, string> = Object.fromEntries(
  navigationItems.flatMap((item) =>
    "newUntil" in item && item.newUntil ? [[item.href, item.newUntil]] : [],
  ),
);

/* ---------- 2) Yeni yetkiler (sunucudan) ---------- */

/** grantedAt null: eski yetki, kişi sayfaya henüz hiç girmedi */
type Grant = { permission: string; grantedAt: string | null };

let grants: Grant[] = [];
/** Kişide olup henüz hiç girilmemiş yetkiler; açılınca sunucuya bildirilir */
let unknownPermissions = new Set<string>();
let grantsKey = "";
let grantsRequest: string | null = null;

async function loadGrants(permissionsKey: string) {
  if (grantsKey === permissionsKey || grantsRequest === permissionsKey) return;
  grantsRequest = permissionsKey;
  try {
    const result = await apiFetch<{ grants: Grant[]; unknown?: string[] }>(
      "/auth/me/new-permissions",
    );
    grants = result.grants ?? [];
    unknownPermissions = new Set(result.unknown ?? []);
    grantsKey = permissionsKey;
    window.dispatchEvent(new Event(CHANGED_EVENT));
  } catch {
    // Alınamazsa yalnız "yeni özellik" etiketleri görünür.
  } finally {
    if (grantsRequest === permissionsKey) grantsRequest = null;
  }
}

/** Kişi bu yetkinin sayfasına girdi: sunucuya yazılır, etiket hemen kalkar */
async function markKnown(permission: string) {
  if (!unknownPermissions.has(permission)) return;
  unknownPermissions.delete(permission);
  grants = grants.filter((grant) => grant.permission !== permission);
  grantsKey = `${grantsKey}-${permission}`;
  window.dispatchEvent(new Event(CHANGED_EVENT));
  try {
    await apiFetch("/auth/me/known-permissions", {
      method: "POST",
      body: JSON.stringify({ permission }),
    });
  } catch {
    // Yazılamazsa bir sonraki girişte yeniden denenir.
    unknownPermissions.add(permission);
  }
}

/* ---------- Görüldü kaydı (yalnız yeni özellikler) ---------- */

function readSeenRaw(): string {
  try {
    return localStorage.getItem(SEEN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function parseSeen(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw || "[]");
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

/** Bugünün tarihi (yerel saat) "YYYY-MM-DD" */
function today() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
  });
}

/** Her sayfanın "yeni" olma sebepleri (görülmüş olsun olmasın) */
function allReasons(): Map<string, NewReason[]> {
  const reasons = new Map<string, NewReason[]>();
  const add = (href: string, reason: NewReason) =>
    reasons.set(href, [...(reasons.get(href) ?? []), reason]);

  const day = today();
  for (const [href, until] of Object.entries(FEATURE_UNTIL)) {
    if (day <= until) {
      add(href, { key: `${href}@${until}`, title: "Yeni eklenen özellik" });
    }
  }

  for (const grant of grants) {
    for (const item of navigationItems) {
      if (item.permission !== grant.permission) continue;
      add(item.href, {
        key: `grant:${item.href}@${grant.grantedAt ?? "eski"}`,
        title: grant.grantedAt
          ? `Bu sayfa sana ${formatDay(grant.grantedAt)} tarihinde açıldı`
          : "Henüz girmediğin sayfa",
      });
    }
  }

  return reasons;
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(CHANGED_EVENT, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(CHANGED_EVENT, listener);
  };
}

/** Değişince yeniden çizim için: görüldü listesi + yüklenen yetkiler */
function snapshot() {
  return `${readSeenRaw()}|${grantsKey}`;
}

/**
 * Şu an "Yeni" görünecek sayfalar ve sebepleri. Sunucuda ve ilk çizimde boş;
 * böylece sayfa yüklenirken uyuşmazlık olmaz.
 */
export function useNewNavItems(): Map<string, NewReason[]> {
  const snap = useSyncExternalStore<string | null>(
    subscribe,
    snapshot,
    () => null,
  );
  if (snap === null) return new Map();

  // Yetki etiketleri sunucuda düşer; tarayıcı kaydı yalnız yeni özelliklerde
  const seen = new Set(parseSeen(readSeenRaw()));
  const result = new Map<string, NewReason[]>();
  for (const [href, reasons] of allReasons()) {
    const open = reasons.filter((reason) => !seen.has(reason.key));
    if (open.length > 0) result.set(href, open);
  }
  return result;
}

/**
 * Menünün kökünde bir kez çağrılır (sidebar):
 * - kişinin yetkileri değişince yeni yetkileri sunucudan alır,
 * - açık sayfa "Yeni" ise onu görüldü yapar.
 */
export function useNavNewTracker(pathname: string, permissions: string[]) {
  const permissionsKey = [...permissions].sort().join(",");

  useEffect(() => {
    void loadGrants(permissionsKey);
  }, [permissionsKey]);

  // Yetkiler yüklenince de bakılsın diye grantsKey'i dinler
  const loadedKey = useSyncExternalStore(
    subscribe,
    () => grantsKey,
    () => "",
  );

  // Hiç girilmemiş bir yetkinin sayfası açıldıysa sunucuya bildir
  useEffect(() => {
    const item = findNavigationItem(pathname);
    if (item) void markKnown(item.permission);
  }, [pathname, loadedKey]);

  // Yeni özellik sayfası açıldıysa tarayıcıda "görüldü" yaz
  useEffect(() => {
    const keys = [...allReasons()]
      .filter(([href]) => isActivePath(pathname, href))
      .flatMap(([, reasons]) => reasons.map((reason) => reason.key))
      .filter((key) => !key.startsWith("grant:"));
    if (keys.length === 0) return;

    const seen = parseSeen(readSeenRaw());
    const missing = keys.filter((key) => !seen.includes(key));
    if (missing.length === 0) return;

    // Artık geçerli olmayan eski kayıtlar temizlenir
    const valid = new Set(
      [...allReasons().values()]
        .flat()
        .map((reason) => reason.key)
        .filter((key) => !key.startsWith("grant:")),
    );
    const next = [...seen.filter((key) => valid.has(key)), ...missing];

    try {
      localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Depolama yoksa etiket süresi bitene kadar görünür.
    }
    window.dispatchEvent(new Event(CHANGED_EVENT));
  }, [pathname, loadedKey]);
}

/* ---------- Görünüm ---------- */

/**
 * Simgenin sağ üst köşesinde küçük, parlayan yıldız. Menüde yazıya yer
 * kaplamaz; başlıklar daralmaz ve alta kaymaz. Üzerine gelince sebep yazar.
 * Simge `relative` bir kutunun içinde olmalı.
 */
function NewMark({ title }: { title: string }) {
  return (
    <span className="absolute -top-1.5 -right-1.5 flex size-3" title={title}>
      <span className="absolute inset-0 animate-ping rounded-full bg-sidebar-primary opacity-60 motion-reduce:animate-none" />
      <span className="relative inline-flex size-3 items-center justify-center rounded-full bg-gradient-to-br from-sidebar-primary to-emerald-300 ring-2 ring-sidebar">
        <Sparkles className="nav-new-twinkle size-2 text-sidebar" aria-hidden />
      </span>
      <span className="sr-only"> ({title})</span>
    </span>
  );
}

/** Menü bağlantısının simgesindeki "Yeni" işareti */
export function NavNewBadge({ href }: { href: string }) {
  const reasons = useNewNavItems().get(href);
  if (!reasons) return null;
  return <NewMark title={reasons.map((reason) => reason.title).join(" · ")} />;
}

/** Kapalı grubun simgesinde: içinde yeni sayfa varsa "Yeni" işareti */
export function NavNewGroupBadge({ hrefs }: { hrefs: string[] }) {
  const newItems = useNewNavItems();
  const count = hrefs.filter((href) => newItems.has(href)).length;
  if (count === 0) return null;

  return (
    <NewMark
      title={count === 1 ? "İçinde yeni bir sayfa var" : `İçinde ${count} yeni sayfa var`}
    />
  );
}
