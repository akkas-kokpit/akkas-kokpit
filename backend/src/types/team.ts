export type TeamPerson = {
  id: number;
  firstName: string;
  lastName: string;
};

/** Yetkilendirme ekranındaki "Ekipler" listesinin bir satırı */
export type TeamItem = {
  id: number;
  name: string;
  manager: TeamPerson;
  /** blockedRoleIds: bu üyeye geçmeyen ekip rolleri (üye ekipte kalır) */
  members: (TeamPerson & { blockedRoleIds: number[] })[];
  /** Ekibe verilen roller: yönetici ve üyeler bu rollerin izinlerini alır */
  roles: { id: number; name: string }[];
};

export type CreateTeamInput = {
  name: string;
  managerId: number;
  memberIds?: number[];
  roleIds?: number[];
  /** Üyeye geçmeyecek ekip rolleri (üye ekipte kalır, o rolden izin almaz) */
  roleBlocks?: TeamRoleBlockInput[];
};

export type TeamRoleBlockInput = { userId: number; roleId: number };

export type UpdateTeamInput = {
  name?: string;
  managerId?: number;
  memberIds?: number[];
  /** Verilirse ekibin rolleri tamamen bu listeyle değişir */
  roleIds?: number[];
  /**
   * Verilirse üyeye geçmeyen ekip rolleri tamamen bu listeyle değişir.
   * Verilmezse mevcut ayar korunur (eski ekranlar bozulmasın).
   */
  roleBlocks?: TeamRoleBlockInput[];
};
