import type { UserRole } from "@/lib/auth-storage";

import {
  navigationItems,
  PERMISSION_GROUPS,
  type PagePermission,
  type PermissionGroup,
} from "./navigation";

export { PERMISSION_GROUPS, type PermissionGroup } from "./navigation";

export type PermissionInfo = {
  /** Ekranda görünen açıklama */
  label: string;
  group: PermissionGroup;
  /** Menüde sayfası olmayan izinler için kısa not */
  note?: string;
  /** Çalışanın kendi sayfası: Admin görmez, isterse kendine açar */
  personal?: boolean;
};

/**
 * Sayfası OLMAYAN izinler: sayfa içindeki butonlar gibi. Sayfa izinleri
 * buraya yazılmaz; navigation.ts'teki menü listesinden kendiliğinden gelir.
 */
const ACTION_PERMISSIONS = {
  "people:manage": {
    label: "Kişi ekle, düzenle, pasife al",
    group: "Kişiler ve araçlar",
    note: "Kişiler sayfasındaki butonlar",
  },
  "checkup:delete": {
    label: "Check-Up formlarını sil",
    group: "Teşvik Check-Up",
    note: "Check-Up sayfasındaki sil butonu",
  },
} satisfies Record<string, PermissionInfo>;

export type Permission = PagePermission | keyof typeof ACTION_PERMISSIONS;

/**
 * İsteğe bağlı: sayfa izinleri için sayfa adından daha açıklayıcı bir ad ve
 * grup. Yazılmayan sayfa izni, menüdeki sayfa adıyla görünür.
 */
const PAGE_PERMISSION_INFO: Partial<Record<PagePermission, Omit<PermissionInfo, "personal">>> = {
  "home:view": { label: "Ana sayfayı görüntüle", group: "Genel" },
  "daily-overview:view": { label: "Günün araç görünümü", group: "Kişiler ve araçlar" },
  "people:view": { label: "Kişi listesini görüntüle", group: "Kişiler ve araçlar" },
  "vehicles:manage": { label: "Araçları yönet", group: "Kişiler ve araçlar" },
  "assignments:manage": { label: "Araç atamalarını yönet", group: "Kişiler ve araçlar" },
  "reports:view": { label: "Araç raporlarını görüntüle", group: "Kişiler ve araçlar" },
  "my-entries:manage": { label: "Kendi günlük kayıtlarını gir", group: "Kayıtlar ve raporlar" },
  "my-report:write": { label: "Günlük rapor yaz", group: "Kayıtlar ve raporlar" },
  "work-reports:view": { label: "Çalışanların raporlarını oku", group: "Kayıtlar ve raporlar" },
  "checkup:manage": { label: "Check-Up formlarını doldur", group: "Teşvik Check-Up" },
  "checkup:report": { label: "Check-Up raporlarını görüntüle", group: "Teşvik Check-Up" },
  "sales-visits:write": { label: "Kendi ziyaretlerini gir", group: "Müşteri ziyaretleri" },
  "sales-visits:view-all": {
    label: "Tüm ziyaret raporlarını görüntüle",
    group: "Müşteri ziyaretleri",
  },
  "permissions:manage": { label: "Rol izinlerini değiştir", group: "Yönetim" },
};

/** Bir iznin menüde açtığı sayfalar (menü listesinden okunur) */
export function pagesForPermission(permission: Permission): string[] {
  return navigationItems
    .filter((item) => item.permission === permission)
    .map((item) => item.label);
}

/** Bütün izinler: önce menüdeki sayfalar (menü sırasıyla), sonra butonlar */
export const ALL_PERMISSIONS: Permission[] = [
  ...new Set<Permission>([
    ...navigationItems.map((item) => item.permission),
    ...(Object.keys(ACTION_PERMISSIONS) as (keyof typeof ACTION_PERMISSIONS)[]),
  ]),
];

function pageInfo(permission: PagePermission): PermissionInfo {
  const items = navigationItems.filter((item) => item.permission === permission);
  const first = items[0] as (typeof items)[number] & {
    permissionGroup?: PermissionGroup;
    personal?: boolean;
  };
  const override = PAGE_PERMISSION_INFO[permission];

  return {
    label: override?.label ?? items.map((item) => item.label).join(", "),
    group: override?.group ?? first?.permissionGroup ?? "Diğer sayfalar",
    note: override?.note,
    personal: items.some((item) => "personal" in item && item.personal === true),
  };
}

/** Her iznin ekranda görünen bilgisi */
export const PERMISSION_CATALOG = Object.fromEntries(
  ALL_PERMISSIONS.map((permission) => [
    permission,
    permission in ACTION_PERMISSIONS
      ? ACTION_PERMISSIONS[permission as keyof typeof ACTION_PERMISSIONS]
      : pageInfo(permission as PagePermission),
  ]),
) as Record<Permission, PermissionInfo>;

/**
 * Çalışanın kendi sayfaları (menüde personal: true). Admin bunları görmez;
 * Yetkilendirme → Roller → Admin'den kendine açabilir.
 */
export const EMPLOYEE_ONLY_PERMISSIONS: readonly Permission[] = ALL_PERMISSIONS.filter(
  (permission) => PERMISSION_CATALOG[permission].personal === true,
);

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
