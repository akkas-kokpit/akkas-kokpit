"use client";

// Konum: frontend/app/(dashboard)/_components/screens/home-screen.tsx

import Link from "next/link";
import { ChevronRight, Lock } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";

import { navigationItems, type NavigationItem } from "../../_lib/navigation";
import { hasPermission } from "../../_lib/permissions";
import { NOTIFICATIONS_HREF, NOTIFICATION_SOURCES, useNotificationCounts } from "../nav-badge";

/**
 * Hızlı erişim: herkeste aynı sabit kutular (sayfa kalabalıklaşmasın diye).
 * Yetkisi olan tıklayıp açar; yetkisi olmayan kutuyu görür ama tıklayamaz.
 * Menüden kaldırılan sayfa buradan da kendiliğinden kalkar.
 */
const QUICK_ACCESS_HREFS = [
  "/csys/mesai-takibim",
  "/my-report",
  "/izinler",
  "/arac-taleplerim",
  "/talepler",
  "/demirbas/zimmetlerim",
];

const NO_ACCESS_TEXT = "Bu sayfaya erişim yetkiniz yok.";

/**
 * Yetkisi yoksa kilitli de gösterilmeyen kartlar. İzinlerim, çalışma
 * durumuna göre bilerek kapatılıyor; kişinin kullanması beklenmediği için
 * ana sayfada hiç görünmez.
 */
const HIDE_WHEN_LOCKED = new Set(["/izinler"]);

type SourceItem = { href: string; label: string };

/** Bekleyen işlerim: kişiden bir işlem bekleyenler (atama, onay, takip) */
const ACTION_ITEMS: SourceItem[] = [
  { href: "/talepler", label: "İlgilenmeniz gereken yazılım talepleri" },
  { href: "/izin-talepleri", label: "Onay bekleyen izin talepleri" },
  { href: "/arac-talepleri", label: "Bekleyen araç talepleri" },
  { href: "/arac-yaklasanlar", label: "Yaklaşan poliçe, vergi ve muayeneler" },
];

/**
 * Bildirimler: kişiye bilgi verilenler; işlem beklenmez. Ana sayfada liste
 * olarak gösterilmez (yeri zil ve Bildirimler sayfası); bantta yalnızca
 * "yeni bildiriminiz var" diye hatırlatılır.
 */
const INFO_ITEMS: SourceItem[] = [
  { href: "/izinler", label: "Sonuçlanan izin talepleriniz" },
  { href: "/arac-taleplerim", label: "Sonuçlanan araç talepleriniz" },
  { href: "/my-report", label: "Raporlarınıza gelen cevaplar" },
  { href: "/reports", label: "Okunmamış raporlar ve cevaplar" },
  { href: "/satis-ziyaretleri", label: "Okunmamış müşteri ziyaretleri" },
];

/**
 * "Günlük Çalışma Raporları" menüde izin olmadan da (kişiye rapor
 * gönderildiyse) görünür; burada da sayısı varsa gösterilir.
 */
const INBOX_HREF = "/reports";

/** Kaynak sayfa → menü rozetinin rengi (nav-badge.tsx) */
const BADGE_CLASS: Record<string, string> = Object.fromEntries(
  NOTIFICATION_SOURCES.map((source) => [source.href, source.className]),
);

type Row = { item: NavigationItem; label: string; badgeClass: string; count: number };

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

  // Sayılar menüdeki rozetlerle aynı ortak sayaçtan gelir (ayrıca istek atılmaz)
  const { counts, loaded } = useNotificationCounts();

  /** Kişinin açabildiği ve sayısı olan kaynaklar */
  function rowsOf(sources: SourceItem[]): Row[] {
    return sources.flatMap(({ href, label }) => {
      const item = findItem(href);
      const badgeClass = BADGE_CLASS[href];
      const count = counts[href] ?? 0;
      if (!item || !badgeClass || count === 0) return [];
      if (href !== INBOX_HREF && !canOpen(item)) return [];
      return [{ item, label, badgeClass, count }];
    });
  }

  const actions = rowsOf(ACTION_ITEMS);
  const infos = rowsOf(INFO_ITEMS);
  const actionTotal = actions.reduce((sum, row) => sum + row.count, 0);
  const infoTotal = infos.reduce((sum, row) => sum + row.count, 0);

  const quickAccess = QUICK_ACCESS_HREFS.map(findItem)
    .filter((item): item is NavigationItem => item !== undefined)
    .map((item) => ({ item, allowed: canOpen(item) }))
    .filter(({ item, allowed }) => allowed || !HIDE_WHEN_LOCKED.has(item.href));

  // Bildirimler sayfası menüde varsa ve kişi açabiliyorsa bantta bağlantı olur
  const notificationsPage = findItem(NOTIFICATIONS_HREF);
  const showAllNotifications = notificationsPage !== undefined && canOpen(notificationsPage);

  return (
    <div className="flex w-full flex-col gap-6">
      {/* Karşılama bandı */}
      <section
        aria-labelledby="welcome-title"
        className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl bg-[#0b3f46] dark:bg-[#16284a] px-6 py-5 text-white md:px-8"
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
          <p className="text-sm text-[#8fe3ee] dark:text-[#a9c8fb]">{today}</p>
        </div>

        {loaded && (
          <p className="relative rounded-full bg-white/10 px-4 py-1.5 text-sm text-[#e6f7f9]">
            {actionTotal === 0 && infoTotal === 0 ? (
              "Bekleyen işiniz ve yeni bildiriminiz yok"
            ) : (
              <>
                {actionTotal > 0 && `${actionTotal} bekleyen işiniz`}
                {actionTotal > 0 && infoTotal > 0 && ", "}
                {infoTotal > 0 &&
                  (showAllNotifications ? (
                    <Link href={NOTIFICATIONS_HREF} className="font-semibold text-white underline underline-offset-2 hover:text-[#8fe3ee] dark:hover:text-[#a9c8fb]">
                      {infoTotal} yeni bildiriminiz
                    </Link>
                  ) : (
                    `${infoTotal} yeni bildiriminiz`
                  ))}
                {" var"}
              </>
            )}
          </p>
        )}
      </section>

      {/* Bekleyen işlerim: yalnızca kişiden işlem bekleyenler */}
      <RowSection
        id="home-actions"
        title="Bekleyen işlerim"
        rows={actions}
        loaded={loaded}
        emptyText="Bekleyen işiniz bulunmuyor."
      />

      {/* Hızlı erişim */}
      <section aria-labelledby="home-quick" className="flex flex-col gap-3">
        <h2 id="home-quick" className="text-base font-semibold text-[#0b3f46] dark:text-foreground">
          Hızlı erişim
        </h2>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
          {quickAccess.map(({ item, allowed }) => {
            const Icon = item.icon;
            return allowed ? (
              <Link
                key={item.href}
                href={item.href}
                className="group flex flex-col items-center gap-2.5 rounded-xl border border-[#d3eaee] dark:border-border bg-white dark:bg-card px-2 py-4 text-center transition-colors hover:border-[#5fd3e3] focus-visible:ring-2 focus-visible:ring-[#5fd3e3] focus-visible:outline-none"
              >
                <span className="flex size-11 items-center justify-center rounded-xl bg-[#d4f1f5] dark:bg-muted text-[#0b7285] dark:text-primary transition-colors group-hover:bg-[#0b7285] group-hover:text-white">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="text-sm font-medium leading-snug text-[#12343b] dark:text-foreground">{item.label}</span>
              </Link>
            ) : (
              // Yetkisiz: görünür ama tıklanamaz; neden olduğu açıklamada yazar
              <div
                key={item.href}
                role="link"
                aria-disabled="true"
                title={NO_ACCESS_TEXT}
                className="flex cursor-not-allowed flex-col items-center gap-2.5 rounded-xl border border-[#e3eef0] dark:border-border bg-[#f6f9fa] dark:bg-muted px-2 py-4 text-center"
              >
                <span className="relative flex size-11 items-center justify-center rounded-xl bg-[#e9eef0] dark:bg-muted text-[#9fb3b9] dark:text-muted-foreground">
                  <Icon className="size-5" aria-hidden />
                  <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full border border-[#e3eef0] dark:border-border bg-white dark:bg-card text-[#7d8f95] dark:text-muted-foreground">
                    <Lock className="size-3" aria-hidden />
                  </span>
                </span>
                <span className="text-sm font-medium leading-snug text-[#7d8f95] dark:text-muted-foreground">{item.label}</span>
                <span className="sr-only">{NO_ACCESS_TEXT}</span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/** Başlıklı liste: her kaynak bir satır; sayı rengi menüdeki rozetle aynı */
function RowSection({
  id,
  title,
  rows,
  loaded,
  emptyText,
}: {
  id: string;
  title: string;
  rows: Row[];
  loaded: boolean;
  emptyText: string;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-base font-semibold text-[#0b3f46] dark:text-foreground">
        {title}
      </h2>
      <div className="overflow-hidden rounded-xl border border-[#d3eaee] dark:border-border bg-white dark:bg-card">
        {rows.length > 0 ? (
          <ul className="divide-y divide-[#e3eef0] dark:divide-border">
            {rows.map(({ item, label, badgeClass, count }) => {
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[#f6fbfc] dark:hover:bg-accent focus-visible:bg-[#f6fbfc] dark:focus-visible:bg-accent focus-visible:outline-none"
                  >
                    <Icon className="size-[18px] shrink-0 text-[#0b7285] dark:text-primary" aria-hidden />
                    <span className="min-w-0 flex-1 text-sm text-[#12343b] dark:text-foreground">{label}</span>
                    <span
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-xs font-semibold text-white tabular-nums ${badgeClass}`}
                    >
                      {count > 99 ? "99+" : count}
                    </span>
                    <ChevronRight
                      className="size-4 shrink-0 text-[#9fb3b9] dark:text-muted-foreground transition-colors group-hover:text-[#0b7285] dark:group-hover:text-primary"
                      aria-hidden
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-[#5e6e75] dark:text-muted-foreground">{loaded ? emptyText : "Kontrol ediliyor…"}</p>
        )}
      </div>
    </section>
  );
}
