import type { Permission } from "../constants/permissions.js";

export type RoleListItem = {
  id: number;
  name: string;
  /** Admin gibi sabit rol: silinemez, adı ve izinleri değiştirilemez */
  isSystem: boolean;
  /** Bu role doğrudan sahip kişi sayısı */
  userCount: number;
  /** Bu rolün verildiği ekip sayısı */
  teamCount: number;
  permissions: Permission[];
};

export type CreateRoleInput = {
  name: string;
  permissions?: Permission[];
};

export type UpdateRoleInput = {
  name?: string;
  permissions?: Permission[];
};

/** Yetkilendirme ekranındaki "Kullanıcı rolleri" listesinin bir satırı */
export type UserAccessItem = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  isActive: boolean;
  roleIds: number[];
  /**
   * Ekiplerinden gelen roller: kişi o ekibin yöneticisi ya da üyesi olduğu
   * sürece bu rollerin izinlerine sahiptir. Buradan değiştirilmez, Ekipler'den.
   */
  teamRoles: TeamRoleSource[];
  /**
   * Üyesi olduğu ekipte "ekip rollerini almasın" denmiş roller: kişi ekipte
   * ama bu rollerden izin almıyor. Yalnız gösterim için; Ekipler'den değişir.
   */
  blockedTeamRoles: TeamRoleSource[];
  /** Rolünden gelmeyen, sadece bu kişiye açılmış izinler */
  extraPermissions: Permission[];
  /**
   * Kişiye özel kapatılan izinler: rolünden ya da ekibinden gelse bile bu
   * kişide kapalı. Admin'de boştur.
   */
  deniedPermissions: Permission[];
  /**
   * "Günlük Çalışma Raporları" sayfası izin olmadan da açık mı, neden?
   * TEAM_MANAGER: bir ekibin yöneticisi; RECEIVED: kendisine rapor gönderilmiş.
   * (Kural: daily-report.service.ts › canViewInbox)
   */
  inboxAccess: InboxAccessSource | null;
  /**
   * İzin modülü neden kapalı? Çalışma şekli yarı zamanlı ya da danışman olan
   * kişide izin modülünün hiçbir sayfası açılmaz (Kural: utils/effective-permissions.ts).
   */
  leaveBlock: LeaveBlockReason | null;
};

export type TeamRoleSource = { roleId: number; teamId: number; teamName: string };

export type LeaveBlockReason = "PART_TIME" | "CONSULTANT";

export type InboxAccessSource = "TEAM_MANAGER" | "RECEIVED";

export type UpdateUserAccessInput = {
  roleIds: number[];
  extraPermissions: Permission[];
  /** Verilirse kişinin kapatılan izinleri bu listeyle eşitlenir */
  deniedPermissions?: Permission[];
};