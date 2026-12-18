"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Bell,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Flag,
  Loader2,
  PartyPopper,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { cn } from "@/lib/utils";

import { NAVIGATION_GROUPS, navigationItems } from "../../_lib/navigation";
import { useImportantReportCount } from "../important-reports";
import { NOTIFICATION_SOURCES, useNotificationCounts } from "../nav-badge";
import {
  DETAIL_LOADERS,
  type DetailTone,
  type NotificationDetail,
} from "./notifications-detail";

/** Gelen raporlar sayfası (önemli raporlar bu satırda) */
const REPORTS_HREF = "/reports";

/** Her kaynağın altında en fazla kaç kayıt açık gösterilsin */
const DETAILS_SHOWN = 5;

/** Menüdeki sayfanın adı, simgesi ve grubu ("Araç Yönetimi" gibi) */
function pageInfo(href: string) {
  // "/izin-talepleri?izinli=1" gibi anahtarlar da menüdeki sayfayla eşleşsin
  const path = href.split("?")[0];
  const item = navigationItems.find((nav) => nav.href === path);
  const groupKey = item && "group" in item ? item.group : undefined;
  return {
    title: item?.label ?? href,
    icon: item?.icon ?? Bell,
    group: groupKey ? NAVIGATION_GROUPS[groupKey].title : null,
  };
}

/**
 * Bildirimler: menüdeki bütün sayı rozetleri tek listede.
 * Her satır bir kaynaktır ("3 bekleyen araç talebi"). Satırlar kapalı gelir;
 * basınca altında o kaynağın kayıtları açılır (kişi, tarih, durum). Sağdaki ok
 * ilgili sayfaya götürür. Ayrıntılar yalnızca açılınca yüklenir.
 */
export function NotificationsScreen() {
  const { counts, total, loaded } = useNotificationCounts();
  const important = useImportantReportCount();
  // Okunmamış "Önemli" rapor varsa raporlar satırı en üstte
  const sources = NOTIFICATION_SOURCES.filter(
    (source) => (counts[source.href] ?? 0) > 0,
  ).sort(
    (a, b) =>
      Number(important > 0 && b.href === REPORTS_HREF) -
      Number(important > 0 && a.href === REPORTS_HREF),
  );
  // Açık olan satırlar; sayfa her açıldığında hepsi kapalı başlar
  const [openHrefs, setOpenHrefs] = useState<Set<string>>(() => new Set());
  const allOpen =
    sources.length > 0 && sources.every((s) => openHrefs.has(s.href));

  function toggle(href: string) {
    setOpenHrefs((current) => {
      const next = new Set(current);
      if (next.has(href)) next.delete(href);
      else next.add(href);
      return next;
    });
  }

  function toggleAll() {
    setOpenHrefs(allOpen ? new Set() : new Set(sources.map((s) => s.href)));
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-1 rounded-2xl border border-border bg-card px-6 py-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Bildirimler</h1>
          {total > 0 && (
            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-rose-500 px-2 text-xs font-semibold text-white tabular-nums">
              {total > 99 ? "99+" : total}
            </span>
          )}
          {sources.length > 1 && (
            <button
              type="button"
              onClick={toggleAll}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {allOpen ? (
                <ChevronsDownUp className="size-3.5" aria-hidden />
              ) : (
                <ChevronsUpDown className="size-3.5" aria-hidden />
              )}
              {allOpen ? "Tümünü kapat" : "Tümünü aç"}
            </button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          Bütün bildirimlerin burada toplanır. Ayrıntıları görmek için satıra
          bas; ilgili sayfaya gitmek için sağdaki oku kullan.
        </p>
      </section>

      {!loaded ? (
        <section className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card px-6 py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Bildirimler yükleniyor…
        </section>
      ) : sources.length === 0 ? (
        <section className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-card px-6 py-16 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <PartyPopper className="size-5" aria-hidden />
          </span>
          <p className="text-sm text-muted-foreground">
            Bekleyen bildirim yok.
          </p>
        </section>
      ) : (
        <ul className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          {sources.map((source) => {
            const count = counts[source.href] ?? 0;
            const info = pageInfo(source.href);
            const Icon = info.icon;
            const isOpen = openHrefs.has(source.href);
            const detailsId = `notification-details-${source.href.replace(/\W+/g, "-")}`;

            return (
              <li
                key={source.href}
                className="flex flex-col border-b border-border last:border-b-0"
              >
                <div className="flex items-center gap-2 pr-3">
                  <button
                    type="button"
                    onClick={() => toggle(source.href)}
                    aria-expanded={isOpen}
                    aria-controls={detailsId}
                    className="flex min-w-0 flex-1 items-center gap-4 py-3.5 pl-5 text-left transition-colors hover:bg-secondary/40 focus-visible:bg-secondary/60 focus-visible:outline-none"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        {count} {source.label}
                        {source.href === REPORTS_HREF && important > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 px-1.5 py-0.5 text-xs font-semibold text-violet-700 dark:text-violet-300">
                            <Flag className="size-3 fill-current" aria-hidden />
                            {important} önemli
                          </span>
                        )}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {[info.group, info.title].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-2 text-xs font-semibold text-white tabular-nums",
                        source.className,
                      )}
                    >
                      {count > 99 ? "99+" : count}
                    </span>
                    <ChevronDown
                      className={cn(
                        "size-4 shrink-0 text-muted-foreground transition-transform duration-200",
                        !isOpen && "-rotate-90",
                      )}
                      aria-hidden
                    />
                  </button>
                  <Link
                    href={source.href}
                    title={`${info.title} sayfasına git`}
                    aria-label={`${info.title} sayfasına git`}
                    className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <ArrowUpRight className="size-4" aria-hidden />
                  </Link>
                </div>

                {/* Yalnızca açıkken çizilir ve yüklenir */}
                {isOpen && (
                  <div id={detailsId}>
                    <SourceDetails
                      href={source.href}
                      count={count}
                      pageTitle={info.title}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const TONE_STYLES: Record<DetailTone, { dot: string; tag: string }> = {
  danger: { dot: "bg-destructive", tag: "bg-destructive/10 text-destructive" },
  warn: { dot: "bg-orange-500", tag: "bg-orange-500/10 text-orange-600 dark:text-orange-400" },
  info: { dot: "bg-sky-500", tag: "bg-sky-500/10 text-sky-700 dark:text-sky-300" },
  ok: { dot: "bg-emerald-500", tag: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
};

/** Bir kaynağın altındaki kayıtlar (ilk birkaçı, en acili üstte) */
function SourceDetails({
  href,
  count,
  pageTitle,
}: {
  href: string;
  count: number;
  pageTitle: string;
}) {
  const user = useSessionUser() as { id?: number };
  const meId = typeof user.id === "number" ? user.id : null;
  const [details, setDetails] = useState<NotificationDetail[] | null>(null);
  const [failed, setFailed] = useState(false);
  const loader = DETAIL_LOADERS[href];

  useEffect(() => {
    if (!loader) return;
    let cancelled = false;

    loader({ meId })
      .then((list) => {
        if (!cancelled) {
          setFailed(false);
          setDetails(list);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
          setDetails([]);
        }
      });

    return () => {
      cancelled = true;
    };
    // Sayı değişince (yeni bildirim, okundu…) liste de yenilensin
  }, [loader, meId, count]);

  // Ayrıntı listesi olmayan kaynak (Görevlerim, İzinlerim): boş kalmasın,
  // sayfaya yönlendirsin. İzinlerim listesini çekmek kararları "görüldü"
  // saydığı için orada ayrıntı burada yüklenmez.
  if (!loader) {
    return (
      <p className="mx-5 mb-4 ml-[4.75rem] text-xs text-muted-foreground">
        {count} kayıt var.{" "}
        <Link href={href} className="font-medium text-foreground underline">
          {pageTitle} sayfasında gör
        </Link>
      </p>
    );
  }

  if (details === null) {
    return (
      <p className="mx-5 mb-4 ml-[4.75rem] flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        Ayrıntılar yükleniyor…
      </p>
    );
  }

  // Açılan satır hiçbir zaman boş kalmasın: nedenini yaz, sayfaya yönlendir
  if (details.length === 0) {
    return (
      <p className="mx-5 mb-4 ml-[4.75rem] text-xs text-muted-foreground">
        {failed ? "Ayrıntılar yüklenemedi." : "Ayrıntı listesi bulunamadı."}{" "}
        <Link href={href} className="font-medium text-foreground underline">
          {pageTitle} sayfasında gör
        </Link>
      </p>
    );
  }

  const hidden = details.length - DETAILS_SHOWN;

  return (
    <ul className="mx-5 mb-4 ml-[4.75rem] flex flex-col divide-y divide-border rounded-xl border border-border">
      {details.slice(0, DETAILS_SHOWN).map((item) => {
        const tone = TONE_STYLES[item.tone];
        return (
          <li key={item.key}>
            <Link
              href={item.href}
              className="flex items-center gap-3 px-3.5 py-2 hover:bg-secondary/60 focus-visible:bg-secondary/60 focus-visible:outline-none"
            >
              <span
                aria-hidden
                className={cn("size-2 shrink-0 rounded-full", tone.dot)}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[13px] font-medium">
                  {item.title}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {item.mono && (
                    <>
                      <span className="font-mono font-semibold">
                        {item.mono}
                      </span>
                      {item.meta && " · "}
                    </>
                  )}
                  {item.meta}
                </span>
              </span>
              {item.tag && (
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                    tone.tag,
                  )}
                >
                  {item.tag}
                </span>
              )}
            </Link>
          </li>
        );
      })}
      {hidden > 0 && (
        <li>
          <Link
            href={href}
            className="flex items-center justify-between px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            {hidden} tane daha · {pageTitle} sayfasında tümünü gör
            <ChevronRight className="size-3.5" aria-hidden />
          </Link>
        </li>
      )}
    </ul>
  );
}

