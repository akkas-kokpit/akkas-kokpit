import type {
  ProjectMemberRole,
  ProjectStatus,
  TaskEventType,
  TaskPriority,
  TaskStatus,
} from "../generated/prisma/client.js";

export type ProjectPerson = {
  id: number;
  firstName: string;
  lastName: string;
  /** Unvan ve şirket ("Uzman · Akkaş Danışmanlık"); kişi kartı yoksa null */
  subtitle: string | null;
  /** Dahili numara */
  extension: string | null;
};

type SmallPerson = { id: number; firstName: string; lastName: string };

export type ProjectLabelItem = { id: number; name: string; color: string };

/** Proje listesindeki satır */
export type ProjectListItem = {
  id: number;
  key: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  /** Kişinin bu projedeki rolü; tüm projeleri yöneten (projects:admin) üye değilse null */
  myRole: ProjectMemberRole | null;
  memberCount: number;
  openTaskCount: number;
  doneTaskCount: number;
  /** Bana atanmış açık görevler */
  myOpenTaskCount: number;
  createdAt: string;
  updatedAt: string;
};

export type ProjectListResponse = {
  projects: ProjectListItem[];
  /** Yeni proje açabilir mi? (projects:create) */
  canCreate: boolean;
  /** Bütün projeleri görür mü? (projects:admin ya da projects:report) */
  canAdmin: boolean;
};

/** Proje üyesi: tek tek eklenen ya da ekip üzerinden gelen */
export type ProjectMemberItem = ProjectPerson & {
  role: ProjectMemberRole;
  /** Tek tek eklendi mi? (false: yalnızca ekip üzerinden geliyor) */
  direct: boolean;
  /** Hangi ekiplerden geliyor */
  teams: string[];
};

export type ProjectTeamItem = { id: number; name: string; memberCount: number };

export type ProjectDetail = Omit<ProjectListItem, "memberCount"> & {
  createdBy: SmallPerson;
  members: ProjectMemberItem[];
  teams: ProjectTeamItem[];
  labels: ProjectLabelItem[];
  permissions: {
    /** Proje adını, üyeleri, ekipleri ve etiketleri düzenler; arşivler */
    canManage: boolean;
    /** Görev açar, düzenler, yorum yazar (proje arşivde değilse) */
    canWork: boolean;
  };
};

/** Pano ve listedeki görev */
export type TaskListItem = {
  id: number;
  projectId: number;
  /** "WEB-12" */
  code: string;
  title: string;
  /** Üst görev (alt görevse): "↳ WEB-12" */
  parent: { id: number; code: string } | null;
  /** Doğrudan alt görev sayısı ve bunların tamamlananları */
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
  /** Açık ve son tarihi geçti */
  isOverdue: boolean;
  position: number;
  labels: ProjectLabelItem[];
  commentCount: number;
  attachmentCount: number;
  completedAt: string | null;
  lastActivityAt: string;
  createdAt: string;
  /** Kişinin görmediği bir hareket var mı (yalnızca atanan / açan kişi için) */
  hasUnseen: boolean;
};

export type ProjectTasksResponse = { tasks: TaskListItem[] };

/** Görevlerim: proje bilgisiyle birlikte */
export type MyTaskItem = TaskListItem & {
  project: { id: number; key: string; name: string };
};

export type MyTasksResponse = { tasks: MyTaskItem[] };

export type TaskAttachmentItem = {
  id: number;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedBy: SmallPerson;
  createdAt: string;
  url: string;
  canDelete: boolean;
};

export type TaskCommentItem = {
  id: number;
  author: SmallPerson;
  body: string;
  createdAt: string;
  canDelete: boolean;
};

export type TaskEventItem = {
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
  /** Görev silinirse onunla silinecek alt görev sayısı (bütün seviyeler) */
  descendantCount: number;
  project: { id: number; key: string; name: string; status: ProjectStatus };
  attachments: TaskAttachmentItem[];
  comments: TaskCommentItem[];
  events: TaskEventItem[];
  permissions: {
    /** Düzenler, durumunu değiştirir, yorum ve dosya ekler */
    canEdit: boolean;
    /** Görevi siler: açan kişi ya da proje yöneticisi */
    canDelete: boolean;
  };
};

/** Proje oluşturma / üye ekleme seçenekleri */
export type ProjectOptionsResponse = {
  people: ProjectPerson[];
  teams: ProjectTeamItem[];
};

export type ProjectSummary = {
  /** İlgilenmem gereken görevler: bana atanmış ya da açtığım açık görevlerde görmediğim hareket */
  unseen: number;
  /** Bana atanmış açık görevler */
  assignedOpen: number;
};

/* ---------------- Proje raporu ---------------- */

export type ReportTask = {
  id: number;
  projectId: number;
  code: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  isOverdue: boolean;
  /** Tamamlandığı gün (İstanbul): "2026-12-10" */
  completedOn: string | null;
};

export type ReportCounts = {
  open: number;
  todo: number;
  inProgress: number;
  inReview: number;
  /** Açık ve son tarihi geçmiş */
  overdue: number;
  /** Seçilen ayda tamamlanan */
  completed: number;
  /** Seçilen ayda tamamlananlardan son tarihinde ya da önce bitenler */
  completedOnTime: number;
  /** Seçilen ayda tamamlananlardan son tarihi olanlar (oranın paydası) */
  completedWithDue: number;
  /** Seçilen ayda son tarihi olan görevler */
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
  people: (ReportCounts & {
    person: ProjectPerson;
    /** Ayın günlerine göre son tarihi o gün olan görevler: "2026-12-10" → görevler */
    days: Record<string, ReportTask[]>;
  })[];
  projects: (ReportCounts & {
    id: number;
    key: string;
    name: string;
    /** Kapanan / toplam (iptaller hariç), yüzde */
    progress: number;
    lastActivityAt: string | null;
  })[];
};
