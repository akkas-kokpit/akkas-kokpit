"use client";

import { Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, LogOut, Menu, X, type LucideIcon } from "lucide-react";

import { useLiveSessionUser } from "@/components/auth/live-session-user";
import { PersonAvatar } from "@/components/person-avatar";
import { logout } from "@/lib/auth";
import { cn } from "@/lib/utils";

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
import { canSeeNavItem, useRecordAccess } from "../_lib/record-access";
import { BackButton } from "./back-button";
import { BrandMark } from "./brand-mark";
import { UserMenu } from "./user-menu";
import { HeaderNotifications } from "./header-notifications";
import { NavBadge, NavGroupBadge } from "./nav-badge";
import { NavNewBadge, NavNewGroupBadge } from "./nav-new";
import { ThemeToggle } from "./theme-toggle";
import { TrainingHelpButton } from "./training/training-help-button";

interface AppHeaderProps {
  /** Şifre değiştirme sayfasında sidebar ve menü yok. */
  standalone?: boolean;
}

/** Telefondaki açılır menünün bir maddesi (sidebar ile aynı görünüm) */
function MobileNavLink({
  item,
  pathname,
  nested = false,
  tabs,
}: {
  item: NavigationItem;
  /** Sekmeli grup (Mail İmzası, İzinler): tek satır, ilk açık sekmeye gider */
  tabs?: NavigationSection;
  pathname: string;
  nested?: boolean;
}) {
  const Icon = tabs?.icon ?? item.icon;
  const label = tabs?.title ?? item.label;
  // Sekmeli grupta hangi sekme açık olursa olsun satır seçili görünür
  const hrefs = (tabs?.items ?? [item]).map((entry) => entry.href);
  const isActive = hrefs.some((href) => isActivePath(pathname, href));

  return (
    <Link
      href={item.href}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-lg px-3 py-1.5 text-[15px] transition-colors",
        nested && "min-h-10 gap-2.5 px-2.5 text-sm",
        isActive
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
      )}
    >
      <span className="relative inline-flex shrink-0">
        <Icon
          className={cn("size-4 shrink-0", isActive && "text-sidebar-primary")}
          aria-hidden
        />
        {tabs ? <NavNewGroupBadge hrefs={hrefs} /> : <NavNewBadge href={item.href} />}
      </span>
      <span className="min-w-0 flex-1 leading-snug break-words">{label}</span>
      {tabs ? <NavGroupBadge hrefs={hrefs} /> : <NavBadge href={item.href} />}
    </Link>
  );
}

/**
 * Telefondaki menüde açılır/kapanır grup (Araç Yönetimi, İzinler…).
 * Menü her açıldığında gruplar kapalı başlar; kullanıcı açıp kapatır.
 * İçindeki bir sayfadaysak kapalıyken başlık vurgulanır.
 */
function MobileNavGroup({
  title,
  icon: GroupIcon,
  items,
  pathname,
}: {
  title: string;
  icon: LucideIcon;
  items: NavigationItem[];
  pathname: string;
}) {
  const [open, setOpen] = useState(false);
  const hasActive = items.some((item) => isActivePath(pathname, item.href));

  const listId = `mobile-nav-group-${title
    .toLocaleLowerCase("tr-TR")
    .replace(/\s+/g, "-")}`;

  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={listId}
        className={cn(
          "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none",
          hasActive && !open
            ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
            : "text-sidebar-foreground/80",
        )}
      >
        <span className="relative inline-flex shrink-0">
          <GroupIcon
            className={cn("size-4 shrink-0", hasActive && "text-sidebar-primary")}
            aria-hidden
          />
          {!open && <NavNewGroupBadge hrefs={items.map((item) => item.href)} />}
        </span>
        <span className="min-w-0 flex-1 leading-snug break-words">{title}</span>
        {/* Grup kapalıyken içindeki sayfaların bildirim sayıları (masaüstündeki gibi) */}
        {!open && <NavGroupBadge hrefs={items.map((item) => item.href)} />}
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-sidebar-foreground/60 transition-transform duration-200",
            !open && "-rotate-90",
          )}
          aria-hidden
        />
      </button>

      {/* Yumuşak açılıp kapanma; kapalıyken linkler Tab ile seçilmez */}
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
          <div className="mt-0.5 ml-[1.375rem] flex flex-col gap-0.5 border-l border-sidebar-border pl-2.5">
            {navigationEntries(items).map(({ item, tabs }) => (
              <MobileNavLink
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
    </div>
  );
}

/** Telefondaki menüde üst başlık (Resepsiyon Hizmetleri); kapalı başlar */
function MobileNavParentGroup({
  title,
  icon: ParentIcon,
  sections,
  pathname,
}: {
  title: string;
  icon: LucideIcon;
  sections: NavigationSection[];
  pathname: string;
}) {
  const [open, setOpen] = useState(false);
  const items = sections.flatMap((section) => section.items);
  const hasActive = items.some((item) => isActivePath(pathname, item.href));

  const listId = `mobile-nav-parent-${title.toLocaleLowerCase("tr-TR").replace(/\s+/g, "-")}`;

  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={listId}
        className={cn(
          "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none",
          hasActive && !open
            ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
            : "text-sidebar-foreground/80",
        )}
      >
        <span className="relative inline-flex shrink-0">
          <ParentIcon className={cn("size-4 shrink-0", hasActive && "text-sidebar-primary")} aria-hidden />
          {!open && <NavNewGroupBadge hrefs={items.map((item) => item.href)} />}
        </span>
        <span className="min-w-0 flex-1 leading-snug break-words">{title}</span>
        {/* Grup kapalıyken içindeki sayfaların bildirim sayıları (masaüstündeki gibi) */}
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
          <div className="mt-0.5 ml-[1.375rem] flex flex-col gap-0.5 border-l border-sidebar-border pl-2.5">
            {sections.map((section, index) =>
              section.tabs ? (
                <MobileNavLink
                  key={section.title}
                  item={section.items[0]}
                  tabs={section}
                  pathname={pathname}
                  nested
                />
              ) : section.title && section.icon ? (
                <MobileNavGroup
                  key={section.title}
                  title={section.title}
                  icon={section.icon}
                  items={section.items}
                  pathname={pathname}
                />
              ) : (
                section.items.map((item) => (
                  <MobileNavLink key={`${index}-${item.href}`} item={item} pathname={pathname} nested />
                ))
              ),
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AppHeader({ standalone = false }: AppHeaderProps) {
  const user = useLiveSessionUser();
  const router = useRouter();
  const pathname = usePathname();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  // Kargolarım / Ziyaretçilerim: izni olanlara ve adına kaydı olanlara da görünür
  const recordAccess = useRecordAccess();

  const visibleItems = standalone
    ? []
    : navigationItems.filter((item) =>
      canSeeNavItem(user, item, recordAccess),
    );
  const sections = groupNavigation(visibleItems);
  // Kartta ismin altında: "OSGB · KVK"
  const teamsLabel = (user.teams ?? []).join(" · ");
  // Sayfa değişince telefondaki menü kapansın
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMenuOpen(false);
  }, [pathname]);

  // Menü açıkken arka sayfa kaymasın; Esc ile kapansın
  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  async function handleLogout() {
    setIsLoggingOut(true);
    await logout();
    router.replace("/login");
  }

  return (
    // Üst çubuk sidebar ile aynı koyu renk
    <header className="sticky top-0 z-40 border-b border-sidebar-border bg-sidebar text-sidebar-foreground">
      <div className="flex h-[60px] items-center justify-between gap-2 px-3 sm:h-14 sm:gap-3 sm:px-8 md:h-20">
        {/* Geri: uygulama içinde önceki sayfa (PWA'da tarayıcı geri tuşu yok) */}
        {!standalone && (
          <Suspense fallback={null}>
            <BackButton />
          </Suspense>
        )}
        <div className={cn("flex shrink-0 items-center gap-1 sm:gap-2", !standalone && "md:hidden")}>
          {/* Telefonda menü butonu */}
          {visibleItems.length > 0 && (
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Menüyü aç"
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
              className="flex size-10 items-center justify-center rounded-lg text-sidebar-foreground transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none md:hidden"
            >
              <Menu className="size-5" aria-hidden />
            </button>
          )}
          <BrandMark className="w-16 md:w-20" />
        </div>

        <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
          {/* Açık sayfanın eğitimi varsa: videosu ve kılavuzu sağdan açılır */}
          {!standalone && <TrainingHelpButton />}

          {/* Bütün bildirimler tek zilde; basınca Bildirimler sayfası açılır */}
          {!standalone && <HeaderNotifications />}

          {/* Görünüm: açık / koyu tema ve ana renk */}
          <ThemeToggle />

          {/* Kullanıcı kartı: tıklayınca hesap menüsü açılır (Profilim, Fotoğrafı Görüntüle, Fotoğrafı Değiştir) */}
          <UserMenu teamsLabel={teamsLabel} />

          {/* Çıkış: masaüstünde sidebar'da, telefonda açılır menünün altında
              ("Oturumu kapat"). Burada sadece şifre sayfasında görünür;
              telefonda üst çubuk sığmıyordu. */}
          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            aria-label="Çıkış yap"
            title="Çıkış yap"
            className={cn(
              "flex size-10 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-sidebar-foreground transition-colors hover:border-red-300/40 hover:bg-red-500/15 hover:text-red-200 focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none disabled:opacity-60 sm:size-[50px]",
              !standalone && "hidden",
            )}
          >
            <LogOut className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      {/* Telefondaki açılır menü: soldan kayar, sidebar ile aynı görünüm.
          body'ye taşınır (portal): üst çubuğun içinde kalırsa sayfadaki yapışkan
          tablo başlıkları (ör. Yetki matrisi) menünün üstüne çıkıyordu. */}
      {menuOpen &&
        createPortal(
        <div className="fixed inset-0 z-[100] md:hidden" id="mobile-menu">
          <button
            type="button"
            aria-label="Menüyü kapat"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-black/50 animate-in fade-in"
          />
          <nav
            aria-label="Ana menü"
            className="absolute inset-y-0 left-0 flex w-[min(320px,88vw)] flex-col bg-sidebar text-sidebar-foreground shadow-2xl animate-in slide-in-from-left"
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-sidebar-border px-3">
              <BrandMark className="w-16" />
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Menüyü kapat"
                className="flex size-10 items-center justify-center rounded-lg hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-3">
              {nestNavigation(sections).map((section, index) =>
                isParentSection(section) ? (
                  <MobileNavParentGroup
                    key={section.title}
                    title={section.title}
                    icon={section.icon}
                    sections={section.children}
                    pathname={pathname}
                  />
                ) : section.tabs ? (
                  <MobileNavLink
                    key={section.title}
                    item={section.items[0]}
                    tabs={section}
                    pathname={pathname}
                  />
                ) : section.title && section.icon ? (
                  <MobileNavGroup
                    key={section.title}
                    title={section.title}
                    icon={section.icon}
                    items={section.items}
                    pathname={pathname}
                  />
                ) : (
                  <div key={`items-${index}`} className="flex flex-col gap-1">
                    {section.items.map((item) =>
                      "parent" in item && item.parent ? (
                        <div
                          key={item.href}
                          className="ml-[21px] border-l border-sidebar-border pl-2"
                        >
                          <MobileNavLink
                            item={item}
                            pathname={pathname}
                            nested
                          />
                        </div>
                      ) : (
                        <MobileNavLink
                          key={item.href}
                          item={item}
                          pathname={pathname}
                        />
                      ),
                    )}
                  </div>
                ),
              )}
            </div>

            {/* Kullanıcı ve çıkış */}
            <div className="shrink-0 border-t border-sidebar-border p-3">
              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="group flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-sidebar-accent/60 disabled:opacity-60"
              >
                <PersonAvatar
                  person={user}
                  className="size-10 rounded-xl bg-sidebar-primary text-sm text-sidebar-primary-foreground"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-semibold text-sidebar-accent-foreground">
                    {user.firstName} {user.lastName}
                  </span>
                  <span className="truncate text-xs text-sidebar-foreground/70 group-hover:text-red-300">
                    {isLoggingOut ? "Çıkılıyor..." : "Oturumu kapat"}
                  </span>
                </span>
                <LogOut
                  className="size-4 shrink-0 text-sidebar-foreground/70 group-hover:text-red-300"
                  aria-hidden
                />
              </button>
            </div>
          </nav>
        </div>,
          document.body,
        )}
    </header>
  );
}