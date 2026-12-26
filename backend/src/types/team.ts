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
  /** receivesTeamRoles false: üye ekipte ama ekibin rollerinden izin almaz */
  members: (TeamPerson & { receivesTeamRoles: boolean })[];
  /** Ekibe verilen roller: yönetici ve üyeler bu rollerin izinlerini alır */
  roles: { id: number; name: string }[];
};

export type CreateTeamInput = {
  name: string;
  managerId: number;
  memberIds?: number[];
  roleIds?: number[];
  /** Ekibin rollerini ALMAYACAK üyeler (ekipte kalırlar, rolden izin almazlar) */
  noRoleMemberIds?: number[];
};

export type UpdateTeamInput = {
  name?: string;
  managerId?: number;
  memberIds?: number[];
  /** Verilirse ekibin rolleri tamamen bu listeyle değişir */
  roleIds?: number[];
  /**
   * Verilirse: bu listedeki üyeler ekibin rollerini almaz, diğer üyeler alır.
   * Verilmezse mevcut ayar korunur (eski ekranlar bozulmasın).
   */
  noRoleMemberIds?: number[];
};
