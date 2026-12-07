import type { TrainingPlace, TrainingTopic } from "@/lib/trainings";

import {
  isActivePath,
  NAVIGATION_GROUPS,
  navigationItems,
  type NavigationGroup,
} from "../../_lib/navigation";

/** Eğitim eklenebilecek bir sayfa: menüdeki her madde */
export type TrainingPage = {
  href: string;
  label: string;
  permission: string;
  /** Menü grubu (Araç Yönetimi, İzinler…); grupsuz sayfalarda "Genel" */
  moduleKey: string;
  moduleTitle: string;
};

/** Eğitim Araçları'nın kendi sayfalarına eğitim eklenmez */
// Geç Kalma Uyarıları yalnızca adminlere açık; herkese açık eğitim listesinde yer almaz
const EXCLUDED = new Set(["/egitimler", "/egitim-icerikleri", "/csys/gec-kalma-uyarilari"]);

/**
 * Menüde olmayan ama herkesin açtığı sayfalar: üst çubuktaki zil ve
 * kullanıcı menüsünden açılırlar. Herkeste açık temel izinle görünürler.
 */
const EXTRA_PAGES: TrainingPage[] = [
  {
    href: "/bildirimler",
    label: "Bildirimler",
    permission: "home:view",
    moduleKey: "general",
    moduleTitle: "Genel",
  },
  {
    href: "/profilim",
    label: "Profilim",
    permission: "home:view",
    moduleKey: "general",
    moduleTitle: "Genel",
  },
];

/** Menüdeki sırayla bütün sayfalar, sonra menü dışındaki sayfalar */
export const TRAINING_PAGES: TrainingPage[] = navigationItems
  .filter((item) => !EXCLUDED.has(item.href))
  .map((item) => {
    const group =
      "group" in item && item.group
        ? (item.group as NavigationGroup)
        : null;
    return {
      href: item.href,
      label: item.label,
      permission: item.permission,
      moduleKey: group ?? "general",
      moduleTitle: group ? NAVIGATION_GROUPS[group].title : "Genel",
    };
  });

TRAINING_PAGES.push(...EXTRA_PAGES);

export const pageByHref = new Map(TRAINING_PAGES.map((page) => [page.href, page]));

/** Adresin eğitim sayfası ("/kisiler/12" → Kişiler); en uzun eşleşen adres kazanır */
export function findTrainingPage(pathname: string): TrainingPage | undefined {
  return TRAINING_PAGES.filter((page) => isActivePath(pathname, page.href)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
}

/* ---------- Bölümler: Kokpit sayfaları ve Kokpit dışı konular ---------- */

/** Kokpit dışı konuların (DİA, Outlook…) toplandığı grup */
export const OTHER_MODULE = { key: "other", title: "Diğer programlar" } as const;

/**
 * Başlıkların altında toplandığı yer: bir Kokpit sayfası ya da Kokpit dışı
 * bir konu. Listelerde ikisi de aynı görünür (grup › bölüm › başlıklar).
 */
export type TrainingSection = {
  key: string;
  label: string;
  moduleKey: string;
  moduleTitle: string;
  place: TrainingPlace;
};

export const sectionKeyOfPage = (href: string) => `page:${href}`;
export const sectionKeyOfCategory = (category: string) => `cat:${category}`;

/** Başlığın bölümü */
export function sectionKeyOf(topic: TrainingTopic): string {
  return topic.pageHref
    ? sectionKeyOfPage(topic.pageHref)
    : sectionKeyOfCategory(topic.category ?? "");
}

export const PAGE_SECTIONS: TrainingSection[] = TRAINING_PAGES.map((page) => ({
  key: sectionKeyOfPage(page.href),
  label: page.label,
  moduleKey: page.moduleKey,
  moduleTitle: page.moduleTitle,
  place: { pageHref: page.href, pagePermission: page.permission },
}));

/** Başlıklarda geçen Kokpit dışı konular, alfabetik */
export function categoryNames(topics: TrainingTopic[]): string[] {
  const names = new Set<string>();
  for (const topic of topics) {
    if (!topic.pageHref && topic.category) names.add(topic.category);
  }
  return [...names].sort((a, b) => a.localeCompare(b, "tr"));
}

export function categorySection(category: string): TrainingSection {
  return {
    key: sectionKeyOfCategory(category),
    label: category,
    moduleKey: OTHER_MODULE.key,
    moduleTitle: OTHER_MODULE.title,
    place: { category },
  };
}

/** Önce menüdeki sırayla Kokpit sayfaları, sonra Kokpit dışı konular */
export function allSections(topics: TrainingTopic[]): TrainingSection[] {
  return [...PAGE_SECTIONS, ...categoryNames(topics).map(categorySection)];
}

/** Sıralama isteği için bölümün anahtarı */
export function placeGroup(
  place: TrainingPlace,
): { pageHref: string } | { category: string } {
  return "category" in place
    ? { category: place.category }
    : { pageHref: place.pageHref };
}

/** Bölümleri gruba göre toplar (verilen sırayla) */
export function groupPages<T extends { moduleKey: string; moduleTitle: string }>(
  pages: T[],
): { key: string; title: string; pages: T[] }[] {
  const groups: { key: string; title: string; pages: T[] }[] = [];
  for (const page of pages) {
    let group = groups.find((item) => item.key === page.moduleKey);
    if (!group) {
      group = { key: page.moduleKey, title: page.moduleTitle, pages: [] };
      groups.push(group);
    }
    group.pages.push(page);
  }
  return groups;
}
