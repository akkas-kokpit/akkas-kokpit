/**
 * Ekibim ekranı: yöneticinin ekipleri, ekip üyelerinin kalıcı iş bilgileri
 * ve bugünkü mesai durumu. Günlük raporlardan bağımsızdır.
 */

export type WorkLocationValue = "OFFICE" | "REMOTE" | "HYBRID" | "FIELD";
export type WorkTypeValue = "FULL_TIME" | "PART_TIME" | "CONSULTANT";

/** ÇSYS'deki bugünün giriş / çıkış özeti (hesap Tüm Personel Takibi'nin aynısı) */
export interface MyTeamAttendance {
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
}

/** Bugüne denk gelen onaylı izin */
export interface MyTeamLeave {
  type: string | null;
  period: "FULL_DAY" | "MORNING" | "AFTERNOON" | "HOURS";
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
}

export interface MyTeamMember {
  id: number;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string;
  /** Kişi kartındaki unvan */
  jobTitle: string | null;
  /** Çalışma şekli (kişi kartı) */
  workType: WorkTypeValue | null;
  /** Çalışma modeli: ekip yöneticisi Ekibim'den belirler */
  workLocation: WorkLocationValue | null;
  /** Mesai ("SS:DD"): kişi kartından, yoksa ÇSYS'nin uyguladığı */
  shiftStart: string | null;
  shiftEnd: string | null;
  /** ÇSYS'ye tabi değilse boş */
  attendance: MyTeamAttendance | null;
  leave: MyTeamLeave | null;
}

export interface MyTeam {
  /** -2: Ekipsiz (yalnızca Admin'de) */
  id: number;
  name: string;
  /** Ekibin yöneticisi (Ekipsiz grubunda yok) */
  manager: { id: number; fullName: string } | null;
  members: MyTeamMember[];
}

export interface MyTeamOverview {
  /** İstanbul saatiyle bugün (YYYY-AA-GG) */
  today: string;
  teams: MyTeam[];
}
