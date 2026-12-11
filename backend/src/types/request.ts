import type {
  RequestEventType,
  RequestPriority,
  RequestStatus,
} from "../generated/prisma/client.js";

export type RequestPerson = {
  id: number;
  firstName: string;
  lastName: string;
  /** Unvan ve şirket ("Uzman · Akkaş Danışmanlık"); kişi kartı yoksa null */
  subtitle: string | null;
  /** Dahili numara */
  extension: string | null;
};

/**
 * all: kişinin görebildiği hepsi (yöneticide tüm talepler)
 * mine: açtığı talepler
 * assigned: şu an kendisinde olan talepler
 */
export type RequestView = "all" | "mine" | "assigned";

/** Listedeki satır */
export type RequestListItem = {
  id: number;
  number: string;
  title: string;
  /** Açıklamanın ilk satırı (liste için kısaltılmış) */
  excerpt: string;
  priority: RequestPriority;
  status: RequestStatus;
  requester: RequestPerson;
  assignee: RequestPerson | null;
  dueAt: string;
  createdAt: string;
  closedAt: string | null;
  lastActivityAt: string;
  /** Açık ve hedef zaman geçti */
  isOverdue: boolean;
  attachmentCount: number;
  /** Kişinin görebildiği yanıt sayısı (iç notlar talep edene sayılmaz) */
  commentCount: number;
  isFollowing: boolean;
  /** Kişinin talebi en son açtığından sonra başkalarının yazdığı yanıtlar */
  unreadReplies: number;
};

export type RequestListResponse = {
  requests: RequestListItem[];
  /** Sekmelerdeki sayılar */
  counts: Record<RequestView, number>;
  /** Tüm talepleri görüp yönetebilir mi? (requests:manage) */
  canManage: boolean;
};

export type RequestAttachmentItem = {
  id: number;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedBy: { id: number; firstName: string; lastName: string };
  createdAt: string;
  url: string;
  canDelete: boolean;
};

export type RequestCommentItem = {
  id: number;
  author: { id: number; firstName: string; lastName: string };
  body: string;
  isInternal: boolean;
  createdAt: string;
};

export type RequestEventItem = {
  id: number;
  type: RequestEventType;
  actor: { id: number; firstName: string; lastName: string } | null;
  fromValue: string | null;
  toValue: string | null;
  createdAt: string;
};

export type RequestDetail = RequestListItem & {
  description: string;
  followers: RequestPerson[];
  attachments: RequestAttachmentItem[];
  comments: RequestCommentItem[];
  events: RequestEventItem[];
  /** Ekranda hangi düğmelerin görüneceği */
  permissions: {
    /** Durumu değiştir, iç not yaz, devret (atanan kişi ya da yönetici) */
    canWork: boolean;
    /** İç notları görür ve yazar (talep eden, kendisine yönlendirilse de görmez) */
    canInternal: boolean;
    /** Tüm talepleri yönetir: herkese atar, hedef süreleri görür (requests:manage) */
    canManage: boolean;
    /** Talep eden: açıkken geri çekebilir */
    canCancel: boolean;
    /** Yanıt yazabilir ve dosya ekleyebilir */
    canComment: boolean;
    isRequester: boolean;
  };
};

export type RequestPeopleResponse = { people: RequestPerson[] };

export type RequestSummary = {
  /** Bana atanmış açık talepler */
  assignedOpen: number;
  /** Atanmamış yeni talepler (yalnızca yöneticiye; diğerlerine 0) */
  unassignedNew: number;
  /** Kişinin ilgili olduğu taleplerdeki okunmamış yanıt sayısı */
  newReplies: number;
};

/** Zil ve Bildirimler: okunmamış yanıtı olan talepler */
export type RequestUnreadReply = {
  requestId: number;
  number: string;
  title: string;
  /** Okunmamış yanıt sayısı */
  count: number;
  lastAuthor: string | null;
  /** Son yanıtın kısa metni */
  preview: string;
  lastAt: string | null;
};
