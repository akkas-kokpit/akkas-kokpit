export type LeaveType = "ANNUAL" | "SICK" | "EXCUSE" | "DUTY" | "UNPAID" | "OTHER";
export type LeavePeriod = "FULL_DAY" | "MORNING" | "AFTERNOON" | "HOURS";

/** PENDING: yöneticide, MANAGER_APPROVED: Admin'in son onayında */
export type LeaveStatus =
  | "PENDING"
  | "MANAGER_APPROVED"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED";

/** Bir kişinin izni */
export interface LeaveItem {
  id: number;
  /** Seçilmemiş olabilir */
  type: LeaveType | null;
  status: LeaveStatus;
  /** İşaretliyse iş günü sayısı yıllık izinden düşülür */
  deductAnnual: boolean;
  /** İş günü (hafta sonu hariç; yarım gün 0,5; saatlik 0) */
  workDays: number;
  period: LeavePeriod;
  /** YYYY-AA-GG */
  startDate: string;
  endDate: string;
  /** Yalnızca saat aralığında: "14:00" */
  startTime: string | null;
  endTime: string | null;
  note: string | null;
}

/** Çalışanın izin talebi */
export interface LeaveRequestInput {
  type?: LeaveType;
  period: LeavePeriod;
  startDate: string;
  /** Tam gün izinde bitiş; diğerlerinde başlangıçla aynı sayılır */
  endDate: string;
  startTime?: string;
  endTime?: string;
  note?: string;
  deductAnnual?: boolean;
}

/** Yöneticinin doğrudan izin girmesi */
export interface LeaveInput extends LeaveRequestInput {
  userId: number;
}

/** Ekip ekranında bir üye */
export interface MyTeamMember {
  id: number;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string;
  /** O gün gönderdiği rapor sayısı */
  reportCount: number;
  /** O günkü son raporunun gönderilme zamanı */
  lastSubmittedAt: string | null;
  /** O güne denk gelen izni */
  leave: LeaveItem | null;
}

export interface MyTeam {
  /** -1: Yöneticiler, -2: Ekipsiz (yalnızca Admin'de) */
  id: number;
  name: string;
  members: MyTeamMember[];
}

export interface MyTeamsResponse {
  date: string;
  today: string;
  /** Bu ekrandaki kişiler için izin girilebilir mi */
  canManageLeaves: boolean;
  /** Görülebilen ekipler. Yönetici değilse boş. */
  teams: MyTeam[];
}

/** İzin listelerinde bir satır */
export interface LeaveListItem extends LeaveItem {
  person: { id: number; firstName: string; lastName: string };
  /** Kişinin bugünkü ekipleri */
  teams: { id: number; name: string }[];
  /** İzni giren / talep eden */
  createdBy: { id: number; fullName: string };
  /** Onaylayan / reddeden */
  decidedBy: { id: number; fullName: string } | null;
  /** İlk aşamada onaylayan yönetici */
  managerApprovedBy: { id: number; fullName: string } | null;
  decisionNote: string | null;
  /** Sonuçlanma (onay / red / iptal) zamanı */
  decidedAt: string | null;
  /** Eklenen belgeler (sağlık raporu vb.); bağlantılar kısa sürelidir */
  attachments: { id: number; fileName: string; size: number; url: string }[];
  /** İzinlerim'de: sonucu çalışan henüz görmemişti */
  isNew?: boolean;
  /** Onay bekleyenlerde: kişinin kalan yıllık izni (hesaplanamazsa null) */
  annualRemaining?: number | null;
}

export interface LeaveListResponse {
  from: string;
  to: string;
  today: string;
  /** İzin girip onaylayabilir mi (Admin ya da ekip yöneticisi) */
  canManage: boolean;
  /** Aralığa denk gelen onaylı ve bekleyen izinler */
  leaves: LeaveListItem[];
  /** Tarihten bağımsız, onay bekleyen bütün talepler */
  pending: LeaveListItem[];
}

/** Yıllık izin durumu (izin yılı işe giriş yıldönümünden başlar) */
export interface AnnualBalance {
  /** Kişi kartındaki işe başlama tarihi; yoksa hesap yapılamaz */
  startDate: string | null;
  serviceYears: number | null;
  /** Bu izin yılındaki hak (gün) */
  entitled: number | null;
  /** Onaylanıp yıllıktan düşülen */
  used: number;
  /** Onay bekleyen, yıllıktan düşülecek */
  pending: number;
  remaining: number | null;
  periodStart: string | null;
  periodEnd: string | null;
}

export interface LeaveHolidaysResponse {
  holidays: { date: string; name: string; half?: boolean }[];
}

/** İzinlerim */
export interface MyLeavesResponse {
  today: string;
  year: number;
  /** Bu yıl onaylanan ve yıllık izinden düşülen iş günü toplamı */
  usedAnnualDays: number;
  balance: AnnualBalance;
  leaves: LeaveListItem[];
}
