import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { clearSession, getAccessToken } from "@/lib/auth-storage";

/* ---------- Türler (backend: src/types/request.ts) ---------- */

export type RequestStatus = "NEW" | "IN_PROGRESS" | "DONE" | "REJECTED" | "CANCELLED";

export type RequestPriority = "LOW" | "NORMAL" | "HIGH";

/** all: görebildiklerimin hepsi · mine: açtıklarım · assigned: bana gelenler */
export type RequestView = "all" | "mine" | "assigned";

export type RequestPerson = {
  id: number;
  firstName: string;
  lastName: string;
  /** Unvan · şirket (kişi kartından) */
  subtitle: string | null;
  /** Dahili numara */
  extension: string | null;
};

export type RequestListItem = {
  id: number;
  number: string;
  title: string;
  excerpt: string;
  priority: RequestPriority;
  status: RequestStatus;
  requester: RequestPerson;
  assignee: RequestPerson | null;
  dueAt: string;
  createdAt: string;
  closedAt: string | null;
  lastActivityAt: string;
  isOverdue: boolean;
  attachmentCount: number;
  commentCount: number;
  /** Talebi en son açtığımdan sonra başkalarının yazdığı yanıtlar */
  unreadReplies: number;
  isFollowing: boolean;
};

export type RequestList = {
  requests: RequestListItem[];
  counts: Record<RequestView, number>;
  canManage: boolean;
};

type SmallPerson = { id: number; firstName: string; lastName: string };

export type RequestAttachment = {
  id: number;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedBy: SmallPerson;
  createdAt: string;
  url: string;
  canDelete: boolean;
};

export type RequestComment = {
  id: number;
  author: SmallPerson;
  body: string;
  isInternal: boolean;
  createdAt: string;
};

export type RequestEventType =
  | "CREATED"
  | "STATUS_CHANGED"
  | "ASSIGNED"
  | "PRIORITY_CHANGED"
  | "FOLLOWER_ADDED"
  | "FOLLOWER_REMOVED"
  | "ATTACHMENT_ADDED"
  | "ATTACHMENT_REMOVED";

export type RequestEvent = {
  id: number;
  type: RequestEventType;
  actor: SmallPerson | null;
  fromValue: string | null;
  toValue: string | null;
  createdAt: string;
};

export type RequestDetail = RequestListItem & {
  description: string;
  followers: RequestPerson[];
  attachments: RequestAttachment[];
  comments: RequestComment[];
  events: RequestEvent[];
  permissions: {
    canWork: boolean;
    /** İç notları görür ve yazar (talep eden, kendisine yönlendirilse de görmez) */
    canInternal: boolean;
    canManage: boolean;
    canCancel: boolean;
    canComment: boolean;
    isRequester: boolean;
  };
};

export type CreateRequestInput = {
  title: string;
  description: string;
  priority: RequestPriority;
  /** Talebi kimin karşılayacağı; null: "Bilmiyorum" (yöneticilere düşer) */
  assigneeId: number | null;
};

/* ---------- Etiketler ve renkler ---------- */

export const REQUEST_STATUSES: { value: RequestStatus; label: string }[] = [
  { value: "NEW", label: "Yeni" },
  { value: "IN_PROGRESS", label: "İşlemde" },
  { value: "DONE", label: "Çözüldü" },
  { value: "REJECTED", label: "Reddedildi" },
  { value: "CANCELLED", label: "Geri çekildi" },
];

export const REQUEST_STATUS_LABELS = Object.fromEntries(
  REQUEST_STATUSES.map((item) => [item.value, item.label]),
) as Record<RequestStatus, string>;

export const REQUEST_STATUS_STYLES: Record<RequestStatus, { badge: string; dot: string }> = {
  NEW: { badge: "bg-sky-500/15 text-sky-800 dark:text-sky-200", dot: "bg-sky-500" },
  IN_PROGRESS: { badge: "bg-amber-500/15 text-amber-800 dark:text-amber-200", dot: "bg-amber-500" },
  DONE: { badge: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200", dot: "bg-emerald-500" },
  REJECTED: { badge: "bg-destructive/10 text-destructive", dot: "bg-destructive" },
  CANCELLED: { badge: "bg-secondary text-muted-foreground", dot: "bg-muted-foreground" },
};

export const REQUEST_PRIORITIES: {
  value: RequestPriority;
  label: string;
  hint: string;
  days: number;
}[] = [
  { value: "LOW", label: "Düşük", hint: "Olsa iyi olur", days: 7 },
  { value: "NORMAL", label: "Normal", hint: "İşimi etkiliyor", days: 3 },
  { value: "HIGH", label: "Yüksek", hint: "İşimi durduruyor", days: 1 },
];

export const REQUEST_PRIORITY_LABELS: Record<RequestPriority, string> = {
  LOW: "Düşük",
  NORMAL: "Normal",
  HIGH: "Yüksek",
};

export const REQUEST_TITLE_MAX = 120;
export const REQUEST_BODY_MAX = 5000;
export const REQUEST_ATTACHMENT_MAX = 10;
export const REQUEST_FILE_MAX_BYTES = 10 * 1024 * 1024;

export function isOpenStatus(status: RequestStatus): boolean {
  return status === "NEW" || status === "IN_PROGRESS";
}

/* ---------- Biçimlendirme ---------- */

export function personName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`;
}

export function initialsOf(person: { firstName: string; lastName: string }): string {
  return `${person.firstName.charAt(0)}${person.lastName.charAt(0)}`.toLocaleUpperCase("tr-TR");
}

const dateTimeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const dateFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export function formatDateTime(value: string): string {
  return dateTimeFormatter.format(new Date(value));
}

export function formatDate(value: string): string {
  return dateFormatter.format(new Date(value));
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`;
}

/** "3 saat önce", "dün", "12.11.2026" */
export function formatRelative(value: string, now = Date.now()): string {
  const diff = now - new Date(value).getTime();
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return "az önce";
  if (minutes < 60) return `${minutes} dk önce`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} saat önce`;
  const days = Math.round(hours / 24);
  if (days === 1) return "dün";
  if (days < 7) return `${days} gün önce`;
  return formatDate(value);
}

export type DueInfo = {
  /** "2 gün gecikti", "5 saat kaldı", "3 gün kaldı", "Kapandı" */
  label: string;
  tone: "overdue" | "soon" | "normal" | "closed";
};

/** Hedef tarihe göre kalan / geçen süre */
export function dueInfo(item: Pick<RequestListItem, "status" | "dueAt" | "isOverdue">, now = Date.now()): DueInfo {
  if (!isOpenStatus(item.status)) return { label: "Kapandı", tone: "closed" };

  const diff = new Date(item.dueAt).getTime() - now;
  const hours = Math.abs(diff) / 3_600_000;

  if (diff < 0) {
    return {
      label: hours < 24 ? `${Math.max(1, Math.round(hours))} saat gecikti` : `${Math.round(hours / 24)} gün gecikti`,
      tone: "overdue",
    };
  }
  if (hours < 24) {
    return { label: `${Math.max(1, Math.round(hours))} saat kaldı`, tone: "soon" };
  }
  return { label: `${Math.round(hours / 24)} gün kaldı`, tone: "normal" };
}

export const DUE_TONE_STYLES: Record<DueInfo["tone"], string> = {
  overdue: "text-red-700 dark:text-red-300 font-semibold",
  soon: "text-amber-700 dark:text-amber-300 font-semibold",
  normal: "text-muted-foreground",
  closed: "text-muted-foreground",
};

/* ---------- Olaylar (menü rozeti ve listeler yenilensin) ---------- */

export const REQUESTS_CHANGED_EVENT = "requests:changed";

export function notifyRequestsChanged(): void {
  window.dispatchEvent(new Event(REQUESTS_CHANGED_EVENT));
}

/** Talep açıldı (yanıtlar okundu): yalnızca menü rozeti ve zil yenilenir */
export const REQUEST_SEEN_EVENT = "requests:seen";

/* ---------- API ---------- */

export function fetchRequests(view: RequestView): Promise<RequestList> {
  return apiFetch<RequestList>(`/requests?view=${view}`);
}

export async function fetchRequest(id: number): Promise<RequestDetail> {
  const data = await apiFetch<{ request: RequestDetail }>(`/requests/${id}`);
  // Açılınca yanıtlar okunmuş sayılır: rozet ve zil güncellensin
  window.dispatchEvent(new Event(REQUEST_SEEN_EVENT));
  return data.request;
}

export async function fetchRequestPeople(): Promise<RequestPerson[]> {
  const data = await apiFetch<{ people: RequestPerson[] }>("/requests/people");
  return data.people;
}

/**
 * Menü rozeti: bana atanmış açık talepler + (yöneticiye) atanmamış yeni
 * talepler + ilgili olduğum taleplerdeki okunmamış yanıtlar
 */
export async function fetchRequestBadgeCount(): Promise<number> {
  const data = await apiFetch<{ assignedOpen: number; unassignedNew: number; newReplies: number }>(
    "/requests/summary",
    { cache: "no-store" },
  );
  return data.assignedOpen + data.unassignedNew + (data.newReplies ?? 0);
}

export type RequestUnreadReply = {
  requestId: number;
  number: string;
  title: string;
  count: number;
  lastAuthor: string | null;
  preview: string;
  lastAt: string | null;
};

/** Okunmamış yanıtı olan talepler (zil, Bildirimler sayfası) */
export async function fetchUnreadRequestReplies(): Promise<RequestUnreadReply[]> {
  const data = await apiFetch<{ replies: RequestUnreadReply[] }>("/requests/unread-replies", {
    cache: "no-store",
  });
  return data.replies;
}

export async function createRequest(input: CreateRequestInput): Promise<RequestDetail> {
  const data = await apiFetch<{ request: RequestDetail }>("/requests", {
    method: "POST",
    body: JSON.stringify(input),
  });
  notifyRequestsChanged();
  return data.request;
}

async function post(path: string, body: unknown): Promise<RequestDetail> {
  const data = await apiFetch<{ request: RequestDetail }>(path, {
    method: "POST",
    body: JSON.stringify(body),
  });
  notifyRequestsChanged();
  return data.request;
}

export function addRequestComment(id: number, body: string, internal: boolean) {
  return post(`/requests/${id}/comments`, { body, internal });
}

export function changeRequestStatus(id: number, status: RequestStatus, note?: string) {
  return post(`/requests/${id}/status`, { status, note: note || undefined });
}

/** Atama / devretme; not yazılırsa talebin yazışmasına eklenir */
export function assignRequest(id: number, assigneeId: number | null, note?: string) {
  return post(`/requests/${id}/assign`, { assigneeId, note: note || undefined });
}

export function changeRequestPriority(id: number, priority: RequestPriority) {
  return post(`/requests/${id}/priority`, { priority });
}

export async function uploadRequestAttachment(id: number, file: File): Promise<RequestDetail> {
  const form = new FormData();
  form.append("file", file);
  const data = await apiFetch<{ request: RequestDetail }>(`/requests/${id}/attachments`, {
    method: "POST",
    body: form,
  });
  return data.request;
}

export async function deleteRequestAttachment(attachmentId: number): Promise<RequestDetail> {
  const data = await apiFetch<{ request: RequestDetail }>(
    `/requests/attachments/${attachmentId}`,
    { method: "DELETE" },
  );
  return data.request;
}

/** Excel: görünümdeki talepler (yalnızca "Talepleri yönet" yetkisi olanlar) */
export async function downloadRequestsExcel(view: RequestView): Promise<void> {
  const query = `view=${view}`;
  const token = getAccessToken();
  let response: Response;

  try {
    response = await fetch(`${API_URL}/requests/export?${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new ApiError(
      "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.",
      0,
      "NETWORK_ERROR",
    );
  }

  if (response.status === 401) {
    clearSession();
    window.location.replace("/login");
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(data?.message ?? "Excel indirilemedi.", response.status, data?.code);
  }

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(
    new Date(),
  );
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `talepler-${today}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
