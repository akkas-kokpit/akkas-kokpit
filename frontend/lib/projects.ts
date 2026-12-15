import { apiFetch } from "@/lib/api";

/* ---------- Türler (backend: src/types/project.ts) ---------- */

export type ProjectStatus = "ACTIVE" | "ARCHIVED";
export type ProjectMemberRole = "MANAGER" | "MEMBER";
export type TaskStatus = "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE" | "CANCELLED";
export type TaskPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

export type ProjectPerson = {
  id: number;
  firstName: string;
  lastName: string;
  /** Unvan · şirket (kişi kartından) */
  subtitle: string | null;
  /** Dahili numara */
  extension: string | null;
};

type SmallPerson = { id: number; firstName: string; lastName: string };

export type ProjectLabel = { id: number; name: string; color: LabelColor };

export type ProjectListItem = {
  id: number;
  key: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  myRole: ProjectMemberRole | null;
  memberCount: number;
  openTaskCount: number;
  doneTaskCount: number;
  myOpenTaskCount: number;
  createdAt: string;
  updatedAt: string;
};

export type ProjectList = {
  projects: ProjectListItem[];
  canCreate: boolean;
  canAdmin: boolean;
};

export type ProjectMember = ProjectPerson & {
  role: ProjectMemberRole;
  /** Tek tek eklendi mi? (false: yalnızca ekip üzerinden) */
  direct: boolean;
  teams: string[];
};

export type ProjectTeam = { id: number; name: string; memberCount: number };

export type ProjectDetail = Omit<ProjectListItem, "memberCount"> & {
  createdBy: SmallPerson;
  members: ProjectMember[];
  teams: ProjectTeam[];
  labels: ProjectLabel[];
  permissions: { canManage: boolean; canWork: boolean };
};

export type TaskListItem = {
  id: number;
  projectId: number;
  code: string;
  title: string;
  /** Üst görev (alt görevse) */
  parent: { id: number; code: string } | null;
  /** Doğrudan alt görev sayısı ve kapananları (tamamlanan + iptal) */
  subtaskCount: number;
  subtaskDoneCount: number;
  status: TaskStatus;
  priority: TaskPriority;
  assignee: ProjectPerson | null;
  reporter: ProjectPerson;
  /** Başlangıç tarihi: "2026-12-10" (isteğe bağlı) */
  startDate: string | null;
  /** "2026-12-15" */
  dueDate: string | null;
  isOverdue: boolean;
  position: number;
  labels: ProjectLabel[];
  commentCount: number;
  attachmentCount: number;
  completedAt: string | null;
  lastActivityAt: string;
  createdAt: string;
  hasUnseen: boolean;
};

export type MyTaskItem = TaskListItem & {
  project: { id: number; key: string; name: string };
};

export type TaskEventType =
  | "CREATED"
  | "TITLE_CHANGED"
  | "DESCRIPTION_CHANGED"
  | "STATUS_CHANGED"
  | "ASSIGNED"
  | "PRIORITY_CHANGED"
  | "DUE_DATE_CHANGED"
  | "START_DATE_CHANGED"
  | "LABELS_CHANGED"
  | "SUBTASK_ADDED"
  | "ATTACHMENT_ADDED"
  | "ATTACHMENT_REMOVED";

export type TaskAttachment = {
  id: number;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedBy: SmallPerson;
  createdAt: string;
  url: string;
  canDelete: boolean;
};

export type TaskComment = {
  id: number;
  author: SmallPerson;
  body: string;
  createdAt: string;
  canDelete: boolean;
};

export type TaskEvent = {
  id: number;
  type: TaskEventType;
  actor: SmallPerson | null;
  fromValue: string | null;
  toValue: string | null;
  createdAt: string;
};

export type TaskDetail = TaskListItem & {
  description: string;
  /** Üst görev zinciri: en üstten doğrudan üst göreve */
  ancestors: { id: number; code: string; title: string }[];
  /** Doğrudan alt görevler */
  subtasks: TaskListItem[];
  /** Silinirse onunla silinecek alt görev sayısı (bütün seviyeler) */
  descendantCount: number;
  project: { id: number; key: string; name: string; status: ProjectStatus };
  attachments: TaskAttachment[];
  comments: TaskComment[];
  events: TaskEvent[];
  permissions: { canEdit: boolean; canDelete: boolean };
};

export type ProjectOptions = { people: ProjectPerson[]; teams: ProjectTeam[] };

export type CreateProjectInput = {
  key: string;
  name: string;
  description: string;
  memberIds: number[];
  teamIds: number[];
};

export type CreateTaskInput = {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: number | null;
  startDate: string | null;
  dueDate: string | null;
  labelIds: number[];
  /** Alt görev açılıyorsa üst görev */
  parentId: number | null;
};

export type UpdateTaskInput = Partial<
  Pick<CreateTaskInput, "title" | "description" | "priority" | "assigneeId" | "startDate" | "dueDate" | "labelIds">
>;

/* ---------- Etiketler ve renkler ---------- */

export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,9}$/;
export const PROJECT_NAME_MAX = 120;
export const PROJECT_DESCRIPTION_MAX = 2000;
export const TASK_TITLE_MAX = 200;
export const TASK_DESCRIPTION_MAX = 10000;
export const TASK_COMMENT_MAX = 5000;
export const LABEL_NAME_MAX = 30;
export const TASK_ATTACHMENT_MAX = 10;
export const TASK_FILE_MAX_BYTES = 10 * 1024 * 1024;

/** Panodaki sütun sırası */
export const TASK_STATUSES: { value: TaskStatus; label: string }[] = [
  { value: "TODO", label: "Yapılacak" },
  { value: "IN_PROGRESS", label: "Devam ediyor" },
  { value: "IN_REVIEW", label: "İncelemede" },
  { value: "DONE", label: "Tamamlandı" },
  { value: "CANCELLED", label: "İptal" },
];

export const TASK_STATUS_LABELS = Object.fromEntries(
  TASK_STATUSES.map((item) => [item.value, item.label]),
) as Record<TaskStatus, string>;

export const TASK_STATUS_STYLES: Record<TaskStatus, { badge: string; dot: string }> = {
  TODO: { badge: "bg-secondary text-secondary-foreground", dot: "bg-slate-400" },
  IN_PROGRESS: { badge: "bg-amber-500/15 text-amber-800 dark:text-amber-200", dot: "bg-amber-500" },
  IN_REVIEW: { badge: "bg-violet-500/15 text-violet-800 dark:text-violet-200", dot: "bg-violet-500" },
  DONE: { badge: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200", dot: "bg-emerald-500" },
  CANCELLED: { badge: "bg-secondary text-muted-foreground line-through", dot: "bg-muted-foreground" },
};

export const TASK_PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: "LOW", label: "Düşük" },
  { value: "NORMAL", label: "Normal" },
  { value: "HIGH", label: "Yüksek" },
  { value: "URGENT", label: "Acil" },
];

export const TASK_PRIORITY_LABELS = Object.fromEntries(
  TASK_PRIORITIES.map((item) => [item.value, item.label]),
) as Record<TaskPriority, string>;

export const TASK_PRIORITY_STYLES: Record<TaskPriority, string> = {
  LOW: "text-muted-foreground",
  NORMAL: "text-sky-700 dark:text-sky-300",
  HIGH: "text-orange-700 dark:text-orange-300",
  URGENT: "text-red-700 dark:text-red-300",
};

/** Etiket paleti (backend LABEL_COLORS ile aynı) */
export const LABEL_COLORS = ["slate", "sky", "emerald", "amber", "red", "violet", "pink", "teal"] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

export const LABEL_STYLES: Record<LabelColor, { chip: string; swatch: string }> = {
  slate: { chip: "bg-slate-500/15 text-slate-700 dark:text-slate-300", swatch: "bg-slate-500" },
  sky: { chip: "bg-sky-500/15 text-sky-800 dark:text-sky-200", swatch: "bg-sky-500" },
  emerald: { chip: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200", swatch: "bg-emerald-500" },
  amber: { chip: "bg-amber-500/15 text-amber-800 dark:text-amber-200", swatch: "bg-amber-500" },
  red: { chip: "bg-red-500/15 text-red-800 dark:text-red-200", swatch: "bg-red-500" },
  violet: { chip: "bg-violet-500/15 text-violet-800 dark:text-violet-200", swatch: "bg-violet-500" },
  pink: { chip: "bg-pink-500/15 text-pink-800 dark:text-pink-200", swatch: "bg-pink-500" },
  teal: { chip: "bg-teal-500/15 text-teal-800 dark:text-teal-200", swatch: "bg-teal-500" },
};

export const ROLE_LABELS: Record<ProjectMemberRole, string> = {
  MANAGER: "Yönetici",
  MEMBER: "Üye",
};

export function isOpenTask(status: TaskStatus): boolean {
  return status === "TODO" || status === "IN_PROGRESS" || status === "IN_REVIEW";
}

/** Proje adından kod önerisi: "Web Sitesi" → "WS", "Muhasebe" → "MUH" */
export function suggestProjectKey(name: string): string {
  const ascii = name
    .toLocaleUpperCase("tr-TR")
    .replace(/Ç/g, "C")
    .replace(/Ğ/g, "G")
    .replace(/İ/g, "I")
    .replace(/Ö/g, "O")
    .replace(/Ş/g, "S")
    .replace(/Ü/g, "U")
    .replace(/[^A-Z0-9 ]/g, " ")
    .trim();
  const words = ascii.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const key =
    words.length === 1 ? words[0]!.slice(0, 3) : words.map((word) => word[0]).join("").slice(0, 6);
  return /^[A-Z]/.test(key) ? key : `P${key}`.slice(0, 10);
}

/* ---------- Biçimlendirme ---------- */

const dayFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
});

const dayWithYearFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** "2026-12-15" → "15 Ara" (bu yıl) ya da "15 Ara 2027" */
export function formatDueDate(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  const thisYear = todayIstanbul().slice(0, 4);
  return value.startsWith(thisYear) ? dayFormatter.format(date) : dayWithYearFormatter.format(date);
}

/** İstanbul saatine göre bugün: "2026-12-02" */
export function todayIstanbul(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
}

export type DueTone = "overdue" | "today" | "soon" | "normal" | "closed";

/** Son tarihin rengi: geçti, bugün, 3 gün içinde, normal */
export function dueTone(task: Pick<TaskListItem, "status" | "dueDate">): DueTone {
  if (!task.dueDate) return "normal";
  if (!isOpenTask(task.status)) return "closed";
  const today = todayIstanbul();
  if (task.dueDate < today) return "overdue";
  if (task.dueDate === today) return "today";
  const days = (Date.parse(task.dueDate) - Date.parse(today)) / 86_400_000;
  return days <= 3 ? "soon" : "normal";
}

export const DUE_TONE_STYLES: Record<DueTone, string> = {
  overdue: "bg-red-500/10 text-red-700 dark:text-red-300",
  today: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  soon: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  normal: "bg-secondary text-muted-foreground",
  closed: "bg-secondary text-muted-foreground",
};

/* ---------- Olaylar (menü rozeti ve listeler yenilensin) ---------- */

export const PROJECTS_CHANGED_EVENT = "projects:changed";

export function notifyProjectsChanged(): void {
  window.dispatchEvent(new Event(PROJECTS_CHANGED_EVENT));
}

/* ---------- API: projeler ---------- */

export function fetchProjects(): Promise<ProjectList> {
  return apiFetch<ProjectList>("/projects");
}

export function fetchProjectOptions(): Promise<ProjectOptions> {
  return apiFetch<ProjectOptions>("/projects/options");
}

export async function fetchProject(id: number): Promise<ProjectDetail> {
  const data = await apiFetch<{ project: ProjectDetail }>(`/projects/${id}`);
  return data.project;
}

async function projectCall(path: string, method: string, body?: unknown): Promise<ProjectDetail> {
  const data = await apiFetch<{ project: ProjectDetail }>(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  notifyProjectsChanged();
  return data.project;
}

export function createProject(input: CreateProjectInput) {
  return projectCall("/projects", "POST", input);
}

export function updateProject(id: number, input: { name?: string; description?: string }) {
  return projectCall(`/projects/${id}`, "PATCH", input);
}

export function setProjectArchived(id: number, archived: boolean) {
  return projectCall(`/projects/${id}/archive`, "POST", { archived });
}

export function addProjectMember(id: number, userId: number, role: ProjectMemberRole = "MEMBER") {
  return projectCall(`/projects/${id}/members`, "POST", { userId, role });
}

export function updateProjectMember(id: number, userId: number, role: ProjectMemberRole) {
  return projectCall(`/projects/${id}/members/${userId}`, "PATCH", { role });
}

export function removeProjectMember(id: number, userId: number) {
  return projectCall(`/projects/${id}/members/${userId}`, "DELETE");
}

export function addProjectTeam(id: number, teamId: number) {
  return projectCall(`/projects/${id}/teams`, "POST", { teamId });
}

export function removeProjectTeam(id: number, teamId: number) {
  return projectCall(`/projects/${id}/teams/${teamId}`, "DELETE");
}

export function createProjectLabel(id: number, name: string, color: LabelColor) {
  return projectCall(`/projects/${id}/labels`, "POST", { name, color });
}

export function updateProjectLabel(labelId: number, name: string, color: LabelColor) {
  return projectCall(`/projects/labels/${labelId}`, "PATCH", { name, color });
}

export function deleteProjectLabel(labelId: number) {
  return projectCall(`/projects/labels/${labelId}`, "DELETE");
}

/* ---------- API: görevler ---------- */

export async function fetchProjectTasks(projectId: number): Promise<TaskListItem[]> {
  const data = await apiFetch<{ tasks: TaskListItem[] }>(`/projects/${projectId}/tasks`);
  return data.tasks;
}

export async function fetchMyTasks(): Promise<MyTaskItem[]> {
  const data = await apiFetch<{ tasks: MyTaskItem[] }>("/projects/my-tasks");
  return data.tasks;
}

/** Menü rozeti: bana atanmış ya da açtığım açık görevlerde görmediğim hareketler */
export async function fetchProjectBadgeCount(): Promise<number> {
  const data = await apiFetch<{ unseen: number; assignedOpen: number }>("/projects/summary");
  return data.unseen;
}

/** Görevi açmak onu "görüldü" yapar */
export async function fetchTask(taskId: number): Promise<TaskDetail> {
  const data = await apiFetch<{ task: TaskDetail }>(`/projects/tasks/${taskId}`);
  notifyProjectsChanged();
  return data.task;
}

async function taskCall(path: string, method: string, body?: unknown): Promise<TaskDetail> {
  const data = await apiFetch<{ task: TaskDetail }>(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  notifyProjectsChanged();
  return data.task;
}

export function createTask(projectId: number, input: CreateTaskInput) {
  return taskCall(`/projects/${projectId}/tasks`, "POST", input);
}

export function updateTask(taskId: number, input: UpdateTaskInput) {
  return taskCall(`/projects/tasks/${taskId}`, "PATCH", input);
}

/** Panoda taşıma: yeni sütun ve hangi görevin altına bırakıldığı (null: en üste) */
export function moveTask(taskId: number, status: TaskStatus, afterTaskId: number | null) {
  return taskCall(`/projects/tasks/${taskId}/move`, "POST", { status, afterTaskId });
}

export async function deleteTask(taskId: number): Promise<void> {
  await apiFetch<null>(`/projects/tasks/${taskId}`, { method: "DELETE" });
  notifyProjectsChanged();
}

export function addTaskComment(taskId: number, body: string) {
  return taskCall(`/projects/tasks/${taskId}/comments`, "POST", { body });
}

export function deleteTaskComment(commentId: number) {
  return taskCall(`/projects/comments/${commentId}`, "DELETE");
}

export async function uploadTaskAttachment(taskId: number, file: File): Promise<TaskDetail> {
  const form = new FormData();
  form.append("file", file);
  const data = await apiFetch<{ task: TaskDetail }>(`/projects/tasks/${taskId}/attachments`, {
    method: "POST",
    body: form,
  });
  notifyProjectsChanged();
  return data.task;
}

export function deleteTaskAttachment(attachmentId: number) {
  return taskCall(`/projects/attachments/${attachmentId}`, "DELETE");
}

/* ---------- Proje raporu ---------- */

export type ReportTask = {
  id: number;
  projectId: number;
  code: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  isOverdue: boolean;
  completedOn: string | null;
};

export type ReportCounts = {
  open: number;
  todo: number;
  inProgress: number;
  inReview: number;
  overdue: number;
  completed: number;
  completedOnTime: number;
  completedWithDue: number;
  dueInMonth: number;
};

export type ProjectReport = {
  month: string;
  today: string;
  filters: {
    projects: { id: number; key: string; name: string }[];
    teams: { id: number; name: string }[];
    people: ProjectPerson[];
  };
  summary: ReportCounts & { unassignedOpen: number };
  people: (ReportCounts & { person: ProjectPerson; days: Record<string, ReportTask[]> })[];
  projects: (ReportCounts & {
    id: number;
    key: string;
    name: string;
    progress: number;
    lastActivityAt: string | null;
  })[];
};

export type ProjectReportFilter = {
  /** "2026-12" */
  month: string;
  projectId?: number;
  teamId?: number;
  userId?: number;
};

export function fetchProjectReport(filter: ProjectReportFilter): Promise<ProjectReport> {
  const params = new URLSearchParams({ month: filter.month });
  if (filter.projectId) params.set("projectId", String(filter.projectId));
  if (filter.teamId) params.set("teamId", String(filter.teamId));
  if (filter.userId) params.set("userId", String(filter.userId));
  return apiFetch<ProjectReport>(`/projects/report?${params.toString()}`);
}

/** Zamanında tamamlanma oranı (son tarihi olan tamamlananlar içinde); hesaplanamıyorsa null */
export function onTimeRate(counts: Pick<ReportCounts, "completedOnTime" | "completedWithDue">): number | null {
  return counts.completedWithDue === 0 ? null : Math.round((counts.completedOnTime / counts.completedWithDue) * 100);
}
