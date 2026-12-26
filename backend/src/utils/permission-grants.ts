import { prisma } from "../config/env.js";
import { BASE_PERMISSIONS, PERMISSIONS } from "../constants/permissions.js";
import { collectPermissions, PERMISSION_SOURCES } from "./effective-permissions.js";

/** Ekip rolleri, verilme tarihleriyle ("Yeni" etiketi için) */
const TEAM_ROLES_WITH_DATES = {
  id: true,
  roles: {
    select: {
      roleId: true,
      createdAt: true,
      role: {
        select: {
          isSystem: true,
          permissions: { select: { permission: true, createdAt: true } },
        },
      },
    },
  },
} as const;

/** Bir yetki verildikten sonra en fazla bu kadar gün menüde "Yeni" sayılır */
export const NEW_PERMISSION_DAYS = 30;

/**
 * Sessiz modüller: Kişiler, Demirbaş Yönetimi, Günlük Raporlar, ÇSYS.
 * Bunlarda "Yeni" HİÇ çıkmaz (yetki yeni verilse bile).
 * Diğer bütün sayfalarda yetki ne zaman verilmiş olursa olsun, kişi ilk kez
 * girene kadar "Yeni" görünür.
 */
export const QUIET_NEW_PERMISSIONS: readonly string[] = [
  "people:view",
  "my-assets:view",
  "assets:view",
  "my-report:write",
  "work-reports:view",
  "pdks:manage",
  "pdks:admin",
];

/** grantedAt: verilme anı; bilinmiyorsa (eski yetki) null */
export type RecentGrant = { permission: string; grantedAt: string | null };

/**
 * Menüdeki "Yeni" etiketi için kişinin yetki durumu.
 *
 * grants: kişinin o sayfaya HİÇ girmediği yetkiler (sessiz modüller hariç;
 *   bkz. QUIET_NEW_PERMISSIONS).
 *   Kişi bir kez girdiyse (UserKnownPermission) yetki alınıp yeniden verilse
 *   ya da rol değişse de bir daha "Yeni" çıkmaz.
 * unknown: kişinin şu an sahip olup henüz girmediği yetkiler. Ekran bunlardan
 *   birinin sayfası açılınca "girdi" kaydı gönderir (diğer sayfalarda istek atılmaz).
 *
 * Verilme anı: yetkiyi sağlayan kaynakların en eskisi.
 * - Kişiye özel izin → UserPermission.createdAt
 * - Rolden gelen izin → rolün kişiye verildiği an ile iznin role eklendiği
 *   andan geç olanı
 * - Ekip rolünden gelen izin → kişinin ekibe girdiği (yöneticide: rolün ekibe
 *   verildiği) an, rolün ekibe verildiği an ve iznin role eklendiği andan geç olanı
 * Temel izinler ve otomatik kurallarla açılanlar yeni sayılmaz.
 */
export async function findPermissionNews(
  userId: number,
): Promise<{ grants: RecentGrant[]; unknown: string[] }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...PERMISSION_SOURCES,
      roleAssignments: {
        select: {
          createdAt: true,
          role: {
            select: {
              isSystem: true,
              permissions: { select: { permission: true, createdAt: true } },
            },
          },
        },
      },
      teamMemberships: {
        select: {
          createdAt: true,
          roleBlocks: { select: { roleId: true } },
          team: { select: TEAM_ROLES_WITH_DATES },
        },
      },
      managedTeams: { select: TEAM_ROLES_WITH_DATES },
      extraPermissions: { select: { permission: true, createdAt: true } },
      knownPermissions: { select: { permission: true } },
    },
  });
  if (!user) return { grants: [], unknown: [] };

  const effective = collectPermissions(user);
  const isAdmin = user.roleAssignments.some((item) => item.role.isSystem);
  const known = new Set(user.knownPermissions.map((item) => item.permission));

  const base = new Set<string>(BASE_PERMISSIONS);
  // İzin talepleri ekip yöneticiliğinden de açılır; o durumda yeni sayılmaz
  if (user.managedTeams.length > 0) base.add("leave-requests:view");

  // Her izin için en eski kaynak zamanı
  const earliest = new Map<string, number>();
  const note = (permission: string, at: number) => {
    const current = earliest.get(permission);
    if (current === undefined || at < current) earliest.set(permission, at);
  };

  for (const assignment of user.roleAssignments) {
    // Admin'de yalnız Admin rolü sayılır (collectPermissions ile aynı kural)
    if (isAdmin && !assignment.role.isSystem) continue;
    for (const item of assignment.role.permissions) {
      note(
        item.permission,
        Math.max(assignment.createdAt.getTime(), item.createdAt.getTime()),
      );
    }
  }
  if (!isAdmin) {
    const teamSources = [
      ...user.teamMemberships.map((item) => ({
        joinedAt: item.createdAt.getTime(),
        team: item.team,
        blocked: new Set(item.roleBlocks.map((b) => b.roleId)),
      })),
      ...user.managedTeams.map((team) => ({
        joinedAt: 0,
        team,
        blocked: new Set<number>(),
      })),
    ];
    for (const { joinedAt, team, blocked } of teamSources) {
      for (const teamRole of team.roles) {
        if (teamRole.role.isSystem) continue;
        // Bu üyeye geçmeyen ekip rolü sayılmaz
        if (blocked.has(teamRole.roleId)) continue;
        for (const item of teamRole.role.permissions) {
          note(
            item.permission,
            Math.max(joinedAt, teamRole.createdAt.getTime(), item.createdAt.getTime()),
          );
        }
      }
    }
    for (const item of user.extraPermissions) {
      note(item.permission, item.createdAt.getTime());
    }
  }

  const since = Date.now() - NEW_PERMISSION_DAYS * 24 * 60 * 60 * 1000;
  const unknown = effective.filter(
    (permission) => !base.has(permission) && !known.has(permission),
  );

  const grants = unknown.flatMap((permission): RecentGrant[] => {
    const at = earliest.get(permission);
    const recent = at !== undefined && at >= since;
    if (QUIET_NEW_PERMISSIONS.includes(permission)) return [];
    return [
      {
        permission,
        // Eski yetkilerde tarih gösterilmez (migration'lar 2000-01-01 yazdı)
        grantedAt: recent ? new Date(at).toISOString() : null,
      },
    ];
  });

  return { grants, unknown };
}

/** Kişi bu yetkinin sayfasına girdi: bir daha "Yeni" görünmez */
export async function markPermissionKnown(
  userId: number,
  permission: unknown,
): Promise<boolean> {
  if (
    typeof permission !== "string" ||
    !(PERMISSIONS as readonly string[]).includes(permission)
  ) {
    return false;
  }
  await prisma.userKnownPermission.upsert({
    where: { userId_permission: { userId, permission } },
    create: { userId, permission },
    update: {},
  });
  return true;
}
