"use client";

import { useState } from "react";
import {
  Check,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  House,
  Info,
  MessageCircle,
  MessageSquareText,
  Scale,
  Search,
  ShieldPlus,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

import { NAVIGATION_GROUPS, NAVIGATION_PARENTS } from "../../../_lib/navigation";
import {
  groupedPermissions,
  pagesForPermission,
  PERMISSION_CATALOG,
  type CatalogGroup,
  type PermissionGroup,
} from "../../../_lib/permission-catalog";
import type { Permission } from "../../../_lib/permissions";

/**
 * Yetkilendirme'nin izin listeleri (Yetki matrisi, Roller, Kullanıcı rolleri)
 * sol menüdeki gibi gruplanır: kapalı gelir, tıklanınca açılır.
 */

export type PermissionSection = {
  title: string;
  icon: LucideIcon;
  groups: CatalogGroup[];
  permissions: Permission[];
};

/** Sol menüdeki sıra ve başlıklar. Buraya yazılmayan izin grubu en sona kendi başlığıyla eklenir. */
const SECTIONS: { title: string; icon: LucideIcon; groups: PermissionGroup[] }[] = [
  { title: "Genel", icon: House, groups: ["Genel"] },
  { title: "KİS", icon: MessageCircle, groups: ["Kokpit İletişim Sistemi (KİS)"] },
  { ...NAVIGATION_GROUPS.pdks, groups: ["Çalışma Süresi Yönetim Sistemi"] },
  {
    ...NAVIGATION_PARENTS.hr,
    groups: ["Kişiler", "Kişi Kartı", "Mail İmzası", "İzinler", "KPI ve Performans", "Bordro"],
  },
  { ...NAVIGATION_GROUPS.vehicles, groups: ["Araç Yönetimi"] },
  { ...NAVIGATION_GROUPS.projects, groups: ["Proje Yönetimi"] },
  { ...NAVIGATION_GROUPS.workTasks, groups: ["Görev Yönetimi"] },
  { ...NAVIGATION_GROUPS.reports, groups: ["Günlük raporlar"] },
  {
    ...NAVIGATION_PARENTS.akkas,
    groups: ["Müşteri ziyaretleri", "İSG", "KVK", "Teşvik Check-Up", "Tahsilat"],
  },
  { title: "İSG Takip", icon: ShieldPlus, groups: ["İSG Takip"] },
  { title: "Hukuk Takip", icon: Scale, groups: ["Hukuk Takip"] },
  { ...NAVIGATION_GROUPS.assets, groups: ["Demirbaş Yönetimi"] },
  {
    ...NAVIGATION_PARENTS.reception,
    groups: ["Ziyaretçi Takip", "İletişim Merkezi", "Kargo ve Evrak Takip"],
  },
  { ...NAVIGATION_GROUPS.trainings, groups: ["Bilgi Merkezi"] },
  { title: "Yazılım Talepleri", icon: MessageSquareText, groups: ["Yazılım Talepleri"] },
  { ...NAVIGATION_GROUPS.account, groups: ["Kullanıcı İşlemleri", "Yönetim"] },
];

const ALL_SECTIONS: PermissionSection[] = (() => {
  const catalog = groupedPermissions();
  const placed = new Set(SECTIONS.flatMap((section) => section.groups));
  const rest = catalog
    .filter((group) => !placed.has(group.title))
    .map((group) => ({ title: group.title as string, icon: Info, groups: [group.title] }));

  return [...SECTIONS, ...rest]
    .map(({ title, icon, groups }) => {
      const found = groups.flatMap((name) => catalog.filter((group) => group.title === name));
      return { title, icon, groups: found, permissions: found.flatMap((g) => g.permissions) };
    })
    .filter((section) => section.permissions.length > 0);
})();

function normalize(text: string): string {
  return text.toLocaleLowerCase("tr-TR").trim();
}

function filterSections(query: string): PermissionSection[] {
  const q = normalize(query);
  if (!q) return ALL_SECTIONS;

  return ALL_SECTIONS.map((section) => {
    const groups = section.groups
      .map((group) => ({
        ...group,
        permissions: group.permissions.filter((permission) => {
          const info = PERMISSION_CATALOG[permission];
          return [
            permission,
            info.label,
            info.note ?? "",
            section.title,
            group.title,
            ...pagesForPermission(permission),
          ].some((text) => normalize(text).includes(q));
        }),
      }))
      .filter((group) => group.permissions.length > 0);
    return { ...section, groups, permissions: groups.flatMap((g) => g.permissions) };
  }).filter((section) => section.permissions.length > 0);
}

export type PermissionSectionsState = ReturnType<typeof usePermissionSections>;

/** Hangi gruplar açık + arama. Arama yazılınca eşleşen gruplar kendiliğinden açılır. */
export function usePermissionSections() {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  const sections = filterSections(query);
  const searching = query.trim() !== "";
  const isOpen = (title: string) => searching || open.has(title);
  const allOpen = sections.every((section) => isOpen(section.title));

  function toggle(title: string) {
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(title)) next.add(title);
      return next;
    });
  }

  function toggleAll() {
    setOpen(allOpen ? new Set() : new Set(ALL_SECTIONS.map((section) => section.title)));
  }

  return { sections, query, setQuery, searching, isOpen, toggle, allOpen, toggleAll };
}

/** "Tümünü aç / kapat" */
export function ToggleAllButton({ state, className }: { state: PermissionSectionsState; className?: string }) {
  const Icon = state.allOpen ? ChevronsDownUp : ChevronsUpDown;
  return (
    <button
      type="button"
      onClick={state.toggleAll}
      disabled={state.searching}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-chart-4 transition-colors hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50",
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {state.allOpen ? "Tümünü kapat" : "Tümünü aç"}
    </button>
  );
}

/** Listenin üstü: arama ve "Tümünü aç / kapat" */
export function PermissionListTools({ state }: { state: PermissionSectionsState }) {
  return (
    <div className="flex items-center gap-2">
      <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-input bg-popover px-2.5 focus-within:border-ring sm:max-w-xs md:h-8">
        <Search className="size-4 shrink-0 text-subtle" aria-hidden />
        <span className="sr-only">İzin ara</span>
        <input
          type="search"
          value={state.query}
          onChange={(event) => state.setQuery(event.target.value)}
          placeholder="İzin ya da sayfa ara"
          className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
        />
      </label>
      <ToggleAllButton state={state} className="ml-auto" />
    </div>
  );
}

/** Grup satırı: ok, simge, ad, "3 / 8" ve kaydedilmemiş değişiklik noktası */
export function SectionToggle({
  section,
  isOpen,
  onToggle,
  count,
  changed = false,
  className,
}: {
  section: PermissionSection;
  isOpen: boolean;
  onToggle: () => void;
  /** Açık izin sayısı; verilmezse yazılmaz */
  count?: number;
  /** Grubun içinde kaydedilmemiş değişiklik var (kapalıyken de belli olsun) */
  changed?: boolean;
  className?: string;
}) {
  const Icon = section.icon;
  return (
    <button
      type="button"
      aria-expanded={isOpen}
      onClick={onToggle}
      className={cn(
        "flex w-full min-w-0 items-center gap-2 text-left text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset",
        className,
      )}
    >
      <ChevronRight
        className={cn("size-3.5 shrink-0 text-subtle transition-transform", isOpen && "rotate-90")}
        aria-hidden
      />
      <Icon className="size-4 shrink-0 text-chart-4" aria-hidden />
      <span className="min-w-0 truncate" title={section.title}>
        {section.title}
      </span>
      {changed && (
        <span
          role="img"
          aria-label="Kaydedilmemiş değişiklik var"
          title="Kaydedilmemiş değişiklik var"
          className="size-1.5 shrink-0 rounded-full bg-warning"
        />
      )}
      {count !== undefined && (
        <span
          className={cn(
            "ml-auto shrink-0 rounded-full px-2 text-xs leading-5 tabular-nums",
            count > 0 ? "bg-accent font-medium text-accent-foreground" : "text-subtle",
          )}
        >
          {count} / {section.permissions.length}
        </span>
      )}
    </button>
  );
}

/**
 * İzin kutusu. Tarayıcının kendi kutusu kilitliyken soluk gri olur ve işaretli
 * mi belli olmaz; burada işaretli kutu kilitliyken de dolu renkli görünür.
 */
export function PermissionCheckbox({
  tone = "role",
  className,
  ...props
}: Omit<React.ComponentProps<"input">, "type"> & {
  /** extra: kişiye özel izin (turuncu) */
  tone?: "role" | "extra";
}) {
  return (
    <span className={cn("relative inline-flex size-4 shrink-0", className)}>
      <input
        type="checkbox"
        {...props}
        className={cn(
          "peer size-full cursor-pointer appearance-none rounded-[4px] border-[1.5px] border-muted-foreground/60 bg-card transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none enabled:hover:border-chart-4 disabled:cursor-default disabled:not-checked:border-border",
          tone === "extra"
            ? "checked:border-amber-600 checked:bg-amber-600"
            : "checked:border-chart-4 checked:bg-chart-4",
        )}
      />
      <Check
        className="pointer-events-none absolute inset-0 m-auto size-[80%] text-white opacity-0 dark:text-card peer-checked:opacity-100"
        strokeWidth={3.5}
        aria-hidden
      />
    </span>
  );
}

/** Alt grup başlığı (İK'nın altındaki Kişiler, Kişi Kartı…): renkli şerit ve açık zemin */
export const SUBGROUP_CLASS =
  "border-l-[3px] border-l-chart-4 bg-chart-4/10 font-semibold text-chart-4";

/** Açılır kapanır izin listesi (Roller ve Kullanıcı rolleri). Satırları çağıran çizer. */
export function PermissionSectionList({
  state,
  countOf,
  changedIn,
  renderRow,
}: {
  state: PermissionSectionsState;
  /** Bu izin açık mı (grup satırındaki sayı için) */
  countOf: (permission: Permission) => boolean;
  changedIn: (permission: Permission) => boolean;
  renderRow: (permission: Permission) => React.ReactNode;
}) {
  if (state.sections.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">Aramaya uyan izin yok.</p>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      {state.sections.map((section) => {
        const isOpen = state.isOpen(section.title);
        return (
          <section
            key={section.title}
            aria-label={section.title}
            className={cn("rounded-lg border", isOpen ? "border-border" : "border-transparent")}
          >
            <SectionToggle
              section={section}
              isOpen={isOpen}
              onToggle={() => state.toggle(section.title)}
              count={section.permissions.filter(countOf).length}
              changed={section.permissions.some(changedIn)}
              className={cn(
                "min-h-11 rounded-lg px-2.5 hover:bg-secondary/60 md:min-h-8",
                isOpen && "bg-accent font-semibold hover:bg-accent",
              )}
            />
            {isOpen && (
              <div className="px-2.5 pt-1 pb-1.5 md:pl-8">
                {section.groups.map((group) => (
                  <div key={group.title} role="group" aria-label={group.title}>
                    {/* Tek alt grubu olan başlıkta aynı ad ikinci kez yazılmaz */}
                    {section.groups.length > 1 && (
                      <h4
                        className={cn(
                          "mt-2 mb-1 flex items-center justify-between gap-2 rounded-r-md px-2 py-1 text-xs",
                          SUBGROUP_CLASS,
                        )}
                      >
                        {group.title}
                        <span className="font-medium tabular-nums">
                          {group.permissions.filter(countOf).length} / {group.permissions.length}
                        </span>
                      </h4>
                    )}
                    <div className={cn(section.groups.length > 1 && "pl-3")}>
                      {group.permissions.map(renderRow)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** İznin açıklaması gizli gelir; ⓘ simgesine basınca satırın altında açılır */
export function PermissionNote({
  permission,
  children,
}: {
  permission: Permission;
  /** Satırın kendisi; ⓘ düğmesini nereye koyacağını seçer */
  children: (infoButton: React.ReactNode) => React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const { note, label } = PERMISSION_CATALOG[permission];

  return (
    <>
      {children(
        note ? (
          <button
            type="button"
            aria-expanded={isOpen}
            aria-label={`${label}: açıklama`}
            title={note}
            onClick={() => setIsOpen((value) => !value)}
            className={cn(
              "inline-flex size-8 shrink-0 items-center justify-center rounded-md transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:size-6",
              isOpen ? "text-chart-4" : "text-subtle",
            )}
          >
            <Info className="size-3.5" aria-hidden />
          </button>
        ) : null,
      )}
      {note && isOpen && (
        <p className="mb-1 ml-6 rounded-md bg-secondary/50 px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
          {note}
        </p>
      )}
    </>
  );
}
