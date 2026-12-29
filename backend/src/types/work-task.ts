import type { TaskEventType, TaskPriority, TaskStatus } from "../generated/prisma/client.js";
import type { ProjectPerson } from "./project.js";

/** Görev Yönetimi'nde kişi (Proje Yönetimi ile aynı biçim) */
export type WorkTaskPerson = ProjectPerson;

type SmallPerson = { id: number; firstName: string; lastName: string };

/** Görevin ilişkili olduğu proje (isteğe bağlı) */
export type WorkTaskProject = { id: number; key: string; name: string };

/** Görev listesindeki satır */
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
  /** "2026-12-15" */
  dueDate: string | null;
  /** Açık ve son tarihi geçti */
  isOverdue: boolean;
  commentCount: number;
  attachmentCount: number;
  completedAt: string | null;
  /** Tamamlandı ya da İptal olduğu an */
  closedAt: string | null;
  lastActivityAt: string;
  createdAt: string;
  /** Kişinin görmediği bir hareket var mı (atanan ve atayan için) */
  hasUnseen: boolean;
};

/**
 * Görevlerim ekranı:
 * - assigned: bana atananlar
 * - created: benim atadıklarım (görev atayabilenler için)
 */
export type WorkTasksResponse = {
  assigned: WorkTaskListItem[];
  created: WorkTaskListItem[];
  /** Görev atayabilir mi (ekip yöneticisi ya da "Bütün görevleri yönet") */
  canAssign: boolean;
};

/** Görevlerim → Tüm görevler */
export type WorkTaskAllResponse = {
  /** all: herkesin görevleri; team: yönettiği ekiplerin görevleri */
  scope: "all" | "team";
  tasks: WorkTaskListItem[];
  /** Ekip süzgeci için: ekipler ve üyeleri */
  teams: { id: number; name: string; memberIds: number[] }[];
};

/** Görev atanabilecek kişiler: kişi + hangi ekipten */
export type WorkTaskAssigneeOption = WorkTaskPerson & { teams: string[] };

export type WorkTaskOptionsResponse = {
  assignees: WorkTaskAssigneeOption[];
  /** Görevle ilişkilendirilebilecek aktif projeler */
  projects: WorkTaskProject[];
};

export type WorkTaskAttachmentItem = {
  id: number;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedBy: SmallPerson;
  createdAt: string;
  url: string;
  canDelete: boolean;
};

export type WorkTaskCommentItem = {
  id: number;
  author: SmallPerson;
  body: string;
  createdAt: string;
  canDelete: boolean;
};

export type WorkTaskEventItem = {
  id: number;
  type: TaskEventType;
  actor: SmallPerson | null;
  fromValue: string | null;
  toValue: string | null;
  createdAt: string;
};

export type WorkTaskDetail = WorkTaskListItem & {
  description: string;
  comments: WorkTaskCommentItem[];
  attachments: WorkTaskAttachmentItem[];
  events: WorkTaskEventItem[];
  /** Başlık, açıklama, kişi, son tarih ve öncelik değiştirilebilir mi (atayan taraf) */
  canEdit: boolean;
  /** Durum değiştirebilir, yorum ve dosya ekleyebilir mi */
  canWork: boolean;
  canDelete: boolean;
};

/* ---------------- Görev Dashboard (kişi panosu) ---------------- */

/** Panodaki kart */
export type WorkTaskBoardTask = {
  id: number;
  code: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: number;
  createdBy: SmallPerson;
  project: WorkTaskProject | null;
  request: WorkTaskRequestLink | null;
  dueDate: string | null;
  isOverdue: boolean;
  createdAt: string;
  closedAt: string | null;
  commentCount: number;
  attachmentCount: number;
  /** Kişi bu kartı sürükleyip başkasına aktarabilir mi */
  canMove: boolean;
};

export type WorkTaskBoardCounts = {
  open: number;
  todo: number;
  inProgress: number;
  inReview: number;
  overdue: number;
  /** Seçilen ayda tamamlanan / iptal edilen */
  done: number;
  cancelled: number;
};

/** Panodaki sütun: bir kişi */
export type WorkTaskBoardColumn = {
  person: WorkTaskPerson;
  teams: string[];
  /** Bu kişiye görev aktarılabilir mi (izleyenin kapsamında mı) */
  canReceive: boolean;
  counts: WorkTaskBoardCounts;
  /** Açık görevler + seçilen ayda kapananlar */
  tasks: WorkTaskBoardTask[];
};

export type WorkTaskBoard = {
  /** "2026-12": kapananlar bu aya göre */
  month: string;
  today: string;
  scope: "all" | "managed";
  teams: { id: number; name: string }[];
  summary: WorkTaskBoardCounts;
  columns: WorkTaskBoardColumn[];
};
