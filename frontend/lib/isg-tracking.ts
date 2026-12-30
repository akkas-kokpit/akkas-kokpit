import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { clearSession, getAccessToken } from "@/lib/auth-storage";

/*
 * İSG Takip: erişim Yetkilendirme'deki izinlerle (isg-tracking:view / :manage).
 * Backend: /api/isg-tracking (backend/src/routes/isg-tracking.routes.ts)
 * Tarihler "YYYY-MM-DD" metnidir. Durum kuralları backend'deki
 * utils/isg-tracking-dates.ts ile aynıdır.
 */

const BASE = "/isg-tracking";

/* --------------------------------- Türler --------------------------------- */

/** Periyodik kontrol bakım tipi değil; ayrı takip edilir (IsgPeriodicControl) */
export type IsgMaintenanceType = "MONTHLY" | "ANNUAL" | "BREAKDOWN";
export type IsgCalibrationResult = "PASSED" | "FAILED";

export const MAINTENANCE_TYPE_LABELS: Record<IsgMaintenanceType, string> = {
  MONTHLY: "Aylık bakım",
  ANNUAL: "Yıllık bakım",
  BREAKDOWN: "Arıza bakımı",
};

export const CALIBRATION_RESULT_LABELS: Record<IsgCalibrationResult, string> = {
  PASSED: "Uygun",
  FAILED: "Uygun değil",
};

export type IsgFileInfo = { fileName: string; mimeType: string; size: number };

export type IsgPerson = { id: number; fullName: string; isActive: boolean };

export type IsgTrainingType = {
  id: number;
  name: string;
  validityMonths: number | null;
  isActive: boolean;
  recordCount: number;
};

export type IsgTraining = {
  id: number;
  person: IsgPerson;
  trainingType: { id: number; name: string };
  trainingDate: string;
  validUntil: string | null;
  provider: string | null;
  note: string | null;
  certificate: IsgFileInfo | null;
  updatedAt: string;
};

export type IsgMaintenance = {
  id: number;
  machineId: number;
  type: IsgMaintenanceType;
  maintenanceDate: string;
  nextDate: string | null;
  performedBy: string | null;
  note: string | null;
  file: IsgFileInfo | null;
};

export type IsgCalibration = {
  id: number;
  machineId: number;
  calibrationDate: string;
  result: IsgCalibrationResult;
  nextDate: string | null;
  performedBy: string | null;
  certificateNo: string | null;
  note: string | null;
  file: IsgFileInfo | null;
};

/** Periyodik kontrol (yasal muayene) */
export type IsgPeriodicControl = {
  id: number;
  machineId: number;
  controlDate: string;
  result: IsgCalibrationResult;
  nextDate: string | null;
  performedBy: string | null;
  reportNo: string | null;
  note: string | null;
  file: IsgFileInfo | null;
};

/** Sigorta poliçesi; her yenilemede yeni kayıt */
export type IsgInsurancePolicy = {
  id: number;
  machineId: number;
  insurer: string;
  policyNo: string | null;
  startDate: string;
  endDate: string;
  note: string | null;
  file: IsgFileInfo | null;
};

export type IsgMachine = {
  id: number;
  name: string;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  location: string | null;
  supplier: string | null;
  purchaseDate: string | null;
  warrantyMonths: number | null;
  warrantyEndDate: string | null;
  requiresCalibration: boolean;
  requiresPeriodicControl: boolean;
  note: string | null;
  contract: IsgFileInfo | null;
  isActive: boolean;
  /** Yeniden eskiye */
  maintenances: IsgMaintenance[];
  /** Yeniden eskiye */
  calibrations: IsgCalibration[];
  /** Yeniden eskiye */
  periodicControls: IsgPeriodicControl[];
  /** Başlangıcı yeniden eskiye; ilki geçerli poliçe */
  insurancePolicies: IsgInsurancePolicy[];
};

export type TrainingInput = {
  userId: number;
  trainingTypeId: number;
  trainingDate: string;
  validUntil: string | null;
  provider: string | null;
  note: string | null;
};

export type MachineInput = {
  name: string;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  location: string | null;
  supplier: string | null;
  purchaseDate: string | null;
  warrantyMonths: number | null;
  requiresCalibration: boolean;
  requiresPeriodicControl: boolean;
  note: string | null;
};

export type PeriodicControlInput = {
  controlDate: string;
  result: IsgCalibrationResult;
  nextDate: string | null;
  performedBy: string | null;
  reportNo: string | null;
  note: string | null;
};

export type InsuranceInput = {
  insurer: string;
  policyNo: string | null;
  startDate: string;
  endDate: string;
  note: string | null;
};

export type MaintenanceInput = {
  type: IsgMaintenanceType;
  maintenanceDate: string;
  nextDate: string | null;
  performedBy: string | null;
  note: string | null;
};

export type CalibrationInput = {
  calibrationDate: string;
  result: IsgCalibrationResult;
  nextDate: string | null;
  performedBy: string | null;
  certificateNo: string | null;
  note: string | null;
};

/** Dosya yüklenen kayıt türü (backend'deki :kind) */
export type IsgFileKind =
  | "trainings"
  | "machines"
  | "maintenances"
  | "calibrations"
  | "periodic-controls"
  | "insurances";
/** trainings: Personel Eğitimleri, maintenance: Bakım ve Kalibrasyon (makineler dahil) */
export type IsgExportSheet = "trainings" | "maintenance";

export const ISG_FILE_ACCEPT = ".pdf,.jpg,.jpeg,.png";
export const ISG_FILE_MAX_SIZE = 10 * 1024 * 1024;

/* --------------------------------- Tarihler -------------------------------- */

/** Bitişine bu kadar gün (ya da daha az) kalan kayıt "Yaklaşıyor" sayılır */
export const ISG_WARNING_DAYS = 30;

export type DueStatus = "NONE" | "OK" | "SOON" | "OVERDUE";

/** Bugün, yerel saatle "YYYY-MM-DD" */
export function todayString(): string {
  return new Date().toLocaleDateString("sv-SE");
}

/** Ay ekler; ayın son gününü aşarsa son güne çeker (31 Ocak + 1 ay = 28/29 Şubat) */
export function addMonths(value: string, months: number): string {
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  const index = month - 1 + months;
  const lastDay = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, index, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

/** Bugünden tarihe kalan gün (geçmişse eksi) */
export function daysUntil(value: string, today = todayString()): number {
  const to = Date.parse(`${value}T00:00:00Z`);
  const from = Date.parse(`${today}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

export function dueStatus(value: string | null, today = todayString()): DueStatus {
  if (!value) return "NONE";
  const days = daysUntil(value, today);
  if (days < 0) return "OVERDUE";
  if (days <= ISG_WARNING_DAYS) return "SOON";
  return "OK";
}

/** "12 gün kaldı", "5 gün geçti", "Bugün" */
export function dueHint(value: string | null, today = todayString()): string {
  if (!value) return "";
  const days = daysUntil(value, today);
  if (days === 0) return "Bugün doluyor";
  return days > 0 ? `${days} gün kaldı` : `${-days} gün geçti`;
}

/** Bakım tipine göre önerilen sonraki bakım: aylık +1 ay, yıllık +1 yıl */
export function suggestedNextMaintenance(type: IsgMaintenanceType, date: string): string | null {
  if (!date) return null;
  if (type === "MONTHLY") return addMonths(date, 1);
  if (type === "ANNUAL") return addMonths(date, 12);
  return null;
}

/** Son kaydı sonraki tarihi olan bakım: planlı bakımı arıza kaydı gizlemesin */
export function nextMaintenanceDate(machine: IsgMachine): string | null {
  return machine.maintenances.find((item) => item.nextDate)?.nextDate ?? null;
}

export type CheckState = { label: string; status: DueStatus; nextDate: string | null };

/**
 * Kalibrasyon ve periyodik kontrol durumu (son kayda göre): kayıt yoksa ve
 * gerekiyorsa "Yapılmadı", son sonuç uygun değilse "Uygun değil", değilse sonraki tarihe göre.
 */
function checkState(
  last: IsgCalibration | IsgPeriodicControl | undefined,
  required: boolean,
  today: string,
): CheckState {
  if (!last) {
    return required
      ? { label: "Yapılmadı", status: "OVERDUE", nextDate: null }
      : { label: "Gerekmiyor", status: "NONE", nextDate: null };
  }
  if (last.result === "FAILED") return { label: "Uygun değil", status: "OVERDUE", nextDate: last.nextDate };

  const status = dueStatus(last.nextDate, today);
  const label =
    status === "OVERDUE" ? "Süresi geçti" : status === "SOON" ? "Yaklaşıyor" : "Yapıldı";
  return { label, status, nextDate: last.nextDate };
}

export function calibrationState(machine: IsgMachine, today = todayString()): CheckState {
  return checkState(machine.calibrations[0], machine.requiresCalibration, today);
}

export function periodicControlState(machine: IsgMachine, today = todayString()): CheckState {
  return checkState(machine.periodicControls[0], machine.requiresPeriodicControl, today);
}

/** Geçerli poliçe: başlangıcı en yeni olan */
export function currentPolicy(machine: IsgMachine): IsgInsurancePolicy | null {
  return machine.insurancePolicies[0] ?? null;
}

/** Makinenin bütün durumları: tablo, filtreler ve üstteki kartlar bunu kullanır */
export type MachineStatuses = {
  warranty: DueStatus;
  insurance: DueStatus;
  /** Sonraki bakım tarihi (sonraki tarihi girilmiş son bakımdan) */
  nextMaintenance: string | null;
  maintenance: DueStatus;
  periodic: CheckState;
  calibration: CheckState;
};

export function machineStatuses(machine: IsgMachine, today = todayString()): MachineStatuses {
  const next = nextMaintenanceDate(machine);
  return {
    warranty: dueStatus(machine.warrantyEndDate, today),
    insurance: dueStatus(currentPolicy(machine)?.endDate ?? null, today),
    nextMaintenance: next,
    maintenance: dueStatus(next, today),
    periodic: periodicControlState(machine, today),
    calibration: calibrationState(machine, today),
  };
}

/** Süresi geçmiş ya da 30 gün içinde dolacak */
export function needsAttention(status: DueStatus): boolean {
  return status === "OVERDUE" || status === "SOON";
}

/** "36 ay" → "3 yıl", "18 ay" → "1 yıl 6 ay" */
export function monthsLabel(months: number | null): string {
  if (!months) return "Süresiz";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years && rest) return `${years} yıl ${rest} ay`;
  return years ? `${years} yıl` : `${rest} ay`;
}

/* ----------------------------------- API ---------------------------------- */

export async function fetchIsgPeople(): Promise<IsgPerson[]> {
  return (await apiFetch<{ people: IsgPerson[] }>(`${BASE}/people`)).people;
}

export async function fetchIsgTrainingTypes(): Promise<IsgTrainingType[]> {
  return (await apiFetch<{ trainingTypes: IsgTrainingType[] }>(`${BASE}/training-types`)).trainingTypes;
}

export async function createIsgTrainingType(input: {
  name: string;
  validityMonths: number | null;
}): Promise<IsgTrainingType> {
  const data = await apiFetch<{ trainingType: IsgTrainingType }>(`${BASE}/training-types`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.trainingType;
}

export async function updateIsgTrainingType(
  id: number,
  input: Partial<{ name: string; validityMonths: number | null; isActive: boolean }>,
): Promise<IsgTrainingType> {
  const data = await apiFetch<{ trainingType: IsgTrainingType }>(`${BASE}/training-types/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return data.trainingType;
}

export async function fetchIsgTrainings(): Promise<IsgTraining[]> {
  return (await apiFetch<{ trainings: IsgTraining[] }>(`${BASE}/trainings`)).trainings;
}

export async function createIsgTraining(input: TrainingInput): Promise<IsgTraining> {
  const data = await apiFetch<{ training: IsgTraining }>(`${BASE}/trainings`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.training;
}

export async function updateIsgTraining(id: number, input: TrainingInput): Promise<IsgTraining> {
  const data = await apiFetch<{ training: IsgTraining }>(`${BASE}/trainings/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return data.training;
}

export async function deleteIsgTraining(id: number): Promise<void> {
  await apiFetch<null>(`${BASE}/trainings/${id}`, { method: "DELETE" });
}

export async function fetchIsgMachines(): Promise<IsgMachine[]> {
  return (await apiFetch<{ machines: IsgMachine[] }>(`${BASE}/machines`)).machines;
}

export async function createIsgMachine(input: MachineInput): Promise<IsgMachine> {
  const data = await apiFetch<{ machine: IsgMachine }>(`${BASE}/machines`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.machine;
}

export async function updateIsgMachine(
  id: number,
  input: Partial<MachineInput> & { isActive?: boolean },
): Promise<IsgMachine> {
  const data = await apiFetch<{ machine: IsgMachine }>(`${BASE}/machines/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return data.machine;
}

export async function createIsgMaintenance(machineId: number, input: MaintenanceInput): Promise<IsgMaintenance> {
  const data = await apiFetch<{ maintenance: IsgMaintenance }>(`${BASE}/machines/${machineId}/maintenances`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.maintenance;
}

export async function updateIsgMaintenance(id: number, input: MaintenanceInput): Promise<IsgMaintenance> {
  const data = await apiFetch<{ maintenance: IsgMaintenance }>(`${BASE}/maintenances/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return data.maintenance;
}

export async function deleteIsgMaintenance(id: number): Promise<void> {
  await apiFetch<null>(`${BASE}/maintenances/${id}`, { method: "DELETE" });
}

export async function createIsgCalibration(machineId: number, input: CalibrationInput): Promise<IsgCalibration> {
  const data = await apiFetch<{ calibration: IsgCalibration }>(`${BASE}/machines/${machineId}/calibrations`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.calibration;
}

export async function updateIsgCalibration(id: number, input: CalibrationInput): Promise<IsgCalibration> {
  const data = await apiFetch<{ calibration: IsgCalibration }>(`${BASE}/calibrations/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return data.calibration;
}

export async function createIsgPeriodicControl(
  machineId: number,
  input: PeriodicControlInput,
): Promise<IsgPeriodicControl> {
  const data = await apiFetch<{ periodicControl: IsgPeriodicControl }>(
    `${BASE}/machines/${machineId}/periodic-controls`,
    { method: "POST", body: JSON.stringify(input) },
  );
  return data.periodicControl;
}

export async function updateIsgPeriodicControl(
  id: number,
  input: PeriodicControlInput,
): Promise<IsgPeriodicControl> {
  const data = await apiFetch<{ periodicControl: IsgPeriodicControl }>(`${BASE}/periodic-controls/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return data.periodicControl;
}

export async function deleteIsgPeriodicControl(id: number): Promise<void> {
  await apiFetch<null>(`${BASE}/periodic-controls/${id}`, { method: "DELETE" });
}

export async function createIsgInsurance(machineId: number, input: InsuranceInput): Promise<IsgInsurancePolicy> {
  const data = await apiFetch<{ insurance: IsgInsurancePolicy }>(`${BASE}/machines/${machineId}/insurances`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.insurance;
}

export async function updateIsgInsurance(id: number, input: InsuranceInput): Promise<IsgInsurancePolicy> {
  const data = await apiFetch<{ insurance: IsgInsurancePolicy }>(`${BASE}/insurances/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return data.insurance;
}

export async function deleteIsgInsurance(id: number): Promise<void> {
  await apiFetch<null>(`${BASE}/insurances/${id}`, { method: "DELETE" });
}

export async function deleteIsgCalibration(id: number): Promise<void> {
  await apiFetch<null>(`${BASE}/calibrations/${id}`, { method: "DELETE" });
}

export async function uploadIsgFile(kind: IsgFileKind, id: number, file: File): Promise<void> {
  const form = new FormData();
  form.append("file", file);
  await apiFetch<null>(`${BASE}/files/${kind}/${id}`, { method: "POST", body: form });
}

/** Giriş Bearer token ile yapıldığı için dosyalar blob olarak alınır */
async function fetchBlob(path: string, failMessage: string): Promise<Blob> {
  let response: Response;
  try {
    const token = getAccessToken();
    response = await fetch(`${API_URL}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.", 0, "NETWORK_ERROR");
  }

  if (response.status === 401) {
    clearSession();
    window.location.replace("/login");
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(data?.message ?? failMessage, response.status, data?.code);
  }
  return response.blob();
}

function saveBlob(blob: Blob, fileName: string, openInTab: boolean): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  if (openInTab) {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  } else {
    link.download = fileName;
  }
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** PDF ve görseller yeni sekmede açılır */
export async function openIsgFile(kind: IsgFileKind, id: number, fileName: string): Promise<void> {
  const blob = await fetchBlob(`${BASE}/files/${kind}/${id}`, "Dosya açılamadı.");
  saveBlob(blob, fileName, blob.type === "application/pdf" || blob.type.startsWith("image/"));
}

const EXPORT_FILE_NAMES: Record<IsgExportSheet, string> = {
  trainings: "isg-personel-egitimleri",
  maintenance: "isg-bakim-kalibrasyon",
};

export async function downloadIsgExcel(sheet: IsgExportSheet): Promise<void> {
  const blob = await fetchBlob(`${BASE}/export?sheet=${sheet}`, "Excel indirilemedi.");
  saveBlob(blob, `${EXPORT_FILE_NAMES[sheet]}-${todayString()}.xlsx`, false);
}
