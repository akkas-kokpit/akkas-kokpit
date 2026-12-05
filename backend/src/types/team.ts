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
  members: TeamPerson[];
  /** Ekibe verilen roller: yönetici ve üyeler bu rollerin izinlerini alır */
  roles: { id: number; name: string }[];
};

export type CreateTeamInput = {
  name: string;
  managerId: number;
  memberIds?: number[];
  roleIds?: number[];
};

export type UpdateTeamInput = {
  name?: string;
  managerId?: number;
  memberIds?: number[];
  /** Verilirse ekibin rolleri tamamen bu listeyle değişir */
  roleIds?: number[];
};
