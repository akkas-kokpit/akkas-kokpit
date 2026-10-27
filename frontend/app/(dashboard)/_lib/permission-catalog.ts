import type { UserRole } from "@/lib/auth-storage";

import { navigationItems } from "./navigation";
import type { Permission } from "./permissions";

/** Yetkilendirme ekranındaki izin grupları, ekranda bu sırayla görünür */
export const PERMISSION_GROUPS = [
  "Genel",
  "Kişiler ve araçlar",
  "Kayıtlar ve raporlar",
  "Teşvik Check-Up",
  "Müşteri ziyaretleri",
  "Yönetim",
] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

type PermissionInfo = {
  /** Ekranda görünen açıklama */
  label: string;
  group: PermissionGroup;
  /** Menüde sayfası olmayan izinler için kısa not */
  note?: string;
};

/**
 * Her iznin açıklaması. Record olduğu için permissions.ts'e yeni bir izin
 * eklenip buraya eklenmezse TypeScript hata verir; ekran eksik kalmaz.
 */
export const PERMISSION_CATALOG: Record<Permission, PermissionInfo> = {
  "home:view": { label: "Ana sayfayı görüntüle", group: "Genel" },
  "daily-overview:view": {
    label: "Günün araç görünümü",
    group: "Kişiler ve araçlar",
  },
  "people:view": {
    label: "Kişi listesini görüntüle",
    group: "Kişiler ve araçlar",
  },
  "people:manage": {
    label: "Kişi ekle, düzenle, pasife al",
    group: "Kişiler ve araçlar",
    note: "Kişiler sayfasındaki butonlar",
  },
  "vehicles:manage": { label: "Araçları yönet", group: "Kişiler ve araçlar" },
  "assignments:manage": {
    label: "Araç atamalarını yönet",
    group: "Kişiler ve araçlar",
  },
  "reports:view": {
    label: "Araç raporlarını görüntüle",
    group: "Kişiler ve araçlar",
  },
  "my-entries:manage": {
    label: "Kendi günlük kayıtlarını gir",
    group: "Kayıtlar ve raporlar",
  },
  "checkup:report": {
    label: "Check-Up raporlarını görüntüle",
    group: "Teşvik Check-Up",
  },
  "my-report:write": {
    label: "Günlük rapor yaz",
    group: "Kayıtlar ve raporlar",
  },
  "work-reports:view": {
    label: "Çalışanların raporlarını oku",
    group: "Kayıtlar ve raporlar",
  },
  "checkup:manage": {
    label: "Check-Up formlarını doldur",
    group: "Teşvik Check-Up",
  },
  "checkup:delete": {
    label: "Check-Up formlarını sil",
    group: "Teşvik Check-Up",
    note: "Check-Up sayfasındaki sil butonu",
  },
  "sales-visits:write": {
    label: "Kendi ziyaretlerini gir",
    group: "Müşteri ziyaretleri",
  },
  "sales-visits:view-all": {
    label: "Tüm ziyaret raporlarını görüntüle",
    group: "Müşteri ziyaretleri",
  },
  "permissions:manage": {
    label: "Rol izinlerini değiştir",
    group: "Yönetim",
  },
};

export const ALL_PERMISSIONS = Object.keys(PERMISSION_CATALOG) as Permission[];

/** Bir iznin menüde açtığı sayfalar (menü listesinden okunur) */
export function pagesForPermission(permission: Permission): string[] {
  return navigationItems
    .filter((item) => item.permission === permission)
    .map((item) => item.label);
}

/**
 * Kapatılamayan izinler. Admin kendi Yetkilendirme erişimini kapatırsa
 * kimse izinleri geri açamaz.
 */
export function isLockedPermission(
  role: UserRole,
  permission: Permission,
): boolean {
  return role === "ADMIN" && permission === "permissions:manage";
}

export type CatalogGroup = {
  title: PermissionGroup;
  permissions: Permission[];
};

/** İzinleri ekrandaki gruplara ayırır */
export function groupedPermissions(): CatalogGroup[] {
  return PERMISSION_GROUPS.map((title) => ({
    title,
    permissions: ALL_PERMISSIONS.filter(
      (permission) => PERMISSION_CATALOG[permission].group === title,
    ),
  })).filter((group) => group.permissions.length > 0);
}