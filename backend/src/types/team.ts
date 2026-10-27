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
};

export type CreateTeamInput = {
  name: string;
  managerId: number;
  memberIds?: number[];
};

export type UpdateTeamInput = {
  name?: string;
  managerId?: number;
  memberIds?: number[];
};
