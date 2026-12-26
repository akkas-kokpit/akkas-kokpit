"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LogOut,
  type LucideIcon,
} from "lucide-react";

import { useLiveSessionUser } from "@/components/auth/live-session-user";
import { PersonAvatar } from "@/components/person-avatar";
import { LightSnow } from "@/components/season/light-snow";
import { SnowLedge } from "@/components/season/winter-home";
import { useWinter } from "@/hooks/use-season";
import { logout } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { fetchInboxAccess, REPORTS_CHANGED_EVENT } from "@/lib/work-reports";

import {
  groupNavigation,
  isActivePath,
  isParentSection,
  navigationEntries,
  navigationItems,
  nestNavigation,
  type NavigationItem,
  type NavigationSection,
} from "../_lib/navigation";
import { hasPermission } from "../_lib/permissions";
import { canSeeNavItem, useRecordAccess } from "../_lib/record-access";
import { BrandMark } from "./brand-mark";
import { NavBadge, NavGroupBadge } from "./nav-badge";
import { NavNewBadge, NavNewGroupBadge, useNavNewTracker } from "./nav-new";

const SIDEBAR_STORAGE_KEY = "akkas-sidebar-collapsed";
const INBOX_PERMISSION = "work-reports:view";
/** İzni olmayanlarda "ilk rapor geldi mi?" kontrolü bu aralıkla tekrarlanır */
const INBOX_CHECK_MS = 60_000;

/**
 * "Gelen raporlar" menüde görünsün mü? İzni olanlarda hemen görünür.
 * İzni olmayanlarda kişiye ilk rapor gönderildiğinde (en geç bir dakika içinde)
 * görünür ve bir daha kaybolmaz.
 */
function useInboxAccess(hasInboxPermission: boolean): boolean {
  const [hasReceived, setHasReceived] = useState(false);

  useEffect(() => {
    if (hasInboxPermission || hasReceived) return;

    let cancelled = false;

    async function check() {
      try {
        const canView = await fetchInboxAccess();
        if (!cancelled && canView) setHasReceived(true);
      } catch {
        // Kontrol başarısız olursa menü bir sonraki denemeye kadar eski halinde kalır.
      }
    }

    void check();
    const timer = window.setInterval(check, INBOX_CHECK_MS);
    window.addEventListener(REPORTS_CHANGED_EVENT, check);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener(REPORTS_CHANGED_EVENT, check);
    };
  }, [hasInboxPermission, hasReceived]);

  return hasInboxPermission || hasReceived;
}

function NavLink({
  item,
  pathname,
  nested = false,
  className,
  collapsed = false,
  onClick,
  tabs,
}: {
  item: NavigationItem;
  /** Sekmeli grup (Mail İmzası, İzinler): tek satır, ilk açık sekmeye gider */
  tabs?: NavigationSection;
  pathname: string;
  nested?: boolean;
  className?: string;
  collapsed?: boolean;
  onClick?: () => void;
}) {
  const Icon = tabs?.icon ?? item.icon;
  const label = tabs?.title ?? item.label;
  // Sekmeli grupta hangi sekme açık olursa olsun satır seçili görünür
  const hrefs = (tabs?.items ?? [item]).map((entry) => entry.href);
  const isActive = hrefs.some((href) => isActivePath(pathname, href));

  return (
    <Link
      href={item.href}
      onClick={onClick}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "relative flex min-h-8 items-center rounded-lg text-sm transition-colors",
        collapsed
          ? "justify-center px-2 py-1.5"
          : nested
            ? "gap-2 px-2 py-1.5"
            : "gap-3 px-3 py-1.5",
        isActive
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
        className,
      )}
    >
      {/* "Yeni" işareti simgenin köşesinde: yazıya yer kaplamaz */}
      <span className="relative inline-flex shrink-0">
        <Icon
          className={cn(
            "shrink-0",
            nested && !collapsed ? "size-[15px]" : "size-4",
            isActive && "text-sidebar-primary",
          )}
          aria-hidden
        />
        {tabs ? <NavNewGroupBadge hrefs={hrefs} /> : <NavNewBadge href={item.href} />}
      </span>

      {!collapsed && (
        <>
          {/* Ad kesilmez; sığmazsa iki satıra iner */}
          <span
            className={cn(
              "min-w-0 flex-1 leading-snug break-words",
              nested && "text-[13px]",
            )}
          >
            {label}
          </span>
          {tabs ? <NavGroupBadge hrefs={hrefs} /> : <NavBadge href={item.href} />}
        </>
      )}

      {/* Dar menüde: bildirim varsa simgenin köşesinde nokta */}
      {collapsed &&
        (tabs ? (
          <NavGroupBadge hrefs={hrefs} compact />
        ) : (
          <NavBadge href={item.href} compact />
        ))}
    </Link>
  );
}

function NavGroup({
  title,
  icon: GroupIcon,
  items,
  pathname,
  collapsed,
}: {
  title: string;
  icon: LucideIcon;
  items: NavigationItem[];
  pathname: string;
  collapsed: boolean;
}) {
  const hasActive = items.some((item) =>
    isActivePath(pathname, item.href),
  );

  // Grup her zaman kapalı başlar; kullanıcı açıp kapatır.
  // İçindeki bir sayfadaysak başlık vurgulanır, böylece kapalıyken de yer belli olur.
  const [open, setIsOpen] = useState(false);

  const listId = `nav-group-${title
    .toLocaleLowerCase("tr-TR")
    .replace(/\s+/g, "-")}`;

  return (
    <div className="flex flex-col">
      {!collapsed && (
        <button
          type="button"
          onClick={() => setIsOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={listId}
          className={cn(
            "flex min-h-8 w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left text-sm transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none",
            // Kapalı grubun içindeki sayfadaysak başlık seçili görünür
            hasActive && !open
              ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
              : "text-sidebar-foreground/75",
          )}
        >
          <span className="relative inline-flex shrink-0">
            <GroupIcon
              className={cn("size-4 shrink-0", hasActive && "text-sidebar-primary")}
              aria-hidden
            />
            {!open && <NavNewGroupBadge hrefs={items.map((item) => item.href)} />}
          </span>

          <span className="min-w-0 flex-1 leading-snug break-words">
            {title}
          </span>

          {/* Grup kapalıyken içindeki sayfaların bildirimleri burada toplanır */}
          {!open && <NavGroupBadge hrefs={items.map((item) => item.href)} />}

          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-sidebar-foreground/60 transition-transform duration-200",
              !open && "-rotate-90",
            )}
            aria-hidden
          />
        </button>
      )}

      {collapsed ? (
        <div className="flex flex-col gap-px">
          {navigationEntries(items).map(({ item, tabs }) => (
            <NavLink
              key={item.href}
              item={item}
              tabs={tabs}
              pathname={pathname}
              collapsed
            />
          ))}
        </div>
      ) : (
        // Yumuşak açılıp kapanma: yükseklik 0 ile içerik boyu arasında kayar.
        // Kapalıyken "invisible": linkler Tab ile seçilmez, ekran okuyucu okumaz.
        <div
          id={listId}
          className={cn(
            "grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-in-out motion-reduce:transition-none",
            open
              ? "visible grid-rows-[1fr] opacity-100"
              : "invisible grid-rows-[0fr] opacity-0",
          )}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="mt-1 ml-[1.375rem] flex flex-col gap-0.5 border-l border-sidebar-border pl-2">
              {navigationEntries(items).map(({ item, tabs }) => (
                <NavLink
                  key={item.href}
                  item={item}
                  tabs={tabs}
                  pathname={pathname}
                  nested
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Üst başlık (Resepsiyon Hizmetleri): altında kendi açılır gruplarını
 * (Ziyaretçi Takip, Kargo ve Evrak Takip) taşır. Gruplar gibi kapalı başlar.
 */
function NavParentGroup({
  title,
  icon: ParentIcon,
  sections,
  pathname,
  collapsed,
}: {
  title: string;
  icon: LucideIcon;
  sections: NavigationSection[];
  pathname: string;
  collapsed: boolean;
}) {
  const items = sections.flatMap((section) => section.items);
  const hasActive = items.some((item) => isActivePath(pathname, item.href));
  const [open, setIsOpen] = useState(false);

  const listId = `nav-parent-${title.toLocaleLowerCase("tr-TR").replace(/\s+/g, "-")}`;

  // Dar menüde başlık yok; sayfalar simge olarak art arda
  if (collapsed) {
    return (
      <div className="flex flex-col gap-px">
        {sections.map((section) =>
          section.tabs ? (
            <NavLink
              key={section.title}
              item={section.items[0]}
              tabs={section}
              pathname={pathname}
              collapsed
            />
          ) : (
            section.items.map((item) => (
              <NavLink key={item.href} item={item} pathname={pathname} collapsed />
            ))
          ),
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setIsOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={listId}
        className={cn(
          "flex min-h-8 w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left text-sm transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none",
          hasActive && !open
            ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
            : "text-sidebar-foreground/75",
        )}
      >
        <span className="relative inline-flex shrink-0">
          <ParentIcon className={cn("size-4 shrink-0", hasActive && "text-sidebar-primary")} aria-hidden />
          {!open && <NavNewGroupBadge hrefs={items.map((item) => item.href)} />}
        </span>
        <span className="min-w-0 flex-1 leading-snug break-words">{title}</span>
        {!open && <NavGroupBadge hrefs={items.map((item) => item.href)} />}
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-sidebar-foreground/60 transition-transform duration-200",
            !open && "-rotate-90",
          )}
          aria-hidden
        />
      </button>

      <div
        id={listId}
        className={cn(
          "grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-in-out motion-reduce:transition-none",
          open ? "visible grid-rows-[1fr] opacity-100" : "invisible grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="mt-1 ml-[1.375rem] flex flex-col gap-0.5 border-l border-sidebar-border pl-2">
            {sections.map((section, index) =>
              section.tabs ? (
                <NavLink
                  key={section.title}
                  item={section.items[0]}
                  tabs={section}
                  pathname={pathname}
                  nested
                />
              ) : section.title && section.icon ? (
                <NavGroup
                  key={section.title}
                  title={section.title}
                  icon={section.icon}
                  items={section.items}
                  pathname={pathname}
                  collapsed={false}
                />
              ) : (
                section.items.map((item) => (
                  <NavLink key={`${index}-${item.href}`} item={item} pathname={pathname} nested />
                ))
              ),
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AppSidebar() {
  const user = useLiveSessionUser();
  const pathname = usePathname();
  const router = useRouter();

  // "Yeni" etiketleri: kişiye yeni açılan yetkileri alır; yeni sayfa açılınca
  // etiketi kaldırır (sidebar telefonda gizli olsa da çizilir; telefon menüsü de bundan beslenir)
  useNavNewTracker(pathname, user.permissions ?? []);

  const [collapsed, setCollapsed] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    // Tablet genişliğinde (1024px altı) menü dar başlar; içeriğe yer kalsın.
    // Geniş ekranda kullanıcının son tercihi geçerli.
    const narrow = window.matchMedia("(max-width: 1023px)");

    try {
      setCollapsed(
        narrow.matches ||
        localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true",
      );
    } catch {
      setCollapsed(narrow.matches);
    }

    // Pencere daralınca menü kendiliğinden kapansın
    function onChange(event: MediaQueryListEvent) {
      if (event.matches) setCollapsed(true);
    }
    narrow.addEventListener("change", onChange);
    return () => narrow.removeEventListener("change", onChange);
  }, []);

  function toggleSidebar() {
    setCollapsed((previous) => {
      const next = !previous;

      try {
        localStorage.setItem(
          SIDEBAR_STORAGE_KEY,
          String(next),
        );
      } catch {
        // Sidebar depolama olmadan da çalışır.
      }

      return next;
    });
  }

  const canViewInbox = useInboxAccess(hasPermission(user, INBOX_PERMISSION));
  const recordAccess = useRecordAccess();
  const winter = useWinter();

  const visibleItems = navigationItems.filter((item) =>
    // "Gelen raporlar": izni olanlara ve kendisine rapor gönderilmiş olanlara
    item.permission === INBOX_PERMISSION
      ? canViewInbox
      // Kargolarım / Ziyaretçilerim: izni olanlara ve adına kaydı olanlara
      : canSeeNavItem(user, item, recordAccess),
  );

  const sections = groupNavigation(visibleItems);

  async function handleLogout() {
    if (isLoggingOut) return;

    setIsLoggingOut(true);

    try {
      await logout();
      router.replace("/login");
    } catch {
      setIsLoggingOut(false);
    }
  }

  return (
    <aside
      className={cn(
        "relative hidden h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-in-out md:flex",
        collapsed ? "w-[68px]" : "w-64",
      )}
    >
      {/* Kış teması: logonun altından başlayan seyrek kar, menü yazılarının arkasında */}
      {winter.active && <LightSnow className="inset-x-0 top-24 bottom-0" />}

      {/* Logo ve daraltma butonu */}
      <div
        className={cn(
          "flex h-24 shrink-0 items-center border-b border-sidebar-border",
          collapsed
            ? "flex-col justify-center gap-2 px-2"
            : "justify-between gap-2 px-3",
        )}
      >
        <div
          className={cn(
            "flex min-w-0 items-center justify-center overflow-hidden",
            collapsed ? "w-10" : "flex-1",
          )}
        >
          {collapsed ? (
            // Dar menüde logonun "A" işareti (turkuaz, koyu zeminde görünür)
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src="/brand/akkas-a-mark.png"
              alt="Akkaş Kokpit"
              className="size-9 object-contain"
            />
          ) : (
            <BrandMark className="w-20 max-w-full" />
          )}
        </div>

        {/* Sidebar orta aç/kapat butonu */}
        <button
          type="button"
          onClick={toggleSidebar}
          title={collapsed ? "Menüyü genişlet" : "Menüyü daralt"}
          aria-label={collapsed ? "Menüyü genişlet" : "Menüyü daralt"}
          aria-expanded={!collapsed}
          className={cn(
            "absolute top-1/2 -right-[15px] z-50",
            "flex size-[30px] -translate-y-1/2 items-center justify-center",
            "rounded-full border border-primary bg-background text-ring shadow-md",
            "transition-all duration-200",
            "hover:bg-primary hover:text-primary-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
          )}
        >
          {collapsed ? (
            <ChevronRight className="size-4" />
          ) : (
            <ChevronLeft className="size-4" />
          )}
        </button>
      </div>

      {/* Navigasyon */}
      <nav
        aria-label="Ana menü"
        className={cn(
          "relative flex min-h-0 flex-1 flex-col gap-px overflow-x-hidden overflow-y-auto",
          collapsed ? "p-2" : "p-3",
        )}
      >
        {nestNavigation(sections).map((section, index) =>
          isParentSection(section) ? (
            <NavParentGroup
              key={section.title}
              title={section.title}
              icon={section.icon}
              sections={section.children}
              pathname={pathname}
              collapsed={collapsed}
            />
          ) : section.tabs ? (
            <NavLink
              key={section.title}
              item={section.items[0]}
              tabs={section}
              pathname={pathname}
              collapsed={collapsed}
            />
          ) : section.title && section.icon ? (
            <NavGroup
              key={section.title}
              title={section.title}
              icon={section.icon}
              items={section.items}
              pathname={pathname}
              collapsed={collapsed}
            />
          ) : (
            <div key={`items-${index}`} className="flex flex-col gap-px">

              {section.items.map((item) => (
                <NavLink
                  key={item.href}
                  item={item}
                  pathname={pathname}
                  collapsed={collapsed}
                />
              ))}

            </div>
          ),
        )}
      </nav>

      {/* Kullanıcı ve çıkış */}
      <div
        className={cn(
          "relative shrink-0 border-t border-sidebar-border",
          collapsed ? "p-2" : "p-3",
        )}
      >
        {winter.active && <SnowLedge />}
        <button
          type="button"
          onClick={handleLogout}
          disabled={isLoggingOut}
          title={
            collapsed
              ? `${user.firstName} ${user.lastName} - Oturumu kapat`
              : undefined
          }
          aria-label="Oturumu kapat"
          className={cn(
            "group flex w-full items-center rounded-xl text-left transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none disabled:opacity-60",
            collapsed
              ? "justify-center p-1"
              : "gap-3 p-2",
          )}
        >
          <PersonAvatar
            person={user}
            className="size-10 rounded-xl bg-sidebar-primary text-sm tracking-wide text-sidebar-primary-foreground shadow-sm"
          />

          {!collapsed && (
            <>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-semibold text-sidebar-accent-foreground">
                  {user.firstName} {user.lastName}
                </span>

                <span className="truncate text-xs text-sidebar-foreground/70 transition-colors group-hover:text-red-300">
                  {isLoggingOut
                    ? "Çıkılıyor..."
                    : "Oturumu kapat"}
                </span>
              </span>

              <LogOut
                className="size-4 shrink-0 text-sidebar-foreground/70 transition-colors group-hover:text-red-300"
                aria-hidden
              />
            </>
          )}
        </button>
      </div>
    </aside >
  );
}