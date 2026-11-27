"use client";

// Konum: frontend/app/(dashboard)/_components/screens/home-screen.tsx

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";

import { navigationItems, type NavigationItem } from "../../_lib/navigation";
import { hasPermission } from "../../_lib/permissions";
import { BADGES, usePolledCountState, type BadgeDef } from "../nav-badge";

/**
 * Hızlı erişim: Çalışan rolünde açık olan, herkesin kullandığı sayfalar.
 * Menüdeki ad ve ikonla gösterilir; kişide izni olmayan sayfa görünmez.
 * Sayfa menüden kaldırılırsa buradan da kendiliğinden kalkar.
 */
const QUICK_ACCESS_HREFS = [
  "/csys/mesai-takibim",
  "/my-report",
  "/izinler",
  "/arac-taleplerim",
  "/talepler",
  "/demirbas/zimmetlerim",
];

/**
 * Bekleyen işlerim: menü rozetlerindeki sayılar (nav-badge.tsx).
 * Yalnızca sayısı olan ve kişinin açabildiği sayfalar gösterilir.
 */
const PENDING_ITEMS: { href: string; label: string }[] = [
  { href: "/talepler", label: "İlgilenmeniz gereken yazılım talepleri" },
  { href: "/arac-talepleri", label: "Bekleyen araç talepleri" },
  { href: "/izin-talepleri", label: "Onay bekleyen izin talepleri" },
  { href: "/reports", label: "Okunmamış raporlar ve cevaplar" },
  { href: "/satis-ziyaretleri", label: "Okunmamış müşteri ziyaretleri" },
  { href: "/izinler", label: "Sonuçlanan izin talepleriniz" },
  { href: "/arac-taleplerim", label: "Sonuçlanan araç talepleriniz" },
  { href: "/my-report", label: "Raporlarınıza gelen cevaplar" },
];

/**
 * "Günlük Çalışma Raporları" menüde izin olmadan da (kişiye rapor
 * gönderildiyse) görünür; burada da sayısı varsa gösterilir.
 */
const INBOX_HREF = "/reports";

type PendingDef = { item: NavigationItem; label: string; badge: BadgeDef };

function findItem(href: string): NavigationItem | undefined {
  return navigationItems.find((item) => item.href === href);
}

export function HomeScreen() {
  const user = useSessionUser();
  const fullName = `${user.firstName} ${user.lastName}`.trim().replace(/\s+/g, " ");

  const today = new Date().toLocaleDateString("tr-TR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const canOpen = (item: NavigationItem) => hasPermission(user, item.permission);

  const quickAccess = QUICK_ACCESS_HREFS.map(findItem).filter(
    (item): item is NavigationItem => item !== undefined && canOpen(item),
  );

  const pendingDefs: PendingDef[] = PENDING_ITEMS.flatMap(({ href, label }) => {
    const item = findItem(href);
    const badge = BADGES[href];
    if (!item || !badge) return [];
    if (href !== INBOX_HREF && !canOpen(item)) return [];
    return [{ item, label, badge }];
  });

  // Her bekleyen iş sayısını buraya bildirir (null: henüz yükleniyor)
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const report = useCallback((href: string, count: number | null) => {
    setCounts((current) =>
      current[href] === count ? current : { ...current, [href]: count },
    );
  }, []);

  const loaded = pendingDefs.every(
    (def) => typeof counts[def.item.href] === "number",
  );
  const pending = pendingDefs
    .map((def) => ({ ...def, count: counts[def.item.href] ?? 0 }))
    .filter((def) => def.count > 0);
  const total = pending.reduce((sum, def) => sum + def.count, 0);

  return (
    <div className="flex w-full flex-col gap-6">
      {pendingDefs.map((def) => (
        <CountReporter key={def.item.href} def={def} onCount={report} />
      ))}

      {/* Karşılama bandı */}
      <section
        aria-labelledby="welcome-title"
        className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl bg-[#0b3f46] px-6 py-5 text-white md:px-8"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 420 420"
          fill="none"
          className="pointer-events-none absolute -top-40 -right-24 h-[420px] w-[420px] opacity-[0.15]"
        >
          {[200, 150, 100, 50].map((r) => (
            <circle key={r} cx="210" cy="210" r={r} stroke="#5fd3e3" strokeWidth="2" />
          ))}
        </svg>

        <div className="relative flex flex-col gap-1">
          <h1 id="welcome-title" className="text-2xl font-semibold leading-tight">
            Hoş geldiniz{fullName ? `, Sayın ${fullName}` : ""}
          </h1>
          <p className="text-sm text-[#8fe3ee]">{today}</p>
        </div>

        {loaded && (
          <p className="relative rounded-full bg-white/10 px-4 py-1.5 text-sm text-[#e6f7f9]">
            {total > 0
              ? `${total} bekleyen işiniz var`
              : "Bekleyen işiniz bulunmuyor"}
          </p>
        )}
      </section>

      {/* Bekleyen işlerim: yalnızca iş varsa */}
      {pending.length > 0 && (
        <section aria-labelledby="home-pending" className="flex flex-col gap-3">
          <h2 id="home-pending" className="text-base font-semibold text-[#0b3f46]">
            Bekleyen işlerim
          </h2>
          {/* Görev listesi: her iş türü bir satır; sayı rengi menüdeki rozetle aynı */}
          <ul className="divide-y divide-[#e3eef0] overflow-hidden rounded-xl border border-[#d3eaee] bg-white lg:max-w-3xl">
            {pending.map(({ item, label, badge, count }) => {
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[#f6fbfc] focus-visible:bg-[#f6fbfc] focus-visible:outline-none"
                  >
                    <Icon className="size-[18px] shrink-0 text-[#0b7285]" aria-hidden />
                    <span className="min-w-0 flex-1 text-sm text-[#12343b]">{label}</span>
                    <span
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-xs font-semibold text-white tabular-nums ${badge.className}`}
                    >
                      {count > 99 ? "99+" : count}
                    </span>
                    <ChevronRight
                      className="size-4 shrink-0 text-[#9fb3b9] transition-colors group-hover:text-[#0b7285]"
                      aria-hidden
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Hızlı erişim */}
      <section aria-labelledby="home-quick" className="flex flex-col gap-3">
        <h2 id="home-quick" className="text-base font-semibold text-[#0b3f46]">
          Hızlı erişim
        </h2>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
          {quickAccess.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="group flex flex-col items-center gap-2.5 rounded-xl border border-[#d3eaee] bg-white px-2 py-4 text-center transition-colors hover:border-[#5fd3e3] focus-visible:ring-2 focus-visible:ring-[#5fd3e3] focus-visible:outline-none"
            >
              <span className="flex size-11 items-center justify-center rounded-xl bg-[#d4f1f5] text-[#0b7285] transition-colors group-hover:bg-[#0b7285] group-hover:text-white">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="text-sm font-medium leading-snug text-[#12343b]">
                {label}
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

/** Ekrana bir şey çizmez; sayıyı ana sayfaya bildirir */
function CountReporter({
  def,
  onCount,
}: {
  def: PendingDef;
  onCount: (href: string, count: number | null) => void;
}) {
  const count = usePolledCountState(def.badge.load, def.badge.events);

  useEffect(() => {
    onCount(def.item.href, count);
  }, [def.item.href, count, onCount]);

  return null;
}
