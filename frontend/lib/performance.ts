import { apiFetch } from "@/lib/api";

// Kurallar: backend/src/services/performance.service.ts

export type PeriodStatus = "OPEN" | "CLOSED" | "LOCKED";
export type ReviewType = "MANAGER" | "PEER" | "SELF";
/** Formun türü: kişi değerlendirmesi ya da departman puanlaması */
export type FormType = ReviewType | "DEPARTMENT";
export type ReviewStatus = "PENDING" | "SUBMITTED";

export type PeriodType = "WEEKLY" | "MONTHLY" | "QUARTERLY" | "HALF_YEARLY" | "YEARLY" | "CUSTOM";

export const PERIOD_TYPE_LABELS: Record<PeriodType, string> = {
  WEEKLY: "Haftalık",
  MONTHLY: "Aylık",
  QUARTERLY: "3 Aylık",
  HALF_YEARLY: "6 Aylık",
  YEARLY: "Yıllık",
  CUSTOM: "Özel tarih aralığı",
};

export const PERIOD_TYPE_HINTS: Record<PeriodType, string> = {
  WEEKLY: "Seçilen günün haftası (Pazartesi–Pazar)",
  MONTHLY: "Seçilen takvim ayı",
  QUARTERLY: "Seçilen günün çeyreği (Ocak–Mart, Nisan–Haziran…)",
  HALF_YEARLY: "Ocak–Haziran ya da Temmuz–Aralık",
  YEARLY: "Seçilen takvim yılı",
  CUSTOM: "Başlangıç ve bitiş elle seçilir (en fazla 366 gün)",
};

export type Period = {
  id: number;
  name: string;
  type: PeriodType;
  typeLabel: string;
  startDate: string;
  endDate: string;
  /** Aylık hedeflerin çarpanı (3 aylık = 3, haftalık ≈ 0,23) */
  monthFactor: number;
  status: PeriodStatus;
};

/** Dönemin kısa uzunluk açıklaması: "3 ay", "1 hafta", "20 gün" */
export function periodLength(period: Pick<Period, "type" | "startDate" | "endDate" | "monthFactor">) {
  if (period.type === "WEEKLY") return "1 hafta";
  if (period.type !== "CUSTOM") return `${period.monthFactor} ay`;
  const days =
    Math.round((Date.parse(period.endDate) - Date.parse(period.startDate)) / 86_400_000) + 1;
  return `${days} gün`;
}

export type PerformanceSettings = {
  kpiWeight: number;
  managerWeight: number;
  peerWeight: number;
  selfWeight: number;
  punctualityWeight: number;
  latePenaltyPerDay: number;
  visitTargetMonthly: number;
  offerTargetMonthly: number;
  /** Oturma dönemi uyarısı */
  trialMode: boolean;
  targetScore: number;
  selfReviewEnabled: boolean;
  peerMinCount: number;
  /** "Dönem aç"ta varsayılan dönem tipi */
  periodType: PeriodType;
};

type Progress = { total: number; submitted: number };

/** Gerçekleşen / beklenen; puan 0-100 */
export type WorkMetric = { actual: number; expected: number; score: number };

/**
 * İş hedefleri: günlük rapor (herkes), müşteri ziyareti ve teklif (yalnızca
 * o sayfaların izni olanlar). Uygulanmayan ölçü null.
 */
export type WorkScore = {
  score: number | null;
  reports: WorkMetric | null;
  visits: WorkMetric | null;
  offers: WorkMetric | null;
};

export type Scorecard = {
  userId: number;
  name: string;
  jobTitle: string | null;
  department: string | null;
  kpiScore: number | null;
  kpiFinalized: boolean;
  work: WorkScore | null;
  /** Kişisel KPI puanı; tanımlıysa İş hedefleri bileşeni budur */
  personalKpi: { score: number | null; measured: number; total: number } | null;
  /** Ortak KPI / yönetici KPI puanı */
  managerScore: number | null;
  /** MANAGER: yönetici formu gönderildi; SYSTEM: henüz sistem puanları */
  managerSource: "MANAGER" | "SYSTEM" | null;
  peerScore: number | null;
  peerCount: number;
  selfScore: number | null;
  /** Dakiklik: 100 − geç gün × kesinti; ÇSYS'ye tabi değilse null */
  punctualityScore: number | null;
  lateDays: number;
  lateMinutes: number;
  overall: number | null;
  progress: { manager: Progress; peer: Progress; self: Progress };
};

export type TrendPoint = {
  periodId: number;
  name: string;
  startDate: string;
  overall: number | null;
  managerScore: number | null;
  peerScore: number | null;
  kpiScore: number | null;
  punctualityScore: number | null;
};

export type ReviewTask = {
  id: number;
  type: ReviewType;
  status: ReviewStatus;
  submittedAt: string | null;
  employee: { id: number; name: string; department: string | null };
};

export type DepartmentRow = {
  name: string;
  people: number;
  scored: number;
  overall: number | null;
  managerScore: number | null;
  peerScore: number | null;
  kpiScore: number | null;
  punctualityScore: number | null;
  lateDays: number;
};

export type Dashboard = {
  periods: Period[];
  period: Period | null;
  settings: PerformanceSettings;
  flags: {
    canManage: boolean;
    canLock: boolean;
    canViewAll: boolean;
    isManager: boolean;
  };
  tasks: ReviewTask[];
  me: {
    userId: number;
    released: boolean;
    progress: Scorecard["progress"];
    /** Dönem sürerken de görünür */
    work: WorkScore | null;
    punctuality: { score: number | null; lateDays: number; lateMinutes: number };
    scorecard: Scorecard | null;
    trend: TrendPoint[];
  } | null;
  team: {
    scope: "ALL" | "TEAM";
    rows: Scorecard[];
    departments: DepartmentRow[];
    stats: {
      people: number;
      scored: number;
      average: number | null;
      reachedTarget: number;
      manager: Progress;
      peer: Progress;
      self: Progress;
    };
  } | null;
};

export type Competency = {
  id: number;
  name: string;
  description: string | null;
  /** Ortak KPI ağırlığı (%), yönetici ve öz değerlendirmede */
  weight?: number;
  /** Otomatik kaynak (AUTO_SOURCES); doluysa kriter sistemden puanlanır */
  systemHint?: string | null;
};

export type ReviewForm = {
  id: number;
  type: FormType;
  /** 100: her kriter 0-100 (ortak KPI'lar), 5: 1-5 */
  scoreScale: number;
  /** EMPLOYEE: ortak KPI'lar, LEADER: yönetici KPI'ları */
  criteriaSet?: string;
  /** Sistem puanları (otomatik kaynak → değer ve açıklama) */
  suggestions?: Record<string, { value: number | null; label: string }>;
  status: ReviewStatus;
  editable: boolean;
  period: Period;
  employee: {
    id: number;
    name: string;
    jobTitle: string | null;
    department: string | null;
  };
  competencies: Competency[];
  answers: { competencyId: number; score: number; autoScore?: number | null; comment: string | null }[];
  strengths: string | null;
  improvements: string | null;
  comment: string | null;
  averageScore: number | null;
  submittedAt: string | null;
};

export type SaveReviewInput = {
  answers: { competencyId: number; score: number; comment: string | null }[];
  strengths: string | null;
  improvements: string | null;
  comment: string | null;
  submit: boolean;
};

export type EmployeeDetail = {
  period: Period;
  settings: PerformanceSettings;
  person: Person;
  scorecard: Scorecard;
  peerVisible: boolean;
  /** Puanlar 0-100 */
  competencies: {
    competencyId: number;
    name: string;
    weight: number;
    /** Yönetici KPI'sı mı */
    leader: boolean;
    manager: number | null;
    peer: number | null;
    self: number | null;
    /** Otomatik kaynak; null: yalnızca yönetici puanlar */
    source: string | null;
    /** Sistem puanı ve açıklaması */
    system: { value: number | null; label: string } | null;
  }[];
  feedback: {
    type: ReviewType;
    author: string;
    strengths: string | null;
    improvements: string | null;
    comment: string | null;
    answerComments: { competency: string; score: number; comment: string }[];
    submittedAt: string | null;
  }[];
  requests: {
    id: number;
    type: ReviewType;
    status: ReviewStatus;
    reviewer: { id: number; name: string; department: string | null };
    submittedAt: string | null;
  }[];
  canManageRequests: boolean;
  punctuality: {
    score: number | null;
    checkedDays: number;
    lateDays: number;
    lateMinutes: number;
    days: { date: string; shiftStart: string; clockIn: string; minutes: number }[];
  } | null;
  kpi: {
    status: "DRAFT" | "FINALIZED";
    items: {
      code: string;
      name: string;
      target: number;
      actual: number | null;
      weight: number;
      score: number | null;
      isApplicable: boolean;
    }[];
  } | null;
  trend: TrendPoint[];
};

export type Person = {
  id: number;
  name: string;
  jobTitle: string | null;
  department: string | null;
};

export type CompetencyConfig = Competency & {
  weight: number;
  forLeader: boolean;
  forManager: boolean;
  forPeer: boolean;
  forSelf: boolean;
  forDepartment: boolean;
  sortOrder: number;
  isActive: boolean;
};

export type CompetencyInput = {
  name: string;
  description: string | null;
  forManager: boolean;
  forPeer: boolean;
  forSelf: boolean;
  forDepartment: boolean;
  forLeader: boolean;
  weight: number;
  /** Otomatik kaynak; null: yönetici puanlar */
  systemHint?: string | null;
  isActive?: boolean;
};

// ------------------------------------------------------------------
// API
// ------------------------------------------------------------------

export function fetchPerformanceDashboard(periodId?: number) {
  const query = periodId ? `?periodId=${periodId}` : "";
  return apiFetch<Dashboard>(`/performance/dashboard${query}`);
}

export async function fetchReviewForm(reviewId: number) {
  const result = await apiFetch<{ review: ReviewForm }>(
    `/performance/reviews/${reviewId}`,
  );
  return result.review;
}

export async function saveReviewForm(reviewId: number, input: SaveReviewInput) {
  const result = await apiFetch<{ review: ReviewForm }>(
    `/performance/reviews/${reviewId}`,
    { method: "PUT", body: JSON.stringify(input) },
  );
  return result.review;
}

export function fetchEmployeeDetail(periodId: number, employeeId: number) {
  return apiFetch<EmployeeDetail>(
    `/performance/periods/${periodId}/employees/${employeeId}`,
  );
}

export async function fetchPerformancePeople() {
  const result = await apiFetch<{ people: Person[] }>("/performance/people");
  return result.people;
}

export function requestPeerReviews(
  periodId: number,
  employeeId: number,
  reviewerIds: number[],
) {
  return apiFetch<{ created: number }>(
    `/performance/periods/${periodId}/peer-reviews`,
    { method: "POST", body: JSON.stringify({ employeeId, reviewerIds }) },
  );
}

export function deleteReview(reviewId: number) {
  return apiFetch<null>(`/performance/reviews/${reviewId}`, {
    method: "DELETE",
  });
}

export type CreatePeriodInput = {
  type: PeriodType;
  /** Dönemin içindeki herhangi bir gün (Özel tipte başlangıç), YYYY-AA-GG */
  startDate: string;
  /** Yalnızca Özel tipte */
  endDate?: string;
  /** Boşsa otomatik ad (ör. "2027 1. Çeyrek (Ocak–Mart)") */
  name?: string;
};

export async function createPeriod(input: CreatePeriodInput) {
  const result = await apiFetch<{ period: Period }>("/performance/periods", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return result.period;
}

export async function changePeriodStatus(periodId: number, status: PeriodStatus) {
  const result = await apiFetch<{ period: Period }>(
    `/performance/periods/${periodId}/status`,
    { method: "PATCH", body: JSON.stringify({ status }) },
  );
  return result.period;
}

export function generateReviews(periodId: number) {
  return apiFetch<{
    managerReviewsCreated: number;
    selfReviewsCreated: number;
    withoutManager: string[];
  }>(`/performance/periods/${periodId}/generate`, { method: "POST" });
}

export type AutoSource = { key: string; label: string; scope: "EMPLOYEE" | "LEADER" };

export function fetchPerformanceConfiguration() {
  return apiFetch<{
    settings: PerformanceSettings;
    competencies: CompetencyConfig[];
    autoSources: AutoSource[];
  }>("/performance/configuration");
}

export async function updatePerformanceSettings(input: PerformanceSettings) {
  const result = await apiFetch<{ settings: PerformanceSettings }>(
    "/performance/settings",
    { method: "PUT", body: JSON.stringify(input) },
  );
  return result.settings;
}

export function createCompetency(input: CompetencyInput) {
  return apiFetch<{ competency: CompetencyConfig }>("/performance/competencies", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateCompetency(id: number, input: Partial<CompetencyInput>) {
  return apiFetch<{ competency: CompetencyConfig }>(
    `/performance/competencies/${id}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
}

// ------------------------------------------------------------------
// Haftalık / aylık iş hareketleri
// ------------------------------------------------------------------

export type ActivityRange = "week" | "month";

export type ActivityBucket = {
  key: string;
  label: string;
  start: string;
  end: string;
  workedMinutes: number;
  reportDays: number;
  visits: number;
  offers: number;
};

export type Activity = {
  range: ActivityRange;
  today: string;
  currentKey: string;
  buckets: ActivityBucket[];
  totals: Record<"workedMinutes" | "reportDays" | "visits" | "offers", number>;
};

export function fetchActivity(range: ActivityRange, userId?: number) {
  const params = new URLSearchParams({ range });
  if (userId) params.set("userId", String(userId));
  return apiFetch<Activity>(`/performance/activity?${params}`);
}

// ------------------------------------------------------------------
// Departman puanlama
// ------------------------------------------------------------------

export type DepartmentToRate = {
  teamId: number;
  name: string;
  members: number;
  ratingId: number | null;
  status: ReviewStatus | null;
  submittedAt: string | null;
};

export function fetchDepartmentsToRate(periodId: number) {
  return apiFetch<{
    period: Period;
    ownDepartment: string | null;
    departments: DepartmentToRate[];
  }>(`/performance/periods/${periodId}/department-ratings`);
}

export async function startDepartmentRating(periodId: number, teamId: number) {
  const result = await apiFetch<{ ratingId: number }>(
    `/performance/periods/${periodId}/department-ratings`,
    { method: "POST", body: JSON.stringify({ teamId }) },
  );
  return result.ratingId;
}

export async function fetchDepartmentRatingForm(ratingId: number) {
  const result = await apiFetch<{ review: ReviewForm }>(
    `/performance/department-ratings/${ratingId}`,
  );
  return result.review;
}

export async function saveDepartmentRatingForm(ratingId: number, input: SaveReviewInput) {
  const result = await apiFetch<{ review: ReviewForm }>(
    `/performance/department-ratings/${ratingId}`,
    {
      method: "PUT",
      body: JSON.stringify({
        answers: input.answers,
        comment: input.comment,
        submit: input.submit,
      }),
    },
  );
  return result.review;
}

export type DepartmentResult = {
  teamId: number;
  name: string;
  isMine: boolean;
  count: number;
  visible: boolean;
  score: number | null;
  previousScore: number | null;
  change: number | null;
  /** 0-100 */
  competencies: { competencyId: number; name: string; average: number }[];
  comments: string[];
};

export function fetchDepartmentResults(periodId: number) {
  return apiFetch<{
    period: Period;
    previousPeriod: string | null;
    minCount: number;
    departments: DepartmentResult[];
  }>(`/performance/periods/${periodId}/department-results`);
}

// ------------------------------------------------------------------
// Departman KPI'ları
// ------------------------------------------------------------------

export type KpiSource =
  | "MANUAL"
  | "OFFER_COUNT"
  | "OFFER_CONVERSION"
  | "VISIT_COUNT"
  | "REPORT_RATE"
  | "TASK_DONE_COUNT"
  | "TASK_ON_TIME_RATE";
export type KpiDirection = "HIGHER_IS_BETTER" | "LOWER_IS_BETTER";

export const KPI_SOURCE_LABELS: Record<KpiSource, string> = {
  MANUAL: "Elle girilir",
  OFFER_COUNT: "Otomatik: teklif sayısı",
  OFFER_CONVERSION: "Otomatik: teklif dönüşüm oranı",
  VISIT_COUNT: "Otomatik: müşteri ziyareti",
  REPORT_RATE: "Otomatik: günlük rapor oranı",
  TASK_DONE_COUNT: "Otomatik: çözülen talep sayısı",
  TASK_ON_TIME_RATE: "Otomatik: talepleri termininde kapatma (%)",
};

export type DepartmentKpiRow = {
  id: number;
  name: string;
  description: string | null;
  unit: string;
  direction: KpiDirection;
  source: KpiSource;
  auto: boolean;
  weight: number;
  /** KPI'da tanımlı aylık hedef */
  monthlyTarget: number;
  /** Aylık hedef dönemin ay sayısıyla çarpılıyor mu */
  scaleTarget: boolean;
  /** Bu dönem için varsayılan hedef (gerekirse oranlanmış) */
  defaultTarget: number;
  target: number;
  actual: number | null;
  /** Gerçekleşme (0-100) */
  achievement: number | null;
  note: string | null;
  enteredBy: string | null;
  updatedAt: string | null;
};

export type DepartmentKpiTeam = {
  teamId: number;
  name: string;
  managerId: number;
  weightTotal: number;
  score: number | null;
  measured: number;
  isMine: boolean;
  canEdit: boolean;
  kpis: DepartmentKpiRow[];
};

export type KpiTemplate = {
  key: string;
  name: string;
  focus: string;
  items: { name: string; unit: string; weight: number; source: KpiSource }[];
};

export type DepartmentKpiInput = {
  name: string;
  description: string | null;
  unit: string;
  direction: KpiDirection;
  source: KpiSource;
  target: number;
  weight: number;
  /** Hedef dönemin uzunluğuyla çarpılsın mı (adet, tutar gibi birikenler) */
  scaleTarget?: boolean;
  isActive?: boolean;
};

export function fetchDepartmentKpis(periodId: number) {
  return apiFetch<{
    period: Period;
    canDefine: boolean;
    templates: KpiTemplate[];
    teams: DepartmentKpiTeam[];
  }>(`/performance/periods/${periodId}/department-kpis`);
}

export function applyKpiTemplate(teamId: number, key: string) {
  return apiFetch<null>(`/performance/teams/${teamId}/department-kpis/template`, {
    method: "POST",
    body: JSON.stringify({ key }),
  });
}

export function createDepartmentKpi(teamId: number, input: DepartmentKpiInput) {
  return apiFetch<{ id: number }>(`/performance/teams/${teamId}/department-kpis`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateDepartmentKpi(kpiId: number, input: Partial<DepartmentKpiInput>) {
  return apiFetch<null>(`/performance/department-kpis/${kpiId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function saveDepartmentKpiResult(
  kpiId: number,
  periodId: number,
  input: { actual?: number | null; target?: number | null; note?: string | null },
) {
  return apiFetch<null>(`/performance/department-kpis/${kpiId}/periods/${periodId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

// ------------------------------------------------------------------
// Kişisel gelişim hedefi
// ------------------------------------------------------------------

export type DevelopmentGoal = {
  id: number;
  title: string;
  description: string | null;
  employeeNote: string | null;
  score: number | null;
  managerComment: string | null;
  createdBy: string;
  updatedAt: string;
};

export function fetchGoals(periodId: number, userId?: number) {
  const query = userId ? `?userId=${userId}` : "";
  return apiFetch<{ canAdd: boolean; canScore: boolean; goals: DevelopmentGoal[] }>(
    `/performance/periods/${periodId}/goals${query}`,
  );
}

export function createGoal(
  periodId: number,
  input: { userId?: number; title: string; description: string | null },
) {
  return apiFetch<{ id: number }>(`/performance/periods/${periodId}/goals`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateGoal(
  goalId: number,
  input: Partial<Pick<DevelopmentGoal, "title" | "description" | "employeeNote" | "score" | "managerComment">>,
) {
  return apiFetch<null>(`/performance/goals/${goalId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteGoal(goalId: number) {
  return apiFetch<null>(`/performance/goals/${goalId}`, { method: "DELETE" });
}

// ------------------------------------------------------------------
// Etiketler ve puan bantları
// ------------------------------------------------------------------

export const REVIEW_TYPE_LABELS: Record<FormType, string> = {
  MANAGER: "Yönetici değerlendirmesi",
  PEER: "Departmanlar arası",
  SELF: "Öz değerlendirme",
  DEPARTMENT: "Departman puanlaması",
};

export const REVIEW_TYPE_SHORT: Record<ReviewType, string> = {
  MANAGER: "Yönetici",
  PEER: "Departmanlar arası",
  SELF: "Öz",
};

export const PERIOD_STATUS_LABELS: Record<PeriodStatus, string> = {
  OPEN: "Açık · Değerlendirme sürüyor",
  CLOSED: "Kapandı · Sonuçlar açık",
  LOCKED: "Kilitli",
};

export const SCORE_LABELS: Record<number, string> = {
  1: "Beklentinin çok altında",
  2: "Beklentinin altında",
  3: "Beklentiyi karşılıyor",
  4: "Beklentinin üstünde",
  5: "Beklentinin çok üstünde",
};

export type Band = {
  min: number;
  label: string;
  /** Skaladaki açıklama */
  meaning: string;
  chip: string;
  bar: string;
  stroke: string;
};

/** Performans değerlendirme skalası (Akkaş Group KPI önerisi) */
export const BANDS: Band[] = [
  {
    min: 90,
    label: "Mükemmel",
    meaning: "Hedeflerin üzerinde performans",
    chip: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
    bar: "bg-emerald-600",
    stroke: "stroke-emerald-600",
  },
  {
    min: 80,
    label: "Çok iyi",
    meaning: "Hedefler büyük ölçüde karşılandı",
    chip: "bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300",
    bar: "bg-teal-500",
    stroke: "stroke-teal-500",
  },
  {
    min: 70,
    label: "İyi",
    meaning: "Beklenen performans sağlandı",
    chip: "bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",
    bar: "bg-sky-500",
    stroke: "stroke-sky-500",
  },
  {
    min: 60,
    label: "Geliştirilmeli",
    meaning: "Bazı hedefler karşılanmadı",
    chip: "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
    bar: "bg-amber-500",
    stroke: "stroke-amber-500",
  },
  {
    min: 0,
    label: "Yetersiz",
    meaning: "Performans iyileştirme gerekiyor",
    chip: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300",
    bar: "bg-red-500",
    stroke: "stroke-red-500",
  },
];

export const bandOf = (score: number) =>
  BANDS.find((band) => score >= band.min) ?? BANDS[BANDS.length - 1];

export const formatScore = (value: number | null, digits = 1) =>
  value === null
    ? "—"
    : value.toLocaleString("tr-TR", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });

export const TR_MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

// ---------------------------------------------------------------------------
// Kişisel KPI'lar
// ---------------------------------------------------------------------------

export type PersonalKpiList = {
  period: Period;
  userId: number;
  canEdit: boolean;
  /** Ağırlıklı gerçekleşme (0-100) */
  score: number | null;
  measured: number;
  total: number;
  weightTotal: number;
  /** "Departmandan kopyala" için kişinin departmanları */
  departments: { id: number; name: string }[];
  kpis: DepartmentKpiRow[];
};

export function fetchPersonalKpis(periodId: number, employeeId: number) {
  return apiFetch<PersonalKpiList>(
    `/performance/periods/${periodId}/employees/${employeeId}/personal-kpis`,
  );
}

export function createPersonalKpi(employeeId: number, input: DepartmentKpiInput) {
  return apiFetch<{ id: number }>(`/performance/employees/${employeeId}/personal-kpis`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updatePersonalKpi(kpiId: number, input: Partial<DepartmentKpiInput>) {
  return apiFetch<null>(`/performance/personal-kpis/${kpiId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function copyDepartmentKpis(employeeId: number, teamId: number) {
  return apiFetch<{ copied: number; skipped: number }>(
    `/performance/employees/${employeeId}/personal-kpis/copy-department`,
    { method: "POST", body: JSON.stringify({ teamId }) },
  );
}

export function savePersonalKpiResult(
  kpiId: number,
  periodId: number,
  input: { actual?: number | null; target?: number | null; note?: string | null },
) {
  return apiFetch<null>(`/performance/personal-kpis/${kpiId}/periods/${periodId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}
