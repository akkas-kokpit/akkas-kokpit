"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CarFront, ChevronDown, LogOut } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { logout } from "@/lib/auth";
import { cn } from "@/lib/utils";

import {
  groupNavigation,
  isActivePath,
  navigationItems,
  type NavigationItem,
} from "../_lib/navigation";
import { hasPermission } from "../_lib/permissions";
import { BrandMark } from "./brand-mark";
import { NavBadge } from "./nav-badge";

function initialsOf(firstName: string, lastName: string) {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toLocaleUpperCase(
    "tr-TR",
  );
}

function NavLink({
  item,
  pathname,
  nested = false,
  className,
}: {
  item: NavigationItem;
  pathname: string;
  /** Grubun içindeki alt madde: biraz daha küçük ikon, daha sıkı satır */
  nested?: boolean;
  className?: string;
}) {
  const Icon = item.icon;
  const isActive = isActivePath(pathname, item.href);

  return (
    <Link
      href={item.href}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "flex items-center rounded-lg text-sm transition-colors",
        nested ? "gap-2.5 px-2.5 py-2" : "gap-3 px-3 py-2.5",
        isActive
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
        className,
      )}
    >
      <Icon className={nested ? "size-[15px]" : "size-4"} aria-hidden />
      {item.label}
      <NavBadge href={item.href} />
    </Link>
  );
}

/**
 * Grup ("Araç Yönetimi"): diğer maddeler gibi ikonlu bir satır.
 * Basınca alt maddeleri açılıp kapanır.
 */
function NavGroup({
  title,
  items,
  pathname,
}: {
  title: string;
  items: NavigationItem[];
  pathname: string;
}) {
  const hasActive = items.some((item) => isActivePath(pathname, item.href));
  // Açık gelir; içindeki bir sayfadayken de kapatılabilir
  const [open, setIsOpen] = useState(true);
  const listId = `nav-group-${title.toLocaleLowerCase("tr-TR").replace(/\s+/g, "-")}`;

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => setIsOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={listId}
        className={cn(
          "flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          hasActive
            ? "font-medium text-foreground"
            : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
        )}
      >
        <CarFront className="size-4" aria-hidden />
        <span className="flex-1">{title}</span>
        <ChevronDown
          className={cn(
            "size-4 text-subtle transition-transform duration-200",
            !open && "-rotate-90",
          )}
          aria-hidden
        />
      </button>

      {open && (
        <div
          id={listId}
          className="ml-[1.375rem] flex flex-col gap-0.5 border-l border-border pl-2.5"
        >
          {items.map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} nested />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Teşvik Check-Up ve altındaki "Raporlar". Adına basınca
 * kendi sayfasına gider; sağdaki ok alt maddeleri açıp kapatır
 * (Araç Yönetimi grubu gibi). Kapalı gelir; alt sayfadayken açık gelir.
 */
function NavParent({
  item,
  childItems,
  pathname,
}: {
  item: NavigationItem;
  childItems: NavigationItem[];
  pathname: string;
}) {
  const hasActiveChild = childItems.some((child) =>
    isActivePath(pathname, child.href),
  );
  const [open, setIsOpen] = useState(hasActiveChild);
  const listId = `nav-children-${item.href.replace(/\W+/g, "-")}`;

  return (
    <div className="flex flex-col gap-1">
      <div className="relative">
        <NavLink item={item} pathname={pathname} className="pr-10" />
        <button
          type="button"
          onClick={() => setIsOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`${item.label} alt menüsünü ${open ? "kapat" : "aç"}`}
          className="absolute top-1/2 right-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-subtle transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronDown
            className={cn(
              "size-4 transition-transform duration-200",
              !open && "-rotate-90",
            )}
            aria-hidden
          />
        </button>
      </div>

      {open && (
        <div
          id={listId}
          className="ml-[1.375rem] flex flex-col gap-0.5 border-l border-border pl-2.5"
        >
          {childItems.map((child) => (
            <NavLink key={child.href} item={child} pathname={pathname} nested />
          ))}
        </div>
      )}
    </div>
  );
}

const parentOf = (item: NavigationItem) =>
  "parent" in item && item.parent ? item.parent : null;

/** Sadece Teşvik Check-Up'ın alt maddeleri açılır/kapanır menüde gösterilir */
const CHECKUP_HREF = "/checkup";

export function AppSidebar() {
  const user = useSessionUser();
  const pathname = usePathname();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const visibleItems = navigationItems.filter((item) =>
    hasPermission(user, item.permission),
  );
  const sections = groupNavigation(visibleItems);

  // Teşvik Check-Up'ın alt maddeleri (Raporlar) açılır/kapanır listede durur.
  // Check-Up'a yetkisi olmayan kullanıcıda Raporlar eskisi gibi görünür.
  const hasCheckup = visibleItems.some((item) => item.href === CHECKUP_HREF);
  const checkupChildren = visibleItems.filter(
    (item) => parentOf(item) === CHECKUP_HREF,
  );
  const isCheckupChild = (item: NavigationItem) =>
    hasCheckup && parentOf(item) === CHECKUP_HREF;

  async function handleLogout() {
    setIsLoggingOut(true);
    await logout();
    router.replace("/login");
  }

  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-sidebar md:flex">
      <div className="flex h-24 items-center justify-center border-b border-border px-5">
        <BrandMark className="w-32" />
      </div>

      <nav
        aria-label="Ana menü"
        className="flex flex-1 flex-col gap-1 overflow-y-auto p-3"
      >
        {sections.map((section, index) =>
          section.title ? (
            <NavGroup
              key={section.title}
              title={section.title}
              items={section.items}
              pathname={pathname}
            />
          ) : (
            <div key={`items-${index}`} className="flex flex-col gap-1">
              {section.items
                .filter((item) => !isCheckupChild(item))
                .map((item) =>
                  item.href === CHECKUP_HREF && checkupChildren.length > 0 ? (
                    <NavParent
                      key={item.href}
                      item={item}
                      childItems={checkupChildren}
                      pathname={pathname}
                    />
                  ) : "parent" in item && item.parent ? (
                    <div
                      key={item.href}
                      className="ml-[21px] border-l border-border pl-2"
                    >
                      <NavLink item={item} pathname={pathname} />
                    </div>
                  ) : (
                    <NavLink key={item.href} item={item} pathname={pathname} />
                  ),
                )}
            </div>
          ),
        )}
      </nav>

      <div className="border-t border-border p-3">
        <button
          type="button"
          onClick={handleLogout}
          disabled={isLoggingOut}
          aria-label="Oturumu kapat"
          className="group flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
        >
          <span
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-semibold tracking-wide text-primary-foreground shadow-sm"
          >
            {initialsOf(user.firstName, user.lastName)}
          </span>

          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-semibold text-foreground">
              {user.firstName} {user.lastName}
            </span>
            <span className="truncate text-xs text-muted-foreground transition-colors group-hover:text-destructive">
              {isLoggingOut ? "Çıkılıyor..." : "Oturumu kapat"}
            </span>
          </span>

          <LogOut
            className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-destructive"
            aria-hidden
          />
        </button>
      </div>
    </aside>
  );
}