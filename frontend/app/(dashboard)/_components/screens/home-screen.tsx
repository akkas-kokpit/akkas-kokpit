"use client";

// Konum: frontend/app/(dashboard)/_components/screens/home-screen.tsx

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CarFront, ChevronRight, Lock } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { PushHomeCard } from "@/components/push-notifications";
import { BirthdayBand } from "@/components/season/birthday-band";
import { BirthdayGift } from "@/components/season/birthday-gift";
import { GreetingCard } from "@/components/season/greeting-card";
import { HolyBand } from "@/components/season/holy-night";
import { WinterBand, WinterMeadow } from "@/components/season/winter-home";
import { useBirthday } from "@/hooks/use-birthday";
import { useHolyDay, useWinter } from "@/hooks/use-season";
import { cn } from "@/lib/utils";
import { fetchMyDay } from "@/lib/daily-entries";

import { BirthdayStrip } from "../birthday-strip";
import { navigationItems, type NavigationItem } from "../../_lib/navigation";
import { hasPermission } from "../../_lib/permissions";
import { canSeeNavItem, useRecordAccess } from "../../_lib/record-access";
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

/** Günlük Araç Planı sayfası; kişiye araç atalıysa ana sayfada şerit çıkar */
const VEHICLE_PLAN_HREF = "/panel";

/**
 * Yetkisi yoksa kilitli de gösterilmeyen kartlar. İzinlerim, çalışma
 * durumuna göre bilerek kapatılıyor; kişinin kullanması beklenmediği için
 * ana sayfada hiç görünmez.
 */
const HIDE_WHEN_LOCKED = new Set(["/izinler"]);

type SourceItem = { href: string; label: string };

/** Bekleyen işlerim: kişiden bir işlem bekleyenler (atama, onay, takip) */
const ACTION_ITEMS: SourceItem[] = [
  { href: "/talepler", label: "Yazılım talepleri: size atananlar ve yeni yanıtlar" },
  { href: "/izin-talepleri", label: "Onay bekleyen izin talepleri" },
  { href: "/arac-talepleri", label: "Bekleyen araç talepleri" },
  { href: "/arac-yaklasanlar", label: "Yaklaşan poliçe, vergi ve muayeneler" },
];

/** Mesajlarım: KİS'te okunmamış mesaj varsa Bekleyen işlerim'in üstünde görünür */
const MESSAGE_ITEMS: SourceItem[] = [
  { href: "/kis", label: "KİS: okunmamış mesajlarınız" },
];

/**
 * Bildirimler: kişiye bilgi verilenler; işlem beklenmez. Ana sayfada liste
 * olarak gösterilmez (yeri zil ve Bildirimler sayfası); bantta yalnızca
 * "yeni bildiriminiz var" diye hatırlatılır.
 */
const INFO_ITEMS: SourceItem[] = [
  { href: "/kis", label: "Okunmamış mesajlar" },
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
  const winter = useWinter();
  const holy = useHolyDay();
  const birthday = useBirthday(user.id);
  // Kandil ve bayramda bant o güne ait kalır; hediye kutusu yine çıkar
  const birthdayBand = birthday.active && !holy;
  const winterBand = winter.active && !birthdayBand;
  const fullName = `${user.firstName} ${user.lastName}`.trim().replace(/\s+/g, " ");

  const today = new Date().toLocaleDateString("tr-TR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  // Kargolarım / Ziyaretçilerim: izni olmasa da adına kaydı olan açabilir
  const recordAccess = useRecordAccess();
  const canOpen = (item: NavigationItem) => canSeeNavItem(user, item, recordAccess);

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

  const messages = rowsOf(MESSAGE_ITEMS);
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

  // Günlük Araç Planı şeridi: yalnızca sayfayı açabilenler için araç sorgulanır
  const vehiclePlanPage = findItem(VEHICLE_PLAN_HREF);
  const canOpenVehiclePlan = vehiclePlanPage !== undefined && canOpen(vehiclePlanPage);

  return (
    <div className={cn("flex w-full flex-col gap-6", winter.active && "season-home")}>
      {/* Doğum günü: hediye kutusu yılda bir kez kendiliğinden çıkar */}
      {birthday.giftOpen && (
        <BirthdayGift person={user} fullName={fullName} onClose={birthday.closeGift} />
      )}

      {/* Yeni yıl kartı: yalnızca o günlerde çıkar (lib/season.ts) */}
      <GreetingCard userId={user.id} fullName={fullName} />

      {/* Karşılama bandı */}
      <section
        aria-labelledby="welcome-title"
        className={cn(
          "relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl bg-primary dark:bg-sidebar-accent px-6 py-5 text-white md:px-8",
          winterBand && "pt-6 pb-20 md:pt-8 md:pb-16",
          birthdayBand && "flex-col flex-nowrap items-start justify-start pt-14 pb-7 md:pt-14",
          holy && "flex-col flex-nowrap items-start justify-start pt-7 pb-16",
        )}
      >
        {/* Kış teması günlerinde zemin karlı gece manzarası olur */}
        {winterBand && <WinterBand />}
        {/* Kişinin doğum gününde flamalar ve balonlar */}
        {birthdayBand && <BirthdayBand />}
        {/* Kandil, Ramazan ve bayramlarda camili gece manzarası */}
        {holy && <HolyBand mahya={holy.mahya ?? ""} />}
        {!winterBand && !holy && !birthdayBand && <svg
          aria-hidden="true"
          viewBox="0 0 420 420"
          fill="none"
          className="pointer-events-none absolute -top-40 -right-24 h-[420px] w-[420px] opacity-[0.15]"
        >
          {[200, 150, 100, 50].map((r) => (
            <circle key={r} cx="210" cy="210" r={r} stroke="var(--sidebar-primary)" strokeWidth="2" />
          ))}
        </svg>}

        <div className="relative flex flex-col gap-1">
          <h1
            id="welcome-title"
            className={cn(
              "leading-tight font-semibold",
              holy && "pr-20 text-base text-[#ffdf9e] lg:pr-0",
              birthdayBand && "text-base text-[#ffdf9e]",
              !holy && !birthdayBand && "text-2xl",
            )}
          >
            {birthdayBand
              ? "Bugün sizin gününüz"
              : `Hoş geldiniz${fullName ? `, Sayın ${fullName}` : ""}`}
          </h1>
          <p className="text-sm text-sidebar-primary">{today}</p>
          {holy && (
            <div className="season-band-text mt-3">
              <h2 className="text-2xl leading-tight font-semibold md:text-[28px]">
                {holy.title(fullName)}
              </h2>
              <p className="mt-2 text-[15px] leading-relaxed text-[#d4f1f8]">{holy.text}</p>
            </div>
          )}
          {birthdayBand && (
            <div className="birthday-band-text mt-3">
              <h2 className="text-2xl leading-tight font-semibold md:text-[28px]">
                İyi ki doğdunuz{fullName ? `, Sayın ${fullName}` : ""}
              </h2>
              <p className="mt-2 text-[15px] leading-relaxed text-[#d4f1f8]">
                Yeni yaşınızın size sağlık, huzur ve mutluluk getirmesini dileriz.
              </p>
              <button
                type="button"
                onClick={birthday.openGift}
                className="mt-4 min-h-10 rounded-lg border border-[#6ad6f0] px-4 text-sm font-medium transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                Hediyeyi tekrar aç
              </button>
            </div>
          )}
        </div>

        {loaded && (
          <p
            className={cn(
              "relative rounded-full bg-white/10 px-4 py-1.5 text-sm text-[#e6f7f9]",
              winterBand && "bg-sidebar",
            )}
          >
            {actionTotal === 0 && infoTotal === 0 ? (
              "Bekleyen işiniz ve yeni bildiriminiz yok"
            ) : (
              <>
                {actionTotal > 0 && `${actionTotal} bekleyen işiniz`}
                {actionTotal > 0 && infoTotal > 0 && ", "}
                {infoTotal > 0 &&
                  (showAllNotifications ? (
                    <Link href={NOTIFICATIONS_HREF} className="font-semibold text-white underline underline-offset-2 hover:text-sidebar-primary">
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

      {/* Bugün doğum günü olan çalışanlar; kimse yoksa çıkmaz */}
      <BirthdayStrip userId={user.id} />

      {/* Bu cihazda telefon bildirimi kapalıysa: nedeni ve "Bildirimleri aç" (rapor yazanlar) */}
      {hasPermission(user, "my-report:write") && <PushHomeCard />}

      {/* Mesajlarım: yalnızca okunmamış KİS mesajı varsa */}
      {messages.length > 0 && (
        <RowSection
          id="home-messages"
          title="Mesajlarım"
          rows={messages}
          loaded={loaded}
          emptyText="Okunmamış mesajınız bulunmuyor."
        />
      )}

      {/* Bekleyen işlerim: yalnızca kişiden işlem bekleyenler */}
      <RowSection
        id="home-actions"
        title="Bekleyen işlerim"
        rows={actions}
        loaded={loaded}
        emptyText="Bekleyen işiniz bulunmuyor."
      />

      {/* Günlük Araç Planı: kişiye bugün araç atalıysa görünür */}
      {canOpenVehiclePlan && <VehiclePlanBanner label={vehiclePlanPage.label} />}

      {/* Hızlı erişim */}
      <section aria-labelledby="home-quick" className="flex flex-col gap-3">
        <h2 id="home-quick" className="text-base font-semibold text-primary dark:text-foreground">
          Hızlı erişim
        </h2>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
          {quickAccess.map(({ item, allowed }) => {
            const Icon = item.icon;
            return allowed ? (
              <Link
                key={item.href}
                href={item.href}
                className="group flex flex-col items-center gap-2.5 rounded-xl border border-border bg-card px-2 py-4 text-center transition-colors hover:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="flex size-11 items-center justify-center rounded-xl bg-accent dark:bg-muted text-teal-700 dark:text-primary transition-colors group-hover:bg-teal-700 dark:group-hover:bg-primary group-hover:text-white dark:group-hover:text-primary-foreground">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="text-sm font-medium leading-snug text-foreground">{item.label}</span>
              </Link>
            ) : (
              // Yetkisiz: görünür ama tıklanamaz; neden olduğu açıklamada yazar
              <div
                key={item.href}
                role="link"
                aria-disabled="true"
                title={NO_ACCESS_TEXT}
                className="flex cursor-not-allowed flex-col items-center gap-2.5 rounded-xl border border-border bg-muted/40 dark:bg-muted px-2 py-4 text-center"
              >
                <span className="relative flex size-11 items-center justify-center rounded-xl bg-muted text-subtle/70 dark:text-muted-foreground">
                  <Icon className="size-5" aria-hidden />
                  <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full border border-border bg-card text-subtle dark:text-muted-foreground">
                    <Lock className="size-3" aria-hidden />
                  </span>
                </span>
                <span className="text-sm font-medium leading-snug text-subtle dark:text-muted-foreground">{item.label}</span>
                <span className="sr-only">{NO_ACCESS_TEXT}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Altta kalan boşlukta karlı tepeler */}
      {winter.active && <WinterMeadow />}
    </div>
  );
}

type VehiclePlanState = { plate: string; pending: boolean };

/**
 * Günlük Araç Planı şeridi. Kişiye bugün atanmış araç yoksa (ya da bilgi
 * alınamazsa) hiçbir şey göstermez. Bugünün kaydı henüz girilmediyse
 * "Bugün girilmedi" etiketi çıkar.
 */
function VehiclePlanBanner({ label }: { label: string }) {
  const [plan, setPlan] = useState<VehiclePlanState | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetchMyDay()
      .then((day) => {
        const plate = day.currentVehicle?.plate;
        if (cancelled || !plate) return;
        setPlan({
          plate,
          pending: day.date === day.today && !day.isLocked && day.entries.length === 0,
        });
      })
      // Ana sayfa bu yüzden hata göstermesin; şerit sadece çıkmaz
      .catch(() => { });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!plan) return null;

  return (
    <Link
      href={VEHICLE_PLAN_HREF}
      className="group flex items-center gap-4 rounded-2xl bg-primary px-5 py-4 text-primary-foreground shadow-md transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none md:px-6 dark:bg-sidebar-accent"
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
        <CarFront className="size-6" aria-hidden />
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-lg font-semibold leading-tight">{label}</span>
          {plan.pending && (
            <span className="rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-primary dark:text-sidebar-accent">
              Bugün girilmedi
            </span>
          )}
        </span>
        <span className="text-sm text-white/85">
          <span className="font-mono font-semibold text-white">{plan.plate}</span> size atalı.{" "}
          {plan.pending
            ? "Bugünkü planınızı girmek için tıklayın."
            : "Planınızı görmek ve güncellemek için tıklayın."}
        </span>
      </span>

      <span className="hidden shrink-0 items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-primary transition-all group-hover:gap-3 sm:flex dark:text-sidebar-accent">
        Planı aç
        <ArrowRight className="size-4" aria-hidden />
      </span>
    </Link>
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
      <h2 id={id} className="text-base font-semibold text-primary dark:text-foreground">
        {title}
      </h2>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {rows.length > 0 ? (
          <ul className="divide-y divide-border">
            {rows.map(({ item, label, badgeClass, count }) => {
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/50 dark:hover:bg-accent focus-visible:bg-muted/50 dark:focus-visible:bg-accent focus-visible:outline-none"
                  >
                    <Icon className="size-[18px] shrink-0 text-teal-700 dark:text-primary" aria-hidden />
                    <span className="min-w-0 flex-1 text-sm text-foreground">{label}</span>
                    <span
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-xs font-semibold text-white tabular-nums ${badgeClass}`}
                    >
                      {count > 99 ? "99+" : count}
                    </span>
                    <ChevronRight
                      className="size-4 shrink-0 text-subtle/70 dark:text-muted-foreground transition-colors group-hover:text-teal-700 dark:group-hover:text-primary"
                      aria-hidden
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-muted-foreground">{loaded ? emptyText : "Kontrol ediliyor…"}</p>
        )}
      </div>
    </section>
  );
}