/**
 * İzin türleri. Kod ve ad: constants/leave-codes.ts
 * ANNUAL 00 · SICK 01 · UNPAID 02 · PART_TIME 06 · MULTIPLE 12 · OTHER_REASONS 13
 * ABSENCE 15 · UNPAID_MATERNITY 19 · OTHER_UNPAID 21 · DISABLED_CHILD (kodsuz, ücretli)
 * EXCUSE, DUTY, OTHER: eski türler (yeni izinde seçilemez)
 */
export type LeaveType =
  | "ANNUAL"
  | "SICK"
  | "UNPAID"
  | "PART_TIME"
  | "MULTIPLE"
  | "OTHER_REASONS"
  | "ABSENCE"
  | "UNPAID_MATERNITY"
  | "OTHER_UNPAID"
  | "DISABLED_CHILD"
  | "EXCUSE"
  | "DUTY"
  | "OTHER";
export type LeavePeriod = "FULL_DAY" | "MORNING" | "AFTERNOON" | "HOURS";

/** Mazeret izninin nedeni (4857 s. İş Kanunu Ek Madde 2) */
export type ExcuseReason =
  | "MARRIAGE"
  | "DEATH"
  | "PATERNITY"
  | "ADOPTION"
  | "CHILD_CARE"
  | "OTHER";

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
  /** Doktor randevusu: hastane / muayene belgesi yüklenmesi beklenir */
  isDoctorVisit: boolean;
  /** Mazeret izninin nedeni */
  excuseReason: ExcuseReason | null;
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
  /** Doktor randevusu (raporlu hariç her izinde) */
  isDoctorVisit?: boolean;
  /** Mazeret izninin nedeni */
  excuseReason?: ExcuseReason;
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
  /** Ekibin yöneticisi (Yöneticiler ve Ekipsiz gruplarında yok) */
  manager: { id: number; fullName: string } | null;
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

/** Rapor takvimi: kişiler × günler */
export interface ReportCalendarResponse {
  from: string;
  to: string;
  today: string;
  /** Aralıktaki resmi tatiller (yarım: arife, öğleden sonra tatil) */
  holidays: { date: string; name: string; half: boolean }[];
  /** Görülebilen ekipler ve üyeleri (Admin'de Yöneticiler / Ekipsiz de) */
  teams: {
    id: number;
    name: string;
    manager: { id: number; fullName: string } | null;
    memberIds: number[];
  }[];
  people: { id: number; firstName: string; lastName: string }[];
  /** Gönderilmiş raporlar (içerik yok; açmak için canOpen) */
  reports: {
    id: number;
    userId: number;
    reportDate: string;
    title: string;
    isImportant: boolean;
    submittedAt: string | null;
    /** Admin ya da raporun alıcısıysa açabilir */
    canOpen: boolean;
    isReadByMe: boolean;
  }[];
  /** Onaylanmış izinler */
  leaves: (LeaveItem & { userId: number })[];
}

/** İzin listelerinde bir satır */
export interface LeaveListItem extends LeaveItem {
  person: { id: number; firstName: string; lastName: string };
  /** Çalışan onaylı iznini kendisi iptal etti ya da işe erken döndü (zaman) */
  ownerChangedAt?: string | null;
  /** Erken dönüşte iznin asıl bitiş tarihi (endDate artık dönüşten önceki gün) */
  originalEndDate?: string | null;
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
  /** Onay bekleyen mazeret izninde: bu talep hariç kullanılan ve kalan hak */
  excuseInfo?: ExcuseBalance | null;
  /** Gün sonu kontrolünden geçti, yıllık izinden düşüldü */
  realizedAt?: string | null;
  /** OK / CONFLICT / VALID / WORKED */
  attendanceStatus?: string | null;
  attendanceDetail?: string | null;
}

/** Uyumsuzluk kararı: izin geçerli ya da çalıştı (izin iptal) */
export interface AttendanceDecisionInput {
  decision: "VALID" | "WORKED";
}

export interface LeaveListResponse {
  from: string;
  to: string;
  today: string;
  /** İzin girip onaylayabilir mi (Admin ya da ekip yöneticisi) */
  canManage: boolean;
  /** Bütün şirketin izinlerini görebilir mi (Admin / İK) */
  canSeeAll: boolean;
  /** Yönettiği bir ekip var mı ("Ekibim | Tüm şirket" anahtarı için) */
  hasTeam: boolean;
  /** Aralığa denk gelen onaylı ve bekleyen izinler */
  leaves: LeaveListItem[];
  /** Tarihten bağımsız, onay bekleyen bütün talepler */
  pending: LeaveListItem[];
  /** İzinli günde PDKS kaydı çıkan, kararımı bekleyen izinler */
  attendanceConflicts: LeaveListItem[];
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
  /** Onaylı ama günü henüz geçmemiş (kullanılan sayılmayan) */
  planned: number;
  /** Yeni talepte bakılan: kalan − planlanan */
  available: number | null;
  remaining: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  /**
   * Excel'den devir (açılış bakiyesi). Varsa hak, kullanılan ve bekleyen
   * bu tarihten sonrası içindir: kalan = devir + hak − kullanılan.
   */
  opening: { days: number; date: string; note: string | null } | null;
}

export interface LeaveHolidaysResponse {
  holidays: { date: string; name: string; half?: boolean }[];
}

/** İzinlerim */
/** Kişi kartı › İzinler */
/** İzin hareketleri: devir, eklenen kanuni hak, düşülen izin */
export interface LeaveLedgerEntry {
  date: string;
  kind: "OPENING" | "PERIOD" | "GRANT" | "LEAVE";
  title: string;
  /** Nasıl hesaplandığı */
  detail: string;
  /** Artı: eklenen, eksi: düşülen gün */
  change: number;
  /** Bu satırdan sonraki bakiye */
  balance: number;
  /** İleri tarihli onaylı izin (henüz başlamadı) */
  upcoming: boolean;
}

export interface PersonLeavesResponse {
  today: string;
  balance: AnnualBalance;
  /** Kişinin bütün izinleri (iptal / red dahil), yeniden eskiye */
  leaves: LeaveListItem[];
  /** Kalan yıllık iznin hareket dökümü (eskiden yeniye); son bakiye = kalan */
  ledger: LeaveLedgerEntry[];
  /** Kanuni mazeret izni hakları */
  excuseBalances: ExcuseBalance[];
  /** Bir sonraki işe giriş yıldönümü ve o gün gelecek hak */
  nextGrant: { date: string; days: number; title: string; detail: string } | null;
}

/** Kişi kartı › İzinler: devir girişi (days null → devir kaldırılır) */
export interface LeaveOpeningInput {
  days: number | null;
  date?: string | null;
  note?: string | null;
}

/** Kanuni mazeret izni hakkı: kullanılan ve kalan */
export interface ExcuseBalance {
  reason: string;
  label: string;
  /** EVENT: olay başına (takvim günü) · YEARLY: yılda toplam (iş günü) */
  kind: "EVENT" | "YEARLY";
  limit: number;
  used: number;
  remaining: number;
  note: string;
}

/** İzinlerim'de bir satır: gün bilgisi gizlenmiş olabilir (workDays null) */
export type MyLeaveItem = Omit<LeaveListItem, "workDays"> & { workDays: number | null };

/**
 * İzinlerim. Çalışan gün bilgilerini görmez (showDays false): o zaman
 * usedAnnualDays, balance, nextGrant null; ledger ve excuseBalances boş;
 * izinlerde workDays null gelir.
 */
export interface MyLeavesResponse {
  today: string;
  year: number;
  /** Gün bilgileri (kalan / kullanılan / iş günü) gösterilsin mi */
  showDays: boolean;
  /** Bu yıl onaylanan ve yıllık izinden düşülen iş günü toplamı */
  usedAnnualDays: number | null;
  balance: AnnualBalance | null;
  leaves: MyLeaveItem[];
  /** Kalan iznin hareket dökümü (eskiden yeniye) */
  ledger: LeaveLedgerEntry[];
  nextGrant: PersonLeavesResponse["nextGrant"];
  /** Kanuni mazeret izni hakları */
  excuseBalances: ExcuseBalance[];
}
