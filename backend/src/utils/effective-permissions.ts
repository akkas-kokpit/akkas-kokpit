import {
  BASE_PERMISSIONS,
  PERMISSIONS,
  type Permission,
} from "../constants/permissions.js";
import { adminEffectivePermissions } from "../constants/admin-permissions.js";

/** Bir ekibin rolleri ve o rollerin izinleri */
const TEAM_ROLE_SOURCE = {
  id: true,
  roles: {
    select: {
      roleId: true,
      role: {
        select: {
          isSystem: true,
          permissions: { select: { permission: true } },
        },
      },
    },
  },
} as const;

type TeamRoleSource = {
  id: number;
  roles?: {
    roleId?: number;
    role: { isSystem: boolean; permissions: { permission: string }[] };
  }[];
};

/** Üyelik: ekip ve bu üyeye geçmeyen ekip rolleri */
type TeamMembershipSource = {
  team: TeamRoleSource;
  roleBlocks?: { roleId: number }[];
};

/**
 * Bir kişinin izinlerini hesaplamak için veritabanından okunacak alanlar.
 * Prisma sorgularında `include` / `select` olarak kullanılır.
 */
export const PERMISSION_SOURCES = {
  roleAssignments: {
    select: {
      role: {
        select: {
          isSystem: true,
          permissions: { select: { permission: true } },
        },
      },
    },
  },
  extraPermissions: { select: { permission: true } },
  // Kişiye özel kapatılanlar: rolünden / ekibinden gelse bile kapalı
  deniedPermissions: { select: { permission: true } },
  // Ekip rolleri: kişi üyesi olduğu ekiplerin rollerini alır; bu üyeye
  // "geçmesin" denmiş ekip rolleri hariç (kişi ekipte kalır, o rolden izin almaz)
  teamMemberships: {
    select: {
      roleBlocks: { select: { roleId: true } },
      team: { select: TEAM_ROLE_SOURCE },
    },
  },
  // Yönettiği ekipler: hem ekip rolleri hem izin sayfalarının otomatik açılması için
  managedTeams: { select: TEAM_ROLE_SOURCE },
  // Yarı zamanlı ve danışmanlarda izin modülü kapalı: çalışma şekli
  profile: { select: { workType: true } },
} as const;

/**
 * Ekip rolünden geçmeyen izinler: yalnız kişiye özel ya da kişinin kendi
 * rolüyle verilir. Firma listesi (companies:suggest) ekibe yeni katılan
 * herkese kendiliğinden açılmasın diye.
 */
export const PERSONAL_ONLY_PERMISSIONS: readonly string[] = ["companies:suggest"];

/** Bu çalışma şekillerinde izin modülü hiç açılmaz */
const NO_LEAVE_WORK_TYPES: readonly string[] = ["PART_TIME", "CONSULTANT"];

/** İzin modülünün bütün izinleri */
const LEAVE_MODULE_PERMISSIONS = [
  "leaves:view",
  "leave-requests:view",
  "leaves:approve",
  "leaves:final-approve",
] as const;

type PermissionSourceUser = {
  roleAssignments: {
    role: { isSystem: boolean; permissions: { permission: string }[] };
  }[];
  extraPermissions: { permission: string }[];
  /** Kişiye özel kapatılan izinler. Eski sorgularda olmayabilir. */
  deniedPermissions?: { permission: string }[];
  /**
   * Üyesi olduğu ekipler (rolleriyle) ve bu üyeye geçmeyen ekip rolleri.
   * Eski sorgularda olmayabilir.
   */
  teamMemberships?: TeamMembershipSource[];
  /** Yönettiği ekipler; roles yoksa yalnız "yönetici mi" bilgisi için kullanılır */
  managedTeams: TeamRoleSource[];
  /** Kişi kartı; yoksa çalışma şekli bilinmez (izin modülü kısıtlanmaz) */
  profile?: { workType: string | null } | null;
};

/**
 * Kişinin geçerli izinleri = rollerinin izinleri + ekiplerinin rolleri +
 * kişiye özel izinler. Ekip rolleri ekibin yöneticisine ve üyelerine geçer
 * (PERSONAL_ONLY_PERMISSIONS hariç);
 * ekipten çıkınca kendiliğinden düşer. Admin rolü ekibe verilemez.
 * Sabit (isSystem) bir rolü varsa (Admin) çalışan sayfaları dışındaki bütün
 * izinleri alır; ileride eklenen yeni izinler Admin'e otomatik açılır.
 *
 * İzin modülü için otomatik kural (Yetkilendirme kutusu gerektirmez):
 * - "İzinlerim" (leaves:view) artık otomatik değil; Yetkilendirme'den verilir.
 * - Çalışma şekli yarı zamanlı ya da danışman olan kişide izin modülünün
 *   hiçbir sayfası (İzinlerim, İzin talepleri, Tüm izinler) açılmaz.
 * - "İzin talepleri" (leave-requests:view) kişi o anda bir ekibin yöneticisiyse
 *   ya da yöneticisi olmayanların izinlerini onaylama (leaves:final-approve)
 *   yetkisi varsa açılır. Ekip yöneticiliği bitince sayfa bir sonraki işlemde
 *   kendiliğinden kapanır. "Tüm izinleri gör" (leaves:approve, İK) onay vermez,
 *   bu sayfayı açmaz.
 *
 * Performans için otomatik kural:
 * - "Performans Yönetimi" (kpi:view) kişi o anda bir ekibin yöneticisiyse
 *   açılır. Ekranda yalnızca kendi ekibini görür ve değerlendirir; herkesi
 *   görmek için "kpi:view-all" Yetkilendirme'den verilir
 *   (bkz. services/performance.service.ts).
 */
export function collectPermissions(user: PermissionSourceUser): Permission[] {
  const adminRole = user.roleAssignments.find((item) => item.role.isSystem);
  if (adminRole) {
    // Admin'in izinleri de kutularla belirlenir; "Yetkilendirme" her zaman açık.
    return withImpliedPermissions(
      adminEffectivePermissions(adminRole.role.permissions.map((item) => item.permission)),
    );
  }

  const granted = new Set<string>(BASE_PERMISSIONS);

  for (const { role } of user.roleAssignments) {
    for (const { permission } of role.permissions) granted.add(permission);
  }

  for (const role of teamRoles(user)) {
    for (const { permission } of role.permissions) {
      if (PERSONAL_ONLY_PERMISSIONS.includes(permission)) continue;
      granted.add(permission);
    }
  }

  for (const { permission } of user.extraPermissions) granted.add(permission);

  // İzin modülü otomatik kuralı
  if (user.managedTeams.length > 0 || granted.has("leaves:final-approve")) {
    granted.add("leave-requests:view");
  }

  // Performans otomatik kuralı: ekip yöneticisi kendi ekibini yönetir
  if (user.managedTeams.length > 0) {
    granted.add("kpi:view");
    // ÇSYS: ekip yöneticisi Tüm Personel Takibi'nde kendi ekibini görür;
    // herkesi görmek için "pdks:view-all" gerekir (bkz. pdks.service.ts).
    granted.add("pdks:admin");
    // Ekibim: ekibinin raporu, mesai girişi ve çalışma modeli
    granted.add("my-teams:view");
  }

  // Yarı zamanlı ve danışman: izin modülünün hiçbir sayfası açılmaz
  // (İzinlerim, İzin talepleri, Tüm izinler, son onay). Rolünde, kişiye özel izinlerde
  // ya da ekip yöneticiliğinden açılmış olsa bile kapatılır.
  if (NO_LEAVE_WORK_TYPES.includes(user.profile?.workType ?? "")) {
    for (const permission of LEAVE_MODULE_PERMISSIONS) granted.delete(permission);
  }

  // Listede olmayan (eski / yanlış yazılmış) değerler yok sayılır
  const result = withImpliedPermissions(
    PERMISSIONS.filter((permission) => granted.has(permission)),
  );

  // Kişiye özel kapatılanlar en son düşülür: rolünden, ekibinden ya da
  // otomatik kurallardan (ekip yöneticisi vb.) gelse bile kapalıdır.
  const denied = new Set<string>((user.deniedPermissions ?? []).map((item) => item.permission));
  // Yetki verme izni kişiye özel kapatıldıysa, ondan kendiliğinden açılan
  // Yetkilendirme sayfası da kapanır; görmeye devam edecekse ayrıca verilir.
  if (denied.has("permissions:manage") && !granted.has("permissions:view")) {
    denied.add("permissions:view");
  }
  return denied.size === 0 ? result : result.filter((permission) => !denied.has(permission));
}

/**
 * Başka bir izni de açan izinler: Görev Dashboard'da "ekibinin işleri" ve
 * "Bütün görevleri yönet" sayfayı da açar (sayfa izni = "kendi işleri").
 */
const IMPLIED_PERMISSIONS: readonly { when: Permission; add: Permission }[] = [
  { when: "task-reports:team", add: "task-reports:view" },
  { when: "tasks:manage-all", add: "task-reports:view" },
  // Görev Yönetimi: "tüm görevler" Görevlerim'i, "tüm ekipler" Dashboard'u açar;
  // "Bütün görevleri yönet" ikisini de açar
  { when: "tasks:manage-all", add: "tasks:view-all" },
  { when: "tasks:manage-all", add: "task-reports:all" },
  { when: "tasks:view-all", add: "tasks:view" },
  { when: "tasks:view-team", add: "tasks:view" },
  { when: "task-reports:all", add: "task-reports:view" },
  // Hukuk Takip: her sekmenin kendi izni var, "yönet" o sekmenin "görüntüle"sini açar
  { when: "legal-cases:manage-all", add: "legal-cases:manage" },
  { when: "legal-cases:manage", add: "legal-cases:view" },
  { when: "legal-debts:manage", add: "legal-debts:view" },
  { when: "legal-private:manage-all", add: "legal-private:manage" },
  { when: "legal-private:manage", add: "legal-private:view" },
  { when: "legal-lawyers:manage", add: "legal-lawyers:view" },
  // Sekmelerden biri açıksa sayfa da açılır (sayfa izni Yetkilendirme'de görünmez)
  { when: "legal-cases:view", add: "legal:view" },
  { when: "legal-debts:view", add: "legal:view" },
  { when: "legal-private:view", add: "legal:view" },
  { when: "legal-lawyers:view", add: "legal:view" },
  // Firma atayan kişi Firmalar sayfasını da görür
  { when: "isg-firms:assign", add: "isg-firms:manage" },
  // Yetki verebilen kişi Yetkilendirme sayfasını da görür
  { when: "permissions:manage", add: "permissions:view" },
  // KVK takvimlerini gören kişi Takvim sayfasını da açar
  { when: "kvk-calendar:view-all", add: "kvk-calendar:manage" },
];

function withImpliedPermissions(permissions: Permission[]): Permission[] {
  const granted = new Set(permissions);
  // Zincirler için (A → B → C) değişiklik kalmayana kadar
  let changed = true;
  while (changed) {
    changed = false;
    for (const rule of IMPLIED_PERMISSIONS) {
      if (granted.has(rule.when) && !granted.has(rule.add)) {
        granted.add(rule.add);
        changed = true;
      }
    }
  }
  return PERMISSIONS.filter((permission) => granted.has(permission));
}

/** Kişinin ekiplerinden (üyesi ya da yöneticisi olduğu) gelen roller */
export function teamRoles(user: {
  teamMemberships?: TeamMembershipSource[];
  managedTeams?: TeamRoleSource[];
}): { isSystem: boolean; permissions: { permission: string }[] }[] {
  // Üye olduğu ekiplerde: bu üyeye "geçmesin" denmiş roller hariç
  const fromMemberships = (user.teamMemberships ?? []).flatMap((item) => {
    const blocked = new Set((item.roleBlocks ?? []).map((b) => b.roleId));
    return (item.team.roles ?? []).filter(
      (teamRole) => teamRole.roleId === undefined || !blocked.has(teamRole.roleId),
    );
  });
  // Yönettiği ekipler: yönetici her zaman bütün ekip rollerini alır
  const fromManaged = (user.managedTeams ?? []).flatMap((team) => team.roles ?? []);
  return [...fromMemberships, ...fromManaged]
    .map((item) => item.role)
    .filter((role) => !role.isSystem);
}

/**
 * Prisma "bu izni kim taşıyor" koşulu: rolünden, ekip rolünden ya da kişiye
 * özel. Admin'i ayrıca eklemek gerekiyorsa çağıran yer ekler.
 * `OR: permissionHolderWhere("requests:manage")` biçiminde kullanılır.
 */
export function permissionHolderWhere(permission: string) {
  const viaRole = { role: { permissions: { some: { permission } } } };
  // Bu izni kişiye özel kapatılmış olan, rolünden / ekibinden gelse de sayılmaz
  const notDenied = { deniedPermissions: { none: { permission } } };
  return [
    { extraPermissions: { some: { permission } }, ...notDenied },
    { roleAssignments: { some: viaRole }, ...notDenied },
    {
      // Ekibinde bu izni veren bir rol var ve izni veren hiçbir ekip rolü bu
      // üyeye kapatılmamış. (Aynı ekipte izni veren iki rolden yalnız biri
      // kapatılmışsa kişi burada sayılmaz; izin hesabı collectPermissions'ta doğru.)
      teamMemberships: {
        some: {
          team: { roles: { some: viaRole } },
          roleBlocks: { none: { teamRole: viaRole } },
        },
      },
      ...notDenied,
    },
    { managedTeams: { some: { roles: { some: viaRole } } }, ...notDenied },
  ];
}
