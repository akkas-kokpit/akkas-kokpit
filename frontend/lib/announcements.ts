import { API_URL, apiFetch } from "@/lib/api";

/* ---------- Tipler (backend: services/announcement.service.ts) ---------- */

export type AnnouncementPriority = "INFO" | "IMPORTANT";

/** draft: taslak · scheduled: ileri tarihli · active: yayında · expired: süresi doldu */
export type AnnouncementStatus = "draft" | "scheduled" | "active" | "expired";

/** Dosyanın süreli bağlantısı: path API adresine eklenir (fileUrl) */
export type AnnouncementFile = {
  fileName: string;
  size: number;
  path: string;
  /** PDF ve görsel tarayıcıda açılır; diğerleri indirilir */
  inline: boolean;
};

export type AnnouncementAttachment = AnnouncementFile & { id: number };

export type Announcement = {
  id: number;
  title: string;
  /** Sade biçim: boş satır paragraf, "- " madde, **kalın** */
  body: string;
  priority: AnnouncementPriority;
  isPublished: boolean;
  publishAt: string;
  expiresAt: string | null;
  status: AnnouncementStatus;
  /** Metnin üstündeki görsel */
  image: AnnouncementFile | null;
  attachments: AnnouncementAttachment[];
  createdByName: string | null;
  updatedAt: string;
  /** Bu kişinin "Okudum" dediği an; okumadıysa null */
  readAt: string | null;
};

export type AnnouncementAdmin = Announcement & {
  /** Okuyan aktif kişi sayısı */
  readCount: number;
};

export type AnnouncementInput = {
  title: string;
  body: string;
  priority: AnnouncementPriority;
  isPublished: boolean;
  /** ISO; boşsa hemen */
  publishAt?: string;
  expiresAt: string | null;
};

export type AnnouncementReader = {
  userId: number;
  fullName: string;
  email: string;
  company: string | null;
  jobTitle: string | null;
  readAt: string | null;
};

export const PRIORITY_LABELS: Record<AnnouncementPriority, string> = {
  INFO: "Bilgi",
  IMPORTANT: "Önemli",
};

export const STATUS_LABELS: Record<AnnouncementStatus, string> = {
  draft: "Taslak",
  scheduled: "Yayın bekliyor",
  active: "Yayında",
  expired: "Süresi doldu",
};

/** Okunma durumu değişince (Okudum, duyuru açıldı) menü rozeti ve zil yenilenir */
export const ANNOUNCEMENTS_CHANGED_EVENT = "kokpit:announcement-read";

/* ---------- Herkes ---------- */

/** Menü rozeti, zil ve ana sayfa: yayındaki okunmamış duyuru sayısı */
export async function fetchUnreadAnnouncementCount(): Promise<number> {
  return (await fetchUnreadAnnouncements()).length;
}

/** Açılır pencere: okunmamış, şu an yayında olan duyurular */
export async function fetchUnreadAnnouncements(): Promise<Announcement[]> {
  const result = await apiFetch<{ announcements: Announcement[] }>("/announcements/unread", {
    cache: "no-store",
  });
  return result.announcements;
}

/** Duyurular sayfası: yayına girmiş bütün duyurular */
export async function fetchAnnouncements(): Promise<Announcement[]> {
  const result = await apiFetch<{ announcements: Announcement[] }>("/announcements", {
    cache: "no-store",
  });
  return result.announcements;
}

export async function markAnnouncementRead(id: number): Promise<void> {
  await apiFetch<null>(`/announcements/${id}/read`, { method: "POST" });
}

/* ---------- Duyuru Yönetimi (yetki: announcements:manage) ---------- */

export async function fetchAllAnnouncements(): Promise<{
  announcements: AnnouncementAdmin[];
  activeUserCount: number;
}> {
  return apiFetch("/announcements/manage", { cache: "no-store" });
}

export async function createAnnouncement(input: AnnouncementInput): Promise<Announcement> {
  const result = await apiFetch<{ announcement: Announcement }>("/announcements", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return result.announcement;
}

export async function updateAnnouncement(
  id: number,
  input: Partial<AnnouncementInput>,
): Promise<Announcement> {
  const result = await apiFetch<{ announcement: Announcement }>(`/announcements/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return result.announcement;
}

export async function deleteAnnouncement(id: number): Promise<void> {
  await apiFetch<null>(`/announcements/${id}`, { method: "DELETE" });
}

export async function fetchAnnouncementReaders(id: number): Promise<AnnouncementReader[]> {
  const result = await apiFetch<{ rows: AnnouncementReader[] }>(`/announcements/${id}/readers`, {
    cache: "no-store",
  });
  return result.rows;
}

/* ---------- Görsel ve ekler (backend ile aynı sınırlar) ---------- */

export const ANNOUNCEMENT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const ANNOUNCEMENT_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const ANNOUNCEMENT_MAX_ATTACHMENTS = 5;

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp"];
const FILE_EXTENSIONS = [...IMAGE_EXTENSIONS, "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx"];

export const ANNOUNCEMENT_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp";
export const ANNOUNCEMENT_FILE_ACCEPT = FILE_EXTENSIONS.map((ext) => `.${ext}`).join(",");

export function fileExtension(fileName: string): string {
  const match = /\.([a-z0-9]{1,10})$/i.exec(fileName);
  return match ? match[1].toLowerCase() : "";
}

/** Yüklemeden önce kontrol; uygunsa null, değilse hata mesajı */
export function checkAnnouncementFile(file: File, kind: "image" | "attachment"): string | null {
  const ext = fileExtension(file.name);
  if (kind === "image") {
    if (!IMAGE_EXTENSIONS.includes(ext)) return `${file.name}: görsel PNG, JPG ya da WebP olmalı.`;
    if (file.size > ANNOUNCEMENT_IMAGE_MAX_BYTES) return `${file.name}: görsel 5 MB'tan büyük olamaz.`;
    return null;
  }
  if (!FILE_EXTENSIONS.includes(ext)) {
    return `${file.name}: ek PDF, Word, Excel, PowerPoint ya da görsel olmalı.`;
  }
  if (file.size > ANNOUNCEMENT_FILE_MAX_BYTES) return `${file.name}: ek 20 MB'tan büyük olamaz.`;
  return null;
}

/** Bağlantının tam adresi; download: tarayıcıda açmak yerine indirir */
export function fileUrl(file: AnnouncementFile, download = false): string {
  return `${API_URL}${file.path}${download ? "?indir=1" : ""}`;
}

function formData(file: File): FormData {
  const data = new FormData();
  data.append("file", file);
  return data;
}

export async function uploadAnnouncementImage(id: number, file: File): Promise<Announcement> {
  const result = await apiFetch<{ announcement: Announcement }>(`/announcements/${id}/image`, {
    method: "POST",
    body: formData(file),
  });
  return result.announcement;
}

export async function deleteAnnouncementImage(id: number): Promise<void> {
  await apiFetch(`/announcements/${id}/image`, { method: "DELETE" });
}

export async function uploadAnnouncementAttachment(id: number, file: File): Promise<Announcement> {
  const result = await apiFetch<{ announcement: Announcement }>(`/announcements/${id}/attachments`, {
    method: "POST",
    body: formData(file),
  });
  return result.announcement;
}

export async function deleteAnnouncementAttachment(id: number, attachmentId: number): Promise<void> {
  await apiFetch(`/announcements/${id}/attachments/${attachmentId}`, { method: "DELETE" });
}

/* ---------- Biçim ---------- */

/** "1,2 MB", "340 KB" */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("tr-TR")} KB`;
}

/** "08.12.2026 14:30" */
export function formatAnnouncementDate(iso: string): string {
  return new Date(iso).toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** <input type="datetime-local"> değeri (yerel saat) ↔ ISO */
export function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
