import type {
  PersonSummary,
  VehicleSummary,
  VehicleUsageValue,
  VehicleLocationValue,
} from "./vehicle.js";

export type AssignmentStatus = "UPCOMING" | "ACTIVE" | "ENDED";

export type AssignmentKindValue = "REGULAR" | "TEMPORARY";

export type AssignmentEndReasonValue =
  | "ENDED_EARLY"
  | "HANDED_OVER"
  | "LENT"
  | "TAKEN_FOR_DAY"
  | "TAKEN_BACK";

export type AssignmentItem = {
  id: number;
  kind: AssignmentKindValue;
  location: VehicleLocationValue | null;
  city: string | null;
  startedAt: string;
  endedAt: string | null;
  note: string | null;
  status: AssignmentStatus;
  endReason: AssignmentEndReasonValue | null;
  vehicle: VehicleSummary & { usageType: VehicleUsageValue | null };
  user: PersonSummary & { phone: string | null };
  assignedBy: PersonSummary;
  endedBy: PersonSummary | null;
  /** Geçici atamada aracın asıl sahibi (iade sonrası araç ona döner) */
  owner: PersonSummary | null;
  /** Ne için gidildiği: ekipler (OSGB, KVK, Satış…). Seçilmediyse boş liste */
  teams: { id: number; name: string }[];
  /** Araçla birlikte giden ilave kişiler. Yoksa boş liste */
  passengers: PersonSummary[];
  /**
   * Sabit araçta sadece seçili güne ait ilave kişiler (passengers içinde de var).
   * Tek günlük listede doldurulur, diğer durumlarda boş liste.
   */
  dayPassengerIds: number[];
  /**
   * Seçili günde araçta bulunmuş ama sonra çıkarılmış ilave kişiler ve çıkış anı.
   * Tek günlük listede doldurulur, diğer durumlarda boş liste.
   */
  pastPassengers: (PersonSummary & { until: string })[];
  /** Atama bir araç talebi üzerine yapıldıysa talebin numarası */
  vehicleRequestId: number | null;
  /**
   * Sabit aracın sahibine dönüş kaydında: geri alınan önceki atama.
   * Doluysa ve kayıt başlamadıysa ekranda "Şimdi sahibine döndür" çıkar.
   */
  resumedFromId: number | null;
  /** Dönüş kaydında: araç dönüşe kadar kullanılamaz (tamir, bakım, muayene) */
  vehicleUnavailable: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CreateAssignmentInput = {
  vehicleId: number;
  userId: number;
  kind?: AssignmentKindValue;
  startedAt: string;
  endedAt?: string | null;
  note?: string | null;
  location?: VehicleLocationValue | null;
  city?: string | null;
  teamIds?: number[];
  passengerIds?: number[];
  /** Talep üzerine atama: talep aynı işlemde "Atandı" olur ve atamaya bağlanır */
  vehicleRequestId?: number;
};

export type UpdateAssignmentInput = {
  userId?: number;
  startedAt?: string;
  endedAt?: string | null;
  note?: string | null;
  noteDate?: string;
  location?: VehicleLocationValue | null;
  city?: string | null;
  /** Gönderilirse atamanın ekipleri bu listeyle değiştirilir ([] = hepsini kaldır) */
  teamIds?: number[];
  /** Gönderilirse ilave kişiler bu listeyle değiştirilir ([] = hepsini kaldır) */
  passengerIds?: number[];
  /** Sabit araçta: verilen güne ait ilave kişiler bu listeyle değiştirilir ([] = hepsini kaldır) */
  dayPassengers?: { date: string; userIds: number[] };
};

export type CancelAssignmentInput = {
  reason?: string | null;
};

/**
 * Devam eden atamayı bitirme:
 * - "now": şimdi bitir (değişken araç ya da geçici atama)
 * - "for-day": sabit aracı geçici geri al, returnDate günü 08:00'de sahibine döner
 *   (ekranda "Geçici geri al"; returnDate boşsa yarın)
 * - "permanent": sabit aracı tamamen geri al
 */
export type EndAssignmentMode = "now" | "for-day" | "permanent";

export type EndAssignmentInput = {
  mode?: EndAssignmentMode;
  /** "for-day" için dönüş günü, "2026-12-22" (yarın ya da sonrası) */
  returnDate?: string;
  /** "for-day" için kısa neden: "Tamirde", "İzinli" (dönüş kaydının notuna yazılır) */
  reason?: string | null;
  /** "for-day" için: araç dönüşe kadar kimseye verilemez (tamir, bakım, muayene) */
  vehicleUnavailable?: boolean;
};

/** Bekleyen dönüş kaydını değiştirme. Gönderilmeyen alan olduğu gibi kalır. */
export type UpdateReturnHoldInput = {
  /** Yeni dönüş günü, "2026-12-22" (yarın ya da sonrası); araç o gün 08:00'de döner */
  returnDate?: string;
  /** Açıklama: "Tamirde", "İzinli" (null = sil) */
  reason?: string | null;
  /** Araç dönüşe kadar kimseye verilemez (tamir, bakım, muayene) */
  vehicleUnavailable?: boolean;
};

/** Aracın servis kaydı (tamir, bakım, muayene): bu sürede araç atanamaz */
export type ServiceHoldItem = {
  id: number;
  vehicleId: number;
  startedAt: string;
  /** Planlanan dönüş; boşsa dönüş tarihi belli değil */
  expectedEndAt: string | null;
  /** "Servisten döndü" denince dolar */
  endedAt: string | null;
  reason: string | null;
  createdAt: string;
};

export type CreateServiceHoldInput = {
  vehicleId: number;
  /** "2026-12-22": araç o gün 08:00'de servisten döner. Boşsa belli değil */
  expectedReturnDate?: string | null;
  /** "Tamirde", "Periyodik bakımda" gibi */
  reason?: string | null;
};