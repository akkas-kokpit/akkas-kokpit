import { apiFetch } from "@/lib/api";
import type { WorkLocation, WorkType } from "@/lib/personnel";

/**
 * Ekibim (backend: /my-team). Yöneticinin ekipleri, ekip üyelerinin kalıcı
 * iş bilgileri ve bugünkü mesai durumu. Günlük raporlardan bağımsızdır.
 */

/** ÇSYS'deki bugünün giriş / çıkış özeti */
export type MyTeamAttendance = {
  status: "NOT_STARTED" | "WORKING" | "ON_BREAK" | "COMPLETED";
  /** İlk giriş */
  firstClockIn: string | null;
  /** Son çıkış (hâlâ çalışıyorsa boş) */
  lastClockOut: string | null;
  /** Mesai başlangıcından kaç dakika sonra girdi; 0 = geç değil */
  lateMinutes: number;
  /** Uzaktan giriş yaptı mı */
  isRemote: boolean;
  /** Bugün uygulanan mesai ("SS:DD") */
  shiftStart: string | null;
  shiftEnd: string | null;
};

/** Bugüne denk gelen onaylı izin */
export type MyTeamLeave = {
  type: string | null;
  period: "FULL_DAY" | "MORNING" | "AFTERNOON" | "HOURS";
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
};

export type MyTeamMember = {
  id: number;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string;
  /** Kişi kartındaki unvan */
  jobTitle: string | null;
  /** Çalışma şekli (kişi kartı) */
  workType: WorkType | null;
  /** Çalışma modeli: ekip yöneticisi Ekibim'den belirler */
  workLocation: WorkLocation | null;
  /** Mesai ("SS:DD"): kişi kartından, yoksa ÇSYS'nin uyguladığı */
  shiftStart: string | null;
  shiftEnd: string | null;
  /** ÇSYS'ye tabi değilse boş */
  attendance: MyTeamAttendance | null;
  leave: MyTeamLeave | null;
};

export type MyTeam = {
  /** -2: Ekipsiz (yalnızca Admin'de) */
  id: number;
  name: string;
  manager: { id: number; fullName: string } | null;
  members: MyTeamMember[];
};

export type MyTeamOverview = {
  /** Bugün (YYYY-AA-GG) */
  today: string;
  teams: MyTeam[];
};

export function fetchMyTeam(): Promise<MyTeamOverview> {
  return apiFetch<MyTeamOverview>("/my-team", { cache: "no-store" });
}
