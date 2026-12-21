"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import RouteGuard, { useSessionUser } from "@/components/auth/route-guard";
import { PushAutoSetup, PushSync } from "@/components/push-notifications";
import { getHomePath } from "@/lib/auth";
import { fetchInboxAccess } from "@/lib/work-reports";

import { DashboardShell } from "./_components/dashboard-shell";
import { DisclosureGate } from "./_components/disclosure";
import { findNavigationItem, navigationItemModule } from "./_lib/navigation";
import { hasModule, hasPermission } from "./_lib/permissions";
import { RECORD_ACCESS_HREFS, useRecordAccess } from "./_lib/record-access";

/** "Günlük Çalışma Raporları" (gelen raporlar) sayfasının izni */
const INBOX_PERMISSION = "work-reports:view";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <RouteGuard>
      <PermissionGate>{children}</PermissionGate>
      {/* KVKK aydınlatma metni: okunmamış sürüm varsa her sayfanın üstünde açılır */}
      <DisclosureGate />
      {/* Telefon bildirimi açık cihazı giriş yapan kişiye bağlar */}
      <PushSync />
      {/* Rapor yazanlara ilk dokunuşta telefonun kendi bildirim izni sorusu */}
      <PushAsk />
    </RouteGuard>
  );
}

/**
 * Hatırlatmalar yalnız rapor yazanlara ve araç planı girenlere gittiği için
 * bildirim izni de yalnız onlara sorulur
 */
function PushAsk() {
  const user = useSessionUser();
  return hasPermission(user, "my-report:write") ||
    hasPermission(user, "my-entries:manage") ? (
    <PushAutoSetup />
  ) : null;
}

function PermissionGate({ children }: { children: ReactNode }) {
  const user = useSessionUser();
  const pathname = usePathname();
  const router = useRouter();

  const item = findNavigationItem(pathname);
  const isInboxPage = item?.permission === INBOX_PERMISSION;

  /**
   * Kargolarım / Ziyaretçilerim, izni olmayan ama adına kargo ya da ziyaret
   * kaydı olan kişiye de açıktır (menüdeki kuralla aynı; backend: /mine/access).
   */
  const recordAccess = useRecordAccess();
  const isRecordPage = item !== undefined && RECORD_ACCESS_HREFS.has(item.href);

  // Modüle bağlı sayfa: modül atanmamışsa izin olsa da açılmaz (menüdeki kuralla aynı)
  const itemModule = item ? navigationItemModule(item) : undefined;
  const hasItemPermission =
    !item ||
    ((!itemModule || hasModule(user, itemModule)) &&
      (hasPermission(user, item.permission) ||
        (isRecordPage && recordAccess.granted.has(item.href))));

  /**
   * Gelen raporlar, izni olmayan ama kendisine rapor gönderilmiş kişiye de
   * açıktır (menüdeki kuralla aynı; backend: /daily-reports/inbox-access).
   * Bir kez açılınca bir daha kapanmaz, o yüzden "izinli" sonucu saklanır.
   */
  const [inboxAllowed, setInboxAllowed] = useState(false);
  /** Kontrol edilip izin verilmeyen adres (yönlendirme yapılacak) */
  const [deniedPath, setDeniedPath] = useState<string | null>(null);

  const needsInboxCheck = !hasItemPermission && isInboxPage && !inboxAllowed;

  useEffect(() => {
    if (!needsInboxCheck) return;

    let cancelled = false;
    fetchInboxAccess()
      .then((canView) => {
        if (cancelled) return;
        if (canView) setInboxAllowed(true);
        else setDeniedPath(pathname);
      })
      .catch(() => {
        if (!cancelled) setDeniedPath(pathname);
      });

    return () => {
      cancelled = true;
    };
  }, [needsInboxCheck, pathname]);

  // Başka sayfaya geçilince eski "izin yok" sonucu unutulur; sonradan rapor
  // gelmişse sayfaya tekrar girildiğinde yeniden sorulur.
  useEffect(() => {
    if (deniedPath && deniedPath !== pathname) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDeniedPath(null);
    }
  }, [deniedPath, pathname]);

  const isAllowed = hasItemPermission || (isInboxPage && inboxAllowed);
  const isChecking =
    (!isAllowed && needsInboxCheck && deniedPath !== pathname) ||
    // İlk kontrol bitmeden yönlendirme yapılmaz
    (!isAllowed && isRecordPage && !recordAccess.loaded);

  useEffect(() => {
    if (!isAllowed && !isChecking) {
      router.replace(getHomePath(user));
    }
  }, [isAllowed, isChecking, router, user]);

  if (isChecking) {
    return (
      <DashboardShell>
        <div className="flex min-h-[40vh] items-center justify-center">
          <div className="size-8 animate-spin rounded-full border-[3px] border-border border-t-foreground" />
        </div>
      </DashboardShell>
    );
  }

  if (!isAllowed) {
    return null;
  }

  return <DashboardShell>{children}</DashboardShell>;
}
