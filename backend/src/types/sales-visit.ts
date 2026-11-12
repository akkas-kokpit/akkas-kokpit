import type { SalesVisit } from "../generated/prisma/client.js";

export type SalesService =
  | "YTB"
  | "STS"
  | "OSGB"
  | "MARKA"
  | "YURT_DISI_MARKA"
  | "ISO"
  | "CE_TSE"
  | "KVKK"
  | "KOSGEB"
  | "KARBON";

export type SalesVisitInput = {
  date: string;
  time: string;
  firmName: string;
  address: string | null;
  meetingType: SalesVisit["meetingType"];
  employeeCount: number | null;
  contactName: string;
  contactTitle: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  potentialJobs: string | null;
  services: SalesService[];
};

export type PersonSummary = {
  id: number;
  firstName: string;
  lastName: string;
};

export type SalesVisitItem = {
  id: number;
  date: string;
  visitedAt: string;
  rep: PersonSummary;
  firmName: string;
  address: string | null;
  meetingType: SalesVisit["meetingType"];
  employeeCount: number | null;
  contactName: string;
  contactTitle: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  potentialJobs: string | null;
  services: SalesService[];
  isRead: boolean;
};

export type SalesVisitDayStatus = "DRAFT" | "SUBMITTED";

export type MySalesVisitDay = {
  date: string;
  status: SalesVisitDayStatus;
  submittedAt: string | null;
  visits: SalesVisitItem[];
};

export type TeamMemberDay = {
  user: PersonSummary;
  status: SalesVisitDayStatus | "NONE";
  visitCount: number;
  submittedAt: string | null;
};