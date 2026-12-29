import { apiFetch } from "@/lib/api";
import type { ProjectPerson, TaskPriority, TaskStatus } from "@/lib/projects";

/*
 * Görev Yönetimi: projelerden bağımsız görevler (backend: src/types/work-task.ts).
 * Durum, öncelik, renkler ve tarih yardımcıları Proje Yönetimi ile ortaktır
 * (lib/projects.ts).
 */

export type WorkTaskPerson = ProjectPerson;

type SmallPerson = { id: number; firstName: string; lastName: string };

/** Görevin ilişkili olduğu proje (isteğe bağlı) */
export type WorkTaskProject = { id: number; key: string; name: string };

/** Görevin geldiği yazılım talebi: "TLP-2026-0147" */
export type WorkTaskRequestLink = { id: number; number: string };

export type WorkTaskListItem = {
  id: number;
  /** "G-12" */
  code: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee: WorkTaskPerson;
  createdBy: WorkTaskPerson;
  project: WorkTaskProject | null;
  /** Yazılım talebinden oluştuysa talep; kişi ve kapanış talepten yönetilir */
  request: WorkTaskRequestLink | null;
  dueDate: string | null;
  isOverdue: boolean;
  commentCount: number;
  attachmentCount: number;
  completedAt: string | null;
  /** Tamamlandı ya da İptal olduğu an */
  closedAt: string | null;
  lastActivityAt: string;
  createdAt: string;
  hasUnseen: boolean;
};

export type WorkTaskList = {
  /** Bana atananlar */
  assigned: WorkTaskListItem[];
  /** Benim atadıklarım */
  created: WorkTaskListItem[];
  canAssign: boolean;
};

export type WorkTaskAssigneeOption = WorkTaskPerson & { teams: string[] };

export type WorkTaskEventType =
  | "CREATED"
  | "TITLE_CHANGED"
  | "DESCRIPTION_CHANGED"
  | "STATUS_CHANGED"
  | "ASSIGNED"
  | "PRIORITY_CHANGED"
  | "DUE_DATE_CHANGED"
  | "ATTACHMENT_ADDED"
  | "ATTACHMENT_REMOVED";

export type WorkTaskDetail = WorkTaskListItem & {
  description: string;
  comments: { id: number; author: SmallPerson; body: string; createdAt: string; canDelete: boolean }[];
  attachments: {
    id: number;
    fileName: string;
    mimeType: string;
    size: number;
    uploadedBy: SmallPerson;
    createdAt: string;
    url: string;
    canDelete: boolean;
  }[];
  events: {
    id: number;
    type: WorkTaskEventType;
    actor: SmallPerson | null;
    fromValue: string | null;
    toValue: string | null;
    createdAt: string;
  }[];
  canEdit: boolean;
  canWork: boolean;
  canDelete: boolean;
};

export type CreateWorkTaskInput = {
  title: string;
  description: string;
  priority: TaskPriority;
  assigneeId: number;
  dueDate: string | null;
};

export type UpdateWorkTaskInput = Partial<CreateWorkTaskInput>;

/* ---------- Olay ---------- */

/** Görevler değişince menü rozeti ve açık listeler yenilenir */
export const WORK_TASKS_CHANGED_EVENT = "work-tasks:changed";

export function notifyWorkTasksChanged(): void {
  window.dispatchEvent(new Event(WORK_TASKS_CHANGED_EVENT));
}

/* ---------- API ---------- */

export function fetchWorkTasks(): Promise<WorkTaskList> {
  return apiFetch<WorkTaskList>("/work-tasks");
}

/** Görev atanabilecek kişiler ve görevle ilişkilendirilebilecek projeler */
export function fetchWorkTaskOptions(): Promise<{
  assignees: WorkTaskAssigneeOption[];
  projects: WorkTaskProject[];
}> {
  return apiFetch("/work-tasks/options");
}

export async function fetchWorkTaskAssignees(): Promise<WorkTaskAssigneeOption[]> {
  return (await fetchWorkTaskOptions()).assignees;
}

/** Menü rozeti: atanan ya da atayan olduğum açık görevlerde görmediğim hareketler */
export async function fetchWorkTaskBadgeCount(): Promise<number> {
  const data = await apiFetch<{ unseen: number; assignedOpen: number }>("/work-tasks/summary");
  return data.unseen;
}

/** Görevi açmak onu "görüldü" yapar */
export async function fetchWorkTask(taskId: number): Promise<WorkTaskDetail> {
  const data = await apiFetch<{ task: WorkTaskDetail }>(`/work-tasks/${taskId}`);
  notifyWorkTasksChanged();
  return data.task;
}

async function taskCall(path: string, method: string, body?: unknown): Promise<WorkTaskDetail> {
  const data = await apiFetch<{ task: WorkTaskDetail }>(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  notifyWorkTasksChanged();
  return data.task;
}

export function createWorkTask(input: CreateWorkTaskInput) {
  return taskCall("/work-tasks", "POST", input);
}

export function updateWorkTask(taskId: number, input: UpdateWorkTaskInput) {
  return taskCall(`/work-tasks/${taskId}`, "PATCH", input);
}

export function changeWorkTaskStatus(taskId: number, status: TaskStatus) {
  return taskCall(`/work-tasks/${taskId}/status`, "POST", { status });
}

export async function deleteWorkTask(taskId: number): Promise<void> {
  await apiFetch<null>(`/work-tasks/${taskId}`, { method: "DELETE" });
  notifyWorkTasksChanged();
}

export function addWorkTaskComment(taskId: number, body: string) {
  return taskCall(`/work-tasks/${taskId}/comments`, "POST", { body });
}

export function deleteWorkTaskComment(commentId: number) {
  return taskCall(`/work-tasks/comments/${commentId}`, "DELETE");
}

export async function uploadWorkTaskAttachment(taskId: number, file: File): Promise<WorkTaskDetail> {
  const form = new FormData();
  form.append("file", file);
  const data = await apiFetch<{ task: WorkTaskDetail }>(`/work-tasks/${taskId}/attachments`, {
    method: "POST",
    body: form,
  });
  notifyWorkTasksChanged();
  return data.task;
}

export function deleteWorkTaskAttachment(attachmentId: number) {
  return taskCall(`/work-tasks/attachments/${attachmentId}`, "DELETE");
}

/* ---------- Görevlerim → Tüm görevler ---------- */

export type WorkTaskAllList = {
  /** all: herkesin görevleri; team: yönettiği ekiplerin görevleri */
  scope: "all" | "team";
  tasks: WorkTaskListItem[];
  /** Ekip süzgeci için: ekipler ve üyeleri */
  teams: { id: number; name: string; memberIds: number[] }[];
};

/** Herkesin ("tüm görevler") ya da yönettiği ekiplerin ("ekibinin görevleri") görevleri */
export function fetchAllWorkTasks(): Promise<WorkTaskAllList> {
  return apiFetch<WorkTaskAllList>("/work-tasks/all");
}

/* ---------- Görev Dashboard (kişi panosu) ---------- */

export type WorkTaskBoardTask = {
  id: number;
  code: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: number;
  createdBy: SmallPerson;
  project: WorkTaskProject | null;
  /** Yazılım talebinden oluştuysa talep; kişi ve kapanış talepten yönetilir */
  request: WorkTaskRequestLink | null;
  dueDate: string | null;
  isOverdue: boolean;
  createdAt: string;
  closedAt: string | null;
  commentCount: number;
  attachmentCount: number;
  canMove: boolean;
};

export type WorkTaskBoardCounts = {
  open: number;
  todo: number;
  inProgress: number;
  inReview: number;
  overdue: number;
  done: number;
  cancelled: number;
};

export type WorkTaskBoardColumn = {
  person: WorkTaskPerson;
  teams: string[];
  canReceive: boolean;
  counts: WorkTaskBoardCounts;
  tasks: WorkTaskBoardTask[];
};

export type WorkTaskBoard = {
  month: string;
  today: string;
  scope: "all" | "managed";
  teams: { id: number; name: string }[];
  summary: WorkTaskBoardCounts;
  columns: WorkTaskBoardColumn[];
};

export function fetchWorkTaskBoard(filter: { month: string; teamId?: number }): Promise<WorkTaskBoard> {
  const params = new URLSearchParams({ month: filter.month });
  if (filter.teamId) params.set("teamId", String(filter.teamId));
  return apiFetch<WorkTaskBoard>(`/work-tasks/report?${params.toString()}`);
}

/** Adresler */
export const WORK_TASKS_PATH = "/gorev-yonetimi/gorevlerim";
export const WORK_TASK_REPORTS_PATH = "/gorev-yonetimi/gorev-raporlari";
export function workTaskPath(id: number): string {
  return `${WORK_TASKS_PATH}/${id}`;
}
