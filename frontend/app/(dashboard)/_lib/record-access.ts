"use client";

import { useSyncExternalStore } from "react";

import type { AuthUser } from "@/lib/auth-storage";
import { LATE_ALERTS_HREF } from "@/lib/pdks";
import { fetchMyShipmentsAccess, SHIPMENTS_CHANGED_EVENT } from "@/lib/shipments";
import { fetchMyVisitorsAccess, VISITORS_CHANGED_EVENT } from "@/lib/visitors";

import type { NavigationItem } from "./navigation";
import { hasPermission } from "./permissions";

/**
 * İzni olmasa da kişiye ait kaydı olunca açılan çalışan sayfaları.
 * Kişiye ilk kargo ya da ziyaretçi geldiğinde sayfa menüde (en geç bir dakika
 * içinde) belirir ve bir daha kaybolmaz; Yetkilendirme'den izin vermek gerekmez.
 * Backend karşılığı: /shipments/mine/access ve /visitors/mine/access
 */
const RECORD_PAGES: Record<string, { check: () => Promise<boolean>; event: string }> = {
  "/kargolarim": { check: fetchMyShipmentsAccess, event: SHIPMENTS_CHANGED_EVENT },
  "/ziyaretcilerim": { check: fetchMyVisitorsAccess, event: VISITORS_CHANGED_EVENT },
};

/** Kayıt olunca açılan sayfaların adresleri */
export const RECORD_ACCESS_HREFS: ReadonlySet<string> = new Set(Object.keys(RECORD_PAGES));

/** Henüz açılmamış sayfalar için kontrolün tekrarlanma aralığı */
const CHECK_MS = 60_000;

export type RecordAccess = {
  /** Kişinin açabildiği sayfalar (izinle ya da kaydı olduğu için) */
  granted: ReadonlySet<string>;
  /** İlk kontrol bitti mi */
  loaded: boolean;
};

const EMPTY: RecordAccess = { granted: new Set(), loaded: false };

/**
 * Menü, üst çubuk ve sayfa koruması aynı sonucu kullanır; istekler bir kez atılır.
 * Açılan sayfa bir daha sorulmaz.
 */
let snapshot: RecordAccess = EMPTY;
const listeners = new Set<() => void>();
let stopPolling: (() => void) | null = null;

async function refresh() {
  const pending = Object.entries(RECORD_PAGES).filter(
    ([href]) => !snapshot.granted.has(href),
  );
  if (pending.length === 0) return;

  const results = await Promise.all(
    pending.map(async ([href, page]) => {
      // Kontrol başarısız olursa sayfa şimdilik kapalı sayılır, sonra yeniden denenir
      const canView = await page.check().catch(() => false);
      return [href, canView] as const;
    }),
  );

  const granted = new Set(snapshot.granted);
  for (const [href, canView] of results) if (canView) granted.add(href);
  snapshot = { granted, loaded: true };
  listeners.forEach((listener) => listener());
}

function startPolling() {
  function refreshIfVisible() {
    if (document.visibilityState === "visible") void refresh();
  }
  const events = [...new Set(Object.values(RECORD_PAGES).map((page) => page.event))];

  void refresh();
  const timer = window.setInterval(refreshIfVisible, CHECK_MS);
  document.addEventListener("visibilitychange", refreshIfVisible);
  events.forEach((name) => window.addEventListener(name, refreshIfVisible));

  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", refreshIfVisible);
    events.forEach((name) => window.removeEventListener(name, refreshIfVisible));
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) stopPolling = startPolling();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopPolling?.();
      stopPolling = null;
      // Panelden çıkılınca (çıkış yapıldı, başka kullanıcı girebilir) sonuç unutulur
      snapshot = EMPTY;
    }
  };
}

/** Kayıt olunca açılan sayfalardan hangileri bu kişide açık */
export function useRecordAccess(): RecordAccess {
  return useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
}

/** Menü öğesi bu kişide görünsün mü: izni varsa ya da (çalışan sayfalarında) kaydı varsa */
export function canSeeNavItem(
  user: Pick<AuthUser, "role" | "permissions">,
  item: NavigationItem,
  access: RecordAccess,
): boolean {
  // Geç Kalma Uyarıları yalnızca adminlere: menü öğesi herkeste açık "pdks:manage"
  // iznine bağlı olduğu için izne bakılmaz (Mesai Takibim herkeste kalır)
  if (item.href === LATE_ALERTS_HREF) return user.role === "ADMIN";
  return hasPermission(user, item.permission) || access.granted.has(item.href);
}
