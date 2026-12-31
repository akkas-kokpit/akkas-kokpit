import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/auth-storage";
import { formatPhone, isForeignNumber } from "@/lib/phone";

/**
 * Cari Borçlar: DİA bakiye Excel'i ve firmaların borç listesi.
 * Kurallar: backend/src/services/receivable-import.service.ts
 */

export type ReceivableImportSummary = {
  id: number;
  fileName: string;
  excelRows: number;
  rowCount: number;
  matched: number;
  debtorCount: number;
  totalDebt: number;
  withMobile: number;
  createdAt: string;
  /** Terminalden yüklendiyse boş */
  createdBy: string | null;
};

/* ---------- Tahsilat kuralı ---------- */

export type CollectionMode = "NORMAL" | "NO_MESSAGE" | "CALL_ONLY";
export type ReminderKind = "REMIND" | "PROMISE";
export type ReminderStatus = "ACTIVE" | "PAID" | "BROKEN" | "CANCELLED" | "SENT";

export type DecisionStatus =
  | "send"
  | "remind_today"
  | "waiting"
  | "no_message"
  | "call"
  | "no_mobile"
  | "below"
  | "no_debt"
  | "replied"
  | "recent"
  | "check"
  /** Kurala uyuyor ama bakiye çok eski: güncel Excel bekleniyor */
  | "stale"
  /** Söz / hatırlatma günü geldi ama o gün ya da sonra yüklenmiş Excel yok */
  | "remind_wait"
  /** "Mesaj gönderme" firması: kurala uyan borcu var, ara ara bakiye uyarısı */
  | "notice";

export type Decision = {
  status: DecisionStatus;
  label: string;
  reason: string | null;
  /** Borç ÷ aylık fatura tutarı */
  months: number | null;
  /** Mesajı gidecek grup şirketleri (bakiyesi güncel olan); boş = belirtilmemiş */
  units?: (string | null)[];
  /** Hafta sonu: gidecekti ama cumartesi/pazar gitmez, pazartesi gider */
  weekend?: boolean;
  /** Tekrar-gönderim beklemesi sürüyor (gün / yeni Excel); "Beklemeyi kaldır" ile elle gönderilebilir */
  canForce?: boolean;
};

/** Şimdi gönderilebilir mi (kurala uyuyor ve hafta sonu değil) */
export const canSendNow = (d: Decision) => (d.status === "send" || d.status === "remind_today") && !d.weekend;

export type RuleSettings = {
  minAmount: number;
  minMonths: number;
  resendDays: number;
  /** Mesaj gittikten sonra yeni Excel yüklenmeden tekrar gitmez */
  resendAfterImport: boolean;
  maxUnanswered: number;
  /** Son 24 saatte en fazla bu kadar farklı numaraya şablon (WhatsApp numara sınırı) */
  dailyLimit: number;
  /** Bakiye bu kadar günden eskiyse o grup şirketine mesaj gitmez ("Excel bekleniyor") */
  maxBalanceAge: number;
  /** Bu tutarın altındaki bakiyeye (kuruş farkı, küçük artık) hiç mesaj gitmez */
  minBalance: number;
  /** Düzenli ödeyen: son bu kadar günde ödeme geldiyse (0 = kapalı) … */
  regularDays: number;
  /** … ve kalan borç gelen ödemenin bu katını geçmiyorsa (ya da tek fatura açıksa) mesaj gitmez */
  regularRatio: number;
};

/** Yüklemeler boyunca bakiye: ne zamandan beri ödeme görülmedi */
export type PaymentHistory = {
  since: string;
  months: number;
  /** Geçmişin başından beri ödeme yok: gerçek süre daha uzun olabilir */
  atLeast: boolean;
  lastPaymentAt: string | null;
};

export type ContactStats = {
  sent: number;
  read: number;
  replies: number;
  lastReplyAt: string | null;
  /** Son cevaptan beri dönüşsüz şablon */
  unanswered: number;
  /** Arka arkaya "ulaşılamadı" aramaları */
  unreachable?: number;
};

export type OutboundStatus = "SENT" | "DELIVERED" | "READ" | "FAILED";
export type ReplyAction = "PAID_CLAIM" | "CALL_ME" | "STATEMENT";

export const OUTBOUND_LABELS: Record<OutboundStatus, string> = {
  SENT: "Gönderildi",
  DELIVERED: "İletildi",
  READ: "Okundu",
  FAILED: "İletilemedi",
};

export const REPLY_ACTION_LABELS: Record<ReplyAction, string> = {
  PAID_CLAIM: "Ödeme yaptım",
  CALL_ME: "Beni arayın",
  STATEMENT: "Ekstre istiyorum",
};

/** templates: grup şirketi (sadeleştirilmiş ad) → Kapso şablon adı */
export type KapsoStatus = {
  canSend: boolean;
  webhook: boolean;
  templates: Record<string, string>;
  /** Test modu: bütün mesajlar yalnız bu numaraya gider */
  testTo?: string | null;
};

export type FirmSummary = {
  mode: CollectionMode;
  modeNote: string | null;
  monthlyAmount: number | null;
  reminder: { kind: ReminderKind; date: string; monthlyDay: number | null; everyMonths?: number | null } | null;
  /** Son WhatsApp mesajı */
  lastMessage: { status: OutboundStatus; at: string; sentAt: string } | null;
  /** "İşlendi" denmemiş cevap */
  reply: {
    action: ReplyAction | null;
    text: string | null;
    at: string;
    /** Firma penceresinde cevabı görenler (ilk gören önce); boşsa kimse görmedi */
    seenBy?: { name: string; at: string }[];
  } | null;
  contact: ContactStats;
  /** Son WhatsApp cevabı (işlenmiş olsa da) */
  lastReply?: { action: ReplyAction | null; text: string | null; at: string; handled: boolean } | null;
  /** Bugün bir kullanıcı bu firma için iş yaptı (mesaj, arama sonucu, hatırlatma…) */
  actedToday?: boolean;
  /** Arama sonucuyla sıradan çıkarıldı: bu güne kadar */
  snooze?: { until: string; reason: string | null } | null;
  /** Aynı cep numarasını kullanan diğer firmalar (WhatsApp'taki gibi numara = sohbet) */
  sharedWith?: string[];
};

export const MODE_LABELS: Record<CollectionMode, string> = {
  NORMAL: "Normal",
  NO_MESSAGE: "Mesaj gönderme",
  CALL_ONLY: "Sadece aransın",
};

export const REMINDER_STATUS_LABELS: Record<ReminderStatus, string> = {
  ACTIVE: "Açık",
  SENT: "Gönderildi",
  PAID: "Ödeme geldi",
  BROKEN: "Sözü tutulmadı",
  CANCELLED: "Kapatıldı",
};

/** "ayın 5'i", "ayın 6'sı", "ayın 10'u" */
const POSSESSIVE = ["u", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"];
export function dayPossessive(day: number) {
  return `${day}'${day === 20 ? "si" : POSSESSIVE[day % 10]}`;
}
/** "ayın 5'inde", "ayın 6'sında" */
export function dayLocative(day: number) {
  const p = dayPossessive(day);
  return `${p}${/[ıu]$/.test(p) ? "nda" : "nde"}`;
}

export type ReceivableRow = {
  id: number;
  /** Firma (birimden bağımsız): tahsilat ayarı ve hatırlatmalar buna bağlı */
  firmRef: string;
  /** Mesaj kuralının sonucu (firma bazında, birimler toplanır) */
  decision: Decision;
  firm: FirmSummary;
  /** Firma bazında ödeme geçmişi; borcu yoksa boş */
  payment: PaymentHistory | null;
  customerId: number | null;
  /** Kokpit'teki firma adı; eşleşmediyse boş */
  customerName: string | null;
  /** Kokpit firma kaydındaki grup şirketleri (Cari Aktarımı); eşleşmediyse boş */
  customerUnits: string[];
  /** Yüklemeler arasında aynı firma + birim */
  firmKey: string;
  title: string;
  unit: string | null;
  code: string | null;
  taxNumber: string | null;
  phoneRaw: string | null;
  /** 905XXXXXXXXX */
  mobile: string | null;
  /** Artı: firma borçlu, eksi: alacaklı */
  balance: number;
  overdueAmount: number | null;
  /** YYYY-MM-DD */
  dueDate: string | null;
  overdueDays: number | null;
  /** DİA ayrıntılı listesindeki vadesi geçmiş faturalardan: en eski ödenmemiş (YYYY-MM-DD) */
  oldestUnpaid?: string | null;
  /** Açık (vadesi geçmiş, ödenmemiş) fatura sayısı (devreden AF hariç) */
  openInvoices?: number | null;
  /** Faturalardan bulunan aylık fatura tutarı (en sık tutar) */
  invoiceMonthly?: number | null;
  /** Geçen yıldan devreden (AF, açılış) borç var */
  carryOver?: boolean;
  /** DİA'daki diğer sütunlar (yalnız gösterilir, kurala bağlı değil) */
  dia?: DiaInfo | null;
  /** Önceki yüklemedeki bakiye; önceki yükleme yoksa ya da firma orada yoksa null */
  previousBalance: number | null;
  /** Son yüklenen dosyada yoktu: önceki yüklemeden eski bakiyesiyle duruyor */
  missing: boolean;
  /** Bakiyenin Excel'den en son okunduğu an (ISO) */
  seenAt: string;
  /** Firma bu bakiye okunurken ilk kez geldi */
  isNew: boolean;
  /** "Son yüklemede yok" bakiyesi için "bakiye güncel" onayı (ISO) */
  confirmedAt: string | null;
  /** Sorumlu: firmaya özel atama ya da Tahsilat Takibi ataması */
  assignee?: RowAssignee | null;
  /** İletişim kişileri (öncelikli önce) */
  contacts?: RowContact[];
  /** Kokpit'te taşınan Tahsilat Takibi (DİA'daki değer dia.collector'da) */
  movedCollector?: string | null;
  /** Firmaya yazılan son not ve toplam not sayısı */
  lastNote?: { text: string; at: string; user: string | null; count: number } | null;
};

export type FirmNote = {
  id: number;
  text: string;
  createdAt: string;
  edited: boolean;
  user: string | null;
  userId: number | null;
};

export type RowAssignee = { id: number; name: string; via: "firm" | "collector" };
export type RowContact = { name: string; mobile: string; email?: string | null; isPrimary: boolean };
export type CollectorAssignment = { collector: string; userId: number };
export type AssignableUser = { id: number; name: string };
export type FirmContact = {
  id: number;
  name: string;
  mobile: string;
  email?: string | null;
  isPrimary: boolean;
  note: string | null;
  updatedAt: string;
};

export type ReceivableList = {
  import: ReceivableImportSummary | null;
  previous: ReceivableImportSummary | null;
  settings: RuleSettings;
  /** Sunucudaki bugün (YYYY-MM-DD, İstanbul) */
  today: string;
  kapso: KapsoStatus;
  /** Kokpit'teki grup şirketleri (AKER, OSGB…): dosyada sütun olmasa da seçicide çıkar */
  groupCompanies: string[];
  /** Grup şirketi → bakiyelerin en son okunduğu an (ISO); "" = grup şirketi belirtilmemiş */
  unitDates: Record<string, string>;
  rows: ReceivableRow[];
  /** Meta'nın durdurduğu gönderim (şablon durduruldu, spam koruması…) */
  sendBlocks?: SendBlock[];
  /** "Tüm tahsilatları gör": false ise liste yalnız kişiye atanan firmalar */
  viewAll?: boolean;
  /** Tahsilat Takibi → kişi (yalnız viewAll) */
  collectorAssignments?: CollectorAssignment[];
};

/** DİA'daki diğer sütunlar: yalnız gösterilir */
export type DiaInfo = {
  collector?: string | null;
  customerStatus?: string | null;
  workStatus?: string | null;
  callStatus?: string | null;
  yearCollected?: number | null;
  nearDue?: number | null;
  /** Fatura Durumu */
  invoiceStatus?: string | null;
};

/** DİA ayrıntılı listesindeki açık fatura (Tür "AF" = devreden / açılış) */
export type FirmInvoice = {
  unit: string | null;
  type: string;
  date: string | null;
  no: string | null;
  amount: number | null;
  paid: number | null;
  left: number;
};

/** template boşsa bütün WhatsApp gönderimi durdu */
export type SendBlock = { id: number; template: string | null; code: number; reason: string; until: string };

export function clearSendBlock(id: number) {
  return apiFetch<{ sendBlocks: SendBlock[] }>(`/receivables/messages/blocks/${id}/clear`, { method: "POST" }).then(
    (d) => d.sendBlocks,
  );
}

/** Yeni dosyanın son yüklemeyle karşılaştırması */
export type FreshnessRow = {
  title: string;
  unit: string | null;
  balance: number;
  prevBalance: number | null;
  seenAt: string | null;
};
export type Freshness = {
  missing: { count: number; total: number; newlyMissing: number; rows: FreshnessRow[] };
  added: { count: number; total: number; rows: FreshnessRow[] };
  paid: { count: number; total: number; rows: FreshnessRow[] };
  increased: { count: number; total: number };
  previousDebtors: number;
  suspicious: boolean;
};

/** Bu kadar günden eski bakiye "eski" sayılır (sarı uyarı) */
export const STALE_DAYS = 7;
/** Kaç takvim günü önce (İstanbul günüyle; sunucudaki gün hesabıyla aynı) */
export const daysSince = (iso: string, today: string) => {
  const day = new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(0, 10);
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);
};

export type ReceivablePreviewRow = {
  row: number;
  title: string;
  customerName: string | null;
  unit: string | null;
  balance: number;
  phoneRaw: string | null;
  mobile: string | null;
  dueDate: string | null;
  overdueDays: number | null;
};

export type ReceivablePreview = {
  sheetName: string;
  headerRow: number;
  columns: { label: string; headers: string[] }[];
  missingColumns: string[];
  warnings: string[];
  counts: {
    excelRows: number;
    rows: number;
    debtors: number;
    creditors: number;
    zero: number;
    matched: number;
    unmatched: number;
    withMobile: number;
    landlineOnly: number;
    noPhone: number;
    skippedNoTitle: number;
    skippedNoAmount: number;
    /** Cari Kart Kodu boş, yüklenmeyen firma satırı */
    skippedNoCode?: number;
    emptyRows: number;
  };
  totalDebt: number;
  units: { name: string; count: number; total: number }[];
  top: ReceivablePreviewRow[];
  unmatched: ReceivablePreviewRow[];
  noMobile: ReceivablePreviewRow[];
  skippedRows: number[];
  /** Cari Kart Kodu boş firma satırları (yüklenmez) */
  noCodeRows?: { row: number; title: string; balance: number | null }[];
  listLimit: number;
  /** Açık hatırlatmalar: yeni bakiyeye göre ödeme geldi / söz tutulmadı */
  inferences: {
    paid: number;
    broken: number;
    items: { title: string; type: "paid" | "broken" | "monthly_paid"; text: string }[];
  };
  previous: { id: number; createdAt: string; totalDebt: number; debtorCount: number } | null;
  /** "Bu dosya hangi grup şirketine ait?" seçiminin sonucu */
  group?: {
    unit: string | null;
    /** Dosyada grup şirketi sütunu vardı, seçim yok sayıldı */
    ignored: boolean;
    /** Bu dosyada olmayan, son hâliyle duran grup şirketleri */
    carried: { name: string; rows: number; total: number; seenAt?: string | null }[];
    /** Dosya yalnız bu tahsilatın listesi (auto: dosyadaki sütundan bulundu); outside: dokunulmayan firma */
    collector?: { value: string; auto: boolean; outside: number } | null;
  };
  /** Son yüklemeyle karşılaştırma (eski yüklemelerde yok) */
  freshness?: Freshness;
};

export type ReceivableHistoryItem = {
  importId: number;
  importedAt: string;
  fileName: string;
  balance: number;
  overdueAmount: number | null;
  dueDate: string | null;
  overdueDays: number | null;
  mobile: string | null;
};

export function fetchReceivables(importId?: number) {
  return apiFetch<ReceivableList>(`/receivables${importId ? `?importId=${importId}` : ""}`);
}

export function fetchReceivableHistory(firmKey: string) {
  return apiFetch<{ history: ReceivableHistoryItem[] }>(
    `/receivables/history?firmKey=${encodeURIComponent(firmKey)}`,
  ).then((d) => d.history);
}

export type FirmHistoryItem = {
  importId: number;
  importedAt: string;
  fileName: string;
  balance: number;
  units: { unit: string | null; balance: number }[];
};

/** Firmanın bütün birimleriyle bakiye geçmişi */
export function fetchFirmHistory(firmRef: string) {
  return apiFetch<{ history: FirmHistoryItem[] }>(`/receivables/history?firmRef=${encodeURIComponent(firmRef)}`).then(
    (d) => d.history,
  );
}

/** "4 aydır ödeme yok" / "en az 2 aydır" */
export function paymentLabel(p: PaymentHistory | null): string | null {
  if (!p || p.months < 1) return null;
  return `${p.atLeast ? "en az " : ""}${p.months} aydır ödeme yok`;
}

export function fetchReceivableImports() {
  return apiFetch<{ imports: ReceivableImportSummary[] }>("/receivables/imports").then((d) => d.imports);
}

/* ---------- Firma: tahsilat ayarı ve hatırlatmalar ---------- */

export type ReceivableReminder = {
  id: number;
  kind: ReminderKind;
  date: string | null;
  monthlyDay: number | null;
  /** N ayda bir (ilk tarih "date") */
  everyMonths?: number | null;
  /** Açıksa sıradaki gün */
  nextDate: string | null;
  note: string | null;
  status: ReminderStatus;
  balanceAtStart: number;
  closedAt: string | null;
  closedNote: string | null;
  createdAt: string;
  createdBy: string | null;
};

export type ReceivableFirmDetail = {
  firmRef: string;
  mode: CollectionMode;
  modeNote: string | null;
  monthlyAmount: number | null;
  balance: number;
  decision: Decision;
  settings: RuleSettings;
  /** WhatsApp numarası (90XXXXXXXXXX) */
  mobile: string | null;
  /** Numara Kokpit'ten girildi (Excel'dekinin yerine geçer) */
  mobileOverride: boolean;
  /** İletişim kişileri; öncelikli olanın numarasına mesaj gider */
  contacts?: FirmContact[];
  /** Firma kaydındaki kişiler (ziyaret, Check-Up, DİA cari kartı): yalnız gösterilir */
  registryContacts?: {
    id: number;
    name: string;
    role: string | null;
    phone: string | null;
    email: string | null;
    source: "VISIT" | "CHECKUP" | "MANUAL" | "CARI";
    seenAt: string | null;
    /** Onay bekleyen silme talebi; yoksa null */
    deleteRequest?: { id: number; reason: string | null; requestedAt: string; requestedBy: string | null } | null;
  }[];
  /** Firmaya özel sorumlu */
  assignee?: { id: number; name: string } | null;
  /** Firmaya yazılan notlar, en yeni önce */
  notes?: FirmNote[];
  /** Açık faturalar tek tek (DİA ayrıntılı liste) */
  invoices?: FirmInvoice[];
  /** Son yükleme özet listeyse faturalar bu tarihli ayrıntılı listeden taşındı */
  invoicesFrom?: string | null;
  /** DİA'daki diğer sütunlar, grup şirketi başına */
  dia?: { unit: string | null; info: DiaInfo }[];
  reminders: ReceivableReminder[];
  /** Kokpit'ten serbest cevap yazılabilecek son an; kapalıysa boş */
  replyWindowUntil: string | null;
  messages: {
    id: number;
    phone: string;
    templateName: string;
    /** Kapso'dan elle yazılan mesajda boş */
    balance: number | null;
    /** Elle yazılan cevap (Kapso'dan ya da Kokpit'ten; Kokpit'tense sentBy dolu) */
    manual: boolean;
    text: string | null;
    /** Kokpit'ten gönderilen dosya; fetchSentMediaUrl ile alınır */
    media?: { type: "image" | "document"; mime: string | null; name: string | null } | null;
    status: OutboundStatus;
    error: string | null;
    sentAt: string;
    deliveredAt: string | null;
    readAt: string | null;
    failedAt: string | null;
    sentBy: string | null;
    wamid?: string | null;
    /** Alıntıyla yanıt: yanıtlanan mesajın wamid'i (özeti quotes'ta) */
    replyTo?: string | null;
  }[];
  replies: {
    id: number;
    phone: string;
    text: string | null;
    buttonText: string | null;
    /** Görsel / belge / ses geldiyse; dosya fetchReplyMediaUrl ile alınır */
    media?: ReplyMedia | null;
    action: ReplyAction | null;
    receivedAt: string;
    handledAt: string | null;
    handledBy: string | null;
    /** Firma penceresinde görenler (ilk gören önce) */
    seenBy?: { name: string; at: string }[];
    /** Aynı numaradan gelip başka bir firmaya bağlanan cevap */
    otherFirm?: string | null;
    /** Emoji tepkisi (👍): cevap değil */
    reaction?: string | null;
    wamid?: string;
    /** Müşteri bir mesajı alıntılayarak yazdıysa o mesajın wamid'i (özeti quotes'ta) */
    replyTo?: string | null;
  }[];
  /** Aynı cep numarasını kullanan diğer firmalar */
  sharedWith?: string[];
  /** Alıntılanan mesajların özeti: wamid → kimden + metin */
  quotes?: Record<string, { from: "us" | "customer"; text: string }>;
  logs: { id: number; text: string; createdAt: string; user: string | null }[];
};

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export type ReplyMedia = {
  type: "image" | "document" | "audio" | "video" | "sticker";
  mime: string | null;
  name: string | null;
  /** Eski kayıt: türü Kapso'nun yazısından tahmin edildi */
  guessed?: boolean;
};

export const REPLY_MEDIA_LABELS: Record<ReplyMedia["type"], string> = {
  image: "Görsel",
  document: "Belge",
  audio: "Ses kaydı",
  video: "Video",
  sticker: "Çıkartma",
};

/**
 * Cevaptaki görsel / belge. Giriş bilgisiyle alınır, tarayıcıda geçici adres (blob:) döner;
 * işi bitince URL.revokeObjectURL ile bırakılmalı.
 */
export function fetchReplyMediaUrl(replyId: number) {
  return fetchMediaUrl(`/receivables/replies/${replyId}/media`);
}

/** Kokpit'ten gönderilen dosyanın kopyası */
export function fetchSentMediaUrl(messageId: number) {
  return fetchMediaUrl(`/receivables/messages/${messageId}/media`);
}

async function fetchMediaUrl(path: string): Promise<{ url: string; mime: string }> {
  const token = getAccessToken();
  const response = await fetch(`${API_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    let message = "Dosya alınamadı.";
    try {
      message = ((await response.json()) as { message?: string }).message ?? message;
    } catch {
      /* gövde yok */
    }
    throw new ApiError(message, response.status);
  }
  const blob = await response.blob();
  return { url: URL.createObjectURL(blob), mime: blob.type };
}

export function fetchReceivableFirm(firmRef: string) {
  return apiFetch<{ firm: ReceivableFirmDetail }>(`/receivables/firm?firmRef=${encodeURIComponent(firmRef)}`).then(
    (d) => d.firm,
  );
}

/** Cep numarasını güncelle; mobile boş → Excel'deki numaraya dön */
export function updateReceivableFirmMobile(firmRef: string, mobile: string | null) {
  return apiFetch<{ firm: ReceivableFirmDetail }>("/receivables/firm/mobile", json("PUT", { firmRef, mobile })).then(
    (d) => d.firm,
  );
}

/* ---------- İletişim kişileri ---------- */

/** Firma kaydındaki kişiyi silme talebi: "Firma kişisi silme onayı" yetkilisi onaylayınca silinir */
export function requestRegistryContactDelete(contactId: number, firmRef: string, reason: string) {
  return apiFetch<{ firm: ReceivableFirmDetail; approverCount: number }>(
    `/receivables/registry-contacts/${contactId}/delete-request`,
    json("POST", { firmRef, reason }),
  );
}

export type ContactDeleteRequest = {
  id: number;
  firmRef: string;
  firmTitle: string | null;
  contactName: string;
  contactPhone: string | null;
  contactEmail: string | null;
  source: "VISIT" | "CHECKUP" | "MANUAL" | "CARI";
  reason: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  requestedAt: string;
  requestedBy: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
};

export const fetchContactDeleteRequests = (done = false) =>
  apiFetch<{ requests: ContactDeleteRequest[] }>(`/receivables/contact-delete-requests${done ? "?durum=sonuc" : ""}`).then((d) => d.requests);
export const fetchContactDeleteCount = () =>
  apiFetch<{ pending: number }>("/receivables/contact-delete-requests/count").then((d) => d.pending);
export const decideContactDeleteRequest = (id: number, approve: boolean, note?: string) =>
  apiFetch<{ status: string }>(`/receivables/contact-delete-requests/${id}/${approve ? "approve" : "reject"}`, json("POST", { note }));

export function addFirmContact(input: {
  firmRef: string;
  name: string;
  mobile: string;
  email?: string;
  note?: string;
  isPrimary?: boolean;
}) {
  return apiFetch<{ firm: ReceivableFirmDetail }>("/receivables/firm/contacts", json("POST", input)).then((d) => d.firm);
}

export function updateFirmContact(
  id: number,
  input: { name?: string; mobile?: string; email?: string | null; note?: string | null; isPrimary?: boolean },
) {
  return apiFetch<{ firm: ReceivableFirmDetail }>(`/receivables/contacts/${id}`, json("PUT", input)).then((d) => d.firm);
}

export function deleteFirmContact(id: number) {
  return apiFetch<{ firm: ReceivableFirmDetail }>(`/receivables/contacts/${id}`, { method: "DELETE" }).then((d) => d.firm);
}

/** Hiçbir kişi öncelikli olmasın: mesaj Excel'deki numaraya gider */
export function sendToExcelNumber(firmRef: string) {
  return apiFetch<{ firm: ReceivableFirmDetail }>("/receivables/firm/contacts/excel", json("POST", { firmRef })).then(
    (d) => d.firm,
  );
}

/* ---------- Firma notları ---------- */

export function addFirmNote(firmRef: string, text: string) {
  return apiFetch<{ firm: ReceivableFirmDetail }>("/receivables/firm/notes", json("POST", { firmRef, text })).then((d) => d.firm);
}

export function updateFirmNote(id: number, text: string) {
  return apiFetch<{ firm: ReceivableFirmDetail }>(`/receivables/notes/${id}`, json("PUT", { text })).then((d) => d.firm);
}

export function deleteFirmNote(id: number) {
  return apiFetch<{ firm: ReceivableFirmDetail }>(`/receivables/notes/${id}`, { method: "DELETE" }).then((d) => d.firm);
}

/* ---------- Atamalar ---------- */

export function fetchAssignments() {
  return apiFetch<{ collectors: CollectorAssignment[]; users: AssignableUser[] }>("/receivables/assignments");
}

export function setCollectorAssignment(collector: string, userId: number | null) {
  return apiFetch<{ collectors: CollectorAssignment[] }>(
    "/receivables/assignments/collector",
    json("PUT", { collector, userId }),
  ).then((d) => d.collectors);
}

export function setFirmAssignee(firmRef: string, userId: number | null) {
  return apiFetch<{ firm: ReceivableFirmDetail }>("/receivables/firm/assignee", json("PUT", { firmRef, userId })).then(
    (d) => d.firm,
  );
}

/** Firmanın geçerli Tahsilat Takibi değeri: Kokpit'te taşındıysa yeni değer, yoksa DİA'daki ("" = boş) */
export const collectorOf = (r: { dia?: DiaInfo | null; movedCollector?: string | null }) =>
  (r.movedCollector ?? r.dia?.collector ?? "").trim();

/** Firmaları başka Tahsilat Takibi'ne taşı; collector null = DİA'daki değere dön */
export function moveFirmsCollector(firmRefs: string[], collector: string | null) {
  return apiFetch<{ moved: number }>("/receivables/firms/collector", json("PUT", { firmRefs, collector })).then(
    (d) => d.moved,
  );
}

export function updateReceivableFirm(input: {
  firmRef: string;
  mode?: CollectionMode;
  modeNote?: string | null;
  monthlyAmount?: number | null;
}) {
  return apiFetch<{ firm: ReceivableFirmDetail }>("/receivables/firm", json("PUT", input)).then((d) => d.firm);
}

export function addReceivableReminder(input: {
  firmRef: string;
  kind: ReminderKind;
  date?: string | null;
  monthlyDay?: number | null;
  everyMonths?: number | null;
  note?: string | null;
}) {
  return apiFetch<{ firm: ReceivableFirmDetail }>("/receivables/firm/reminders", json("POST", input)).then(
    (d) => d.firm,
  );
}

export function cancelReceivableReminder(id: number, note?: string) {
  return apiFetch<{ firm: ReceivableFirmDetail }>(`/receivables/reminders/${id}/cancel`, json("POST", { note })).then(
    (d) => d.firm,
  );
}

export function updateReceivableRules(rules: RuleSettings) {
  return apiFetch<{ rules: RuleSettings }>("/receivables/rules", json("PUT", rules)).then((d) => d.rules);
}

/** Kural önizlemesi: kaydetmeden, bu ayarlarla bugün kaç firmaya mesaj gider (şu ankiyle karşılaştırmalı) */
export type RulePreviewCounts = { send: number; regular: number; small: number; recent: number; call: number };
export function previewReceivableRules(rules: RuleSettings) {
  return apiFetch<{ current: RulePreviewCounts; proposed: RulePreviewCounts }>(
    "/receivables/rules/preview",
    json("POST", rules),
  );
}

/** Kural değişiklik geçmişi: kim, ne zaman, neyi değiştirdi (en yeni önce) */
export type RuleChange = { at: string; by: string | null; changes: string[] };
export function fetchRuleHistory() {
  return apiFetch<{ items: RuleChange[] }>("/receivables/rules/history").then((d) => d.items);
}

/* ---------- WhatsApp (Kapso) ---------- */

export type SendResult = {
  sent: number;
  failed: { title: string; error: string }[];
  skipped: { title: string; reason: string }[];
};

/** Bir seferde en fazla bu kadar firma */
/** Toplu gönderim: sunucuda arka planda çalışan iş */
export type SendJob = {
  id: number;
  /** RUNNING sürüyor · DONE bitti · STOPPED durduruldu · LIMIT günlük sınır doldu · FAILED hata */
  status: "RUNNING" | "DONE" | "STOPPED" | "LIMIT" | "FAILED";
  units: string[];
  total: number;
  /** İşlenen firma */
  done: number;
  /** Gönderilen mesaj */
  sent: number;
  failed: number;
  skipped: number;
  results: { title: string; kind: "failed" | "skipped"; text: string }[];
  stopRequested: boolean;
  error: string | null;
  createdBy: string | null;
  createdAt: string;
  finishedAt: string | null;
};

export function startSendJob(firmRefs: string[], units?: string[] | null) {
  return apiFetch<{ job: SendJob }>(
    "/receivables/messages/jobs",
    json("POST", { firmRefs, units: units?.length ? units : undefined }),
  ).then((d) => d.job);
}

export function fetchSendJob() {
  return apiFetch<{ job: SendJob | null }>("/receivables/messages/jobs/current").then((d) => d.job);
}

export function stopSendJob(id: number) {
  return apiFetch<{ job: SendJob | null }>(`/receivables/messages/jobs/${id}/stop`, json("POST", {})).then((d) => d.job);
}

/** units: yalnız bu grup şirketlerinin borçlarına (şirket sayfasından) */
export function sendReceivableMessages(firmRefs: string[], units?: string[] | null, force = false) {
  return apiFetch<SendResult>(
    "/receivables/messages/send",
    json("POST", { firmRefs, units: units?.length ? units : undefined, force: force || undefined }),
  );
}

/** Son yüklemede olmayan bakiye: confirm = "bakiye güncel", close = "ödedi, kapat" */
export function resolveMissingBalance(firmRef: string, action: "confirm" | "close", units?: string[] | null) {
  return apiFetch<{ count: number }>(
    "/receivables/firm/missing",
    json("POST", { firmRef, action, units: units?.length ? units : undefined }),
  );
}

/** WhatsApp ile dosya gönder (24 saat içinde); caption: dosyanın altındaki yazı */
export function sendReceivableMedia(firmRef: string, file: File, caption: string, replyTo?: string | null) {
  const form = new FormData();
  form.append("firmRef", firmRef);
  form.append("caption", caption);
  if (replyTo) form.append("replyTo", replyTo);
  form.append("file", file);
  return apiFetch<{ firm: ReceivableFirmDetail }>("/receivables/firm/reply-media", { method: "POST", body: form }).then(
    (d) => d.firm,
  );
}

/* ---------- WhatsApp gönderim sayıları (Genel durum kartı) ---------- */

export type MessageStats = {
  periods: Record<"today" | "week" | "month" | "total", { template: number; manual: number }>;
  /** Son 30 gün, yalnız bakiye hatırlatmaları */
  last30: { template: number; delivered: number; read: number; failed: number; phones: number; replied: number };
  /** Son 14 gün, eskiden yeniye */
  daily: { day: string; template: number; manual: number; failed: number }[];
  byUser: { name: string; template: number; manual: number }[];
  failures: { error: string; count: number }[];
  dailyLimit: number;
};

export function fetchMessageStats() {
  return apiFetch<MessageStats>("/receivables/message-stats");
}

/* ---------- WhatsApp gelen kutusu ---------- */

export type InboxItem = {
  firmRef: string;
  title: string;
  phone: string;
  /** Son hareket: gelen cevap ya da bizden giden */
  last: { dir: "in" | "out"; text: string; at: string; status: string | null };
  /** Son 60 günde müşteri yazdı mı */
  replied: boolean;
  /** Bizden giden son mesaj: durumu (SENT / DELIVERED / READ / FAILED), zamanı, gönderen */
  lastOut: { status: string; at: string; by: string | null } | null;
  /** Son giden mesajdan sonra müşteri yazmadı */
  noReplyAfterOut: boolean;
  /** Müşterinin WhatsApp araması açılamadı, henüz geri aranmadı (kaydın anı) */
  callback: string | null;
  /** İşlenmemiş cevap sayısı */
  pending: number;
  /** Bekleyen cevabı kimse açmadı */
  unseen: boolean;
  seenBy: { name: string; at: string }[];
  /** Serbest cevap yazılabilecek son an */
  windowUntil: string | null;
};

/** Son 60 günde mesaj giden ya da cevap yazan firmaların sohbetleri, son hareket üstte */
export function fetchReceivableInbox() {
  return apiFetch<{ items: InboxItem[] }>("/receivables/inbox").then((d) => d.items);
}

/** Canlı güncelleme damgası (bkz. live.ts) */
export type InboxStamp = { reply: number; work: string; chat: string };
export function fetchInboxStamp() {
  return apiFetch<InboxStamp>("/receivables/inbox/stamp");
}

/** Firma penceresinde WhatsApp sohbeti açıldı: bekleyen cevapları ben gördüm */
export function markReceivableRepliesSeen(firmRef: string) {
  return apiFetch<{ count: number }>("/receivables/firm/replies-seen", json("POST", { firmRef })).then((d) => d.count);
}

/** "Okunmadı yap" (WhatsApp'taki gibi): sohbet yeniden "Görülmedi" olur, herkes için */
export function markReceivableRepliesUnseen(firmRef: string) {
  return apiFetch<{ firm: ReceivableFirmDetail }>("/receivables/firm/replies-unseen", json("POST", { firmRef })).then(
    (d) => d.firm,
  );
}

export function sendReceivableReply(firmRef: string, text: string, replyTo?: string | null) {
  return apiFetch<{ firm: ReceivableFirmDetail }>("/receivables/firm/reply", json("POST", { firmRef, text, replyTo })).then(
    (d) => d.firm,
  );
}

/** missed: müşterinin WhatsApp araması açılamadı (yalnız incoming), firma "Geri aranacak" olur */
export type CallOutcome = "unreachable" | "paid_claim" | "talked" | "seen" | "missed";

/**
 * İş sırası: arama sonucu (ulaşılamadı → yarın, ödedim dedi / konuşuldu → 7 gün sonra sıraya döner).
 * incoming: müşteri WhatsApp'tan aradı (arama telefondaki WhatsApp Business'a gelir; yalnız konuşuldu / ödedim dedi)
 */
export function recordCallOutcome(firmRef: string, outcome: CallOutcome, note?: string | null, incoming = false) {
  return apiFetch<{ firm: ReceivableFirmDetail }>(
    "/receivables/firm/outcome",
    json("POST", { firmRef, outcome, note, ...(incoming ? { incoming: true } : {}) }),
  ).then(
    (d) => d.firm,
  );
}

export function handleReceivableReply(id: number) {
  return apiFetch<{ firm: ReceivableFirmDetail | null }>(`/receivables/replies/${id}/handle`, json("POST", {})).then(
    (d) => d.firm,
  );
}

/** Kapso'nun mesaj ekranı: cevaplar buradan yazılır */
export const KAPSO_INBOX_URL = "https://app.kapso.ai";

/** collector: undefined = dosyadaki Tahsilat Takibi sütunundan bul · "" = bütün liste · değer = yalnız o tahsilat */
function formOf(file: File, unit?: string | null, collector?: string) {
  const form = new FormData();
  if (unit) form.append("unit", unit);
  if (collector !== undefined) form.append("collector", collector);
  form.append("file", file);
  return form;
}

/** unit: dosya tek bir grup şirketine aitse (AKER, OSGB…) */
export function previewReceivableImport(file: File, unit?: string | null, collector?: string) {
  return apiFetch<ReceivablePreview & { fileName: string }>("/receivables/import/preview", {
    method: "POST",
    body: formOf(file, unit, collector),
  });
}

export function applyReceivableImport(file: File, unit?: string | null, collector?: string) {
  return apiFetch<{ fileName: string; importId: number; preview: ReceivablePreview }>("/receivables/import", {
    method: "POST",
    body: formOf(file, unit, collector),
  });
}

/* ---------- Tahsilat hareketleri: hangi ay ödedi ---------- */

/** partial: o ayın faturasının bir kısmı ödendi (DİA "Tahsil Edilen") */
export const GONE_LABEL = "Listeden çıktı";

/** gone: fatura son Excel'de yok, ödeme bilgisi gelmedi (ödendi sayılmaz) */
export type CalendarStatus = "paid" | "partial" | "unpaid" | "gone" | "nodebt" | "none";

export type PaymentMonth = {
  /** "2026-03" */
  month: string;
  status: CalendarStatus;
  paid: number | null;
  invoiced: number | null;
  /** Bakiye yüklemelerinden tahmin (tahsilat dosyası yok) */
  estimated: boolean;
  balance: number | null;
  /** İçinde bulunulan ay, henüz ödeme yok */
  pending?: boolean;
  /** DİA faturalarından: o ayın faturasının ödenmemiş kısmı */
  openLeft?: number;
  /** DİA faturalarından: sonraki Excel'de kapanmış (tamamen ödenmiş) fatura tutarı */
  closed?: number;
  /** O ay gelen para (yüklemeler arası bakiye düşüşü) */
  cash?: boolean;
};

export type PaymentCalendar = {
  months: PaymentMonth[];
  summary: {
    known: number;
    /** Ödeme olan ay (kısmi dahil) */
    paid: number;
    /** Bunlardan faturanın yalnız bir kısmı ödenen ay */
    partial?: number;
    lastPaidMonth: string | null;
    unpaidStreak: number;
    source: "movements" | "estimate" | "mixed" | "none";
  };
};

/** Bütün firmalar: s = her ay bir harf (p ödedi, k kısmen, u ödemedi, g listeden çıktı, n borcu yoktu, - bilgi yok) */
export type CompactCalendar = {
  /** Her ay bir harf: p ödedi, k kısmen ödedi, u ödemedi, g listeden çıktı, n borcu yoktu, - bilgi yok */
  s: string;
  est: string;
  paid: (number | null)[];
  /** Sondan art arda ödenmeyen ay */
  streak: number;
  known: number;
  paidCount: number;
  lastPaid: string | null;
};

export type PaymentCalendars = { months: string[]; firms: Record<string, CompactCalendar> };

export function fetchPaymentCalendars() {
  return apiFetch<PaymentCalendars>("/receivables/payments/calendars");
}

export function fetchPaymentCalendar(firmRef: string) {
  return apiFetch<{ calendar: PaymentCalendar }>(
    `/receivables/payments/calendar?firmRef=${encodeURIComponent(firmRef)}`,
  ).then((d) => d.calendar);
}

export type MovementPreview = {
  fileName: string;
  sheetName: string;
  headerRow: number;
  columns: { label: string; header: string }[];
  warnings: string[];
  fromDate: string;
  toDate: string;
  unit: string | null;
  rows: number;
  firms: number;
  matchedFirms: number;
  /** Kokpit firması ya da bakiye listesindeki firmayla eşleşen */
  linkedFirms: number;
  totalPaid: number;
  totalInvoiced: number;
  /** Aynı tarih aralığında silinip yerine yazılacak eski hareket */
  replaced: number;
  months: { month: string; paid: number; invoiced: number }[];
  units: { name: string; paid: number; firms: number }[];
  top: { title: string; customerName: string | null; linked: boolean; paid: number; invoiced: number; count: number }[];
};

export function previewMovementImport(file: File, unit?: string | null) {
  return apiFetch<MovementPreview>("/receivables/payments/import/preview", { method: "POST", body: formOf(file, unit) });
}

export function applyMovementImport(file: File, unit?: string | null) {
  return apiFetch<{ id: number; rows: number; replaced: number }>("/receivables/payments/import", {
    method: "POST",
    body: formOf(file, unit),
  });
}

const MONTHS_SHORT = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const MONTHS_LONG = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

/** "2026-03" -> "Mar" */
export const monthShort = (month: string) => MONTHS_SHORT[Number(month.slice(5, 7)) - 1] ?? month;
/** "2026-03" -> "Mart 2026" */
export const monthLong = (month: string) => `${MONTHS_LONG[Number(month.slice(5, 7)) - 1] ?? month} ${month.slice(0, 4)}`;

/* ---------- WhatsApp şablonu (grup şirketi başına) ---------- */

/** Grup şirketi adını eşleştirme için sadeleştirir (backend unitKey ile aynı) */
export function unitKey(unit: string): string {
  return unit
    .trim()
    .toLocaleUpperCase("tr-TR")
    .replace(/İ/g, "I")
    .replace(/Ş/g, "S")
    .replace(/Ğ/g, "G")
    .replace(/Ü/g, "U")
    .replace(/Ö/g, "O")
    .replace(/Ç/g, "C")
    .replace(/\s+/g, " ");
}

export function templateFor(kapso: KapsoStatus, unit: string | null): string | null {
  return unit ? (kapso.templates[unitKey(unit)] ?? null) : null;
}

/** Şablondaki tutar (backend moneyText ile aynı): 1250 → "1.250", 1250.5 → "1.250,50" */
export const templateMoney = (n: number) =>
  n.toLocaleString("tr-TR", Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ---------- Bekleyen WhatsApp cevapları (menü / bildirim sayısı) ---------- */

/** Cari Borçlar'da bir işlem yapılınca menüdeki sayı hemen yenilensin */
export const RECEIVABLES_CHANGED_EVENT = "kokpit:receivables-changed";

/** İşlenmemiş WhatsApp cevabı olan sohbet (numara) sayısı; yetkisi yoksa hata → 0 */
export function fetchPendingReplyCount() {
  return apiFetch<{ count: number; oldestAt: string | null }>("/receivables/replies/pending-count").then((d) => d.count);
}

export type PendingReply = {
  id: number;
  phone: string;
  text: string | null;
  action: ReplyAction | null;
  receivedAt: string;
  title: string | null;
  firmRef: string | null;
};

/** Bildirimler sayfası: işlenmemiş WhatsApp cevapları (numara başına en son) */
export function fetchPendingReplies() {
  return apiFetch<{ items: PendingReply[] }>("/receivables/replies/pending").then((d) => d.items);
}

/* ---------- Biçimlendirme ---------- */

const money = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2 });
const moneyShort = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });

export const formatMoney = (value: number) => money.format(value);
export const formatMoneyShort = (value: number) => moneyShort.format(value);

/** 905321234567 -> 0 532 123 45 67 · yabancı 4917612345678 -> +4917612345678 */
export function formatMobile(value: string) {
  if (isForeignNumber(value)) return `+${value.replace(/\D/g, "")}`;
  const d = value.startsWith("90") ? value.slice(2) : value;
  return d.length === 10 ? formatPhone(d) : value;
}

/** 2026-10-15 -> 15.10.2026 */
export function formatDate(value: string) {
  const [y, m, d] = value.split("-");
  return `${d}.${m}.${y}`;
}

/** ISO zaman → İstanbul günü "04.12.2026" */
export const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric" });

export const formatDateTime = (value: string) =>
  new Date(value).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });

/* ---------- Excel'e aktar ---------- */

/** Ekranda filtrelenmiş liste. Kapso'ya alıcı listesi hazırlamak için de kullanılır. */
/** Mesajın gittiği iletişim kişisi */
export const primaryContact = (r: { contacts?: RowContact[] }) => r.contacts?.find((c) => c.isPrimary) ?? null;

export async function downloadReceivablesExcel(rows: ReceivableRow[], fileName: string): Promise<void> {
  // Kütüphane büyük; yalnızca butona basılınca yüklenir
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Cari Borçlar", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: "Ünvan", width: 48 },
    { header: "Kokpit firma adı", width: 40 },
    { header: "Grup şirketleri", width: 22 },
    { header: "Cari kodu", width: 14 },
    { header: "Vergi no", width: 14 },
    { header: "Bakiye (TL)", width: 16, style: { numFmt: "#,##0.00" } },
    { header: "Önceki bakiye (TL)", width: 18, style: { numFmt: "#,##0.00" } },
    { header: "Vadesi geçen (TL)", width: 18, style: { numFmt: "#,##0.00" } },
    { header: "Vade tarihi", width: 13 },
    { header: "Gecikme (gün)", width: 13 },
    { header: "WhatsApp (cep)", width: 16 },
    { header: "Excel'deki telefon", width: 32 },
    { header: "İletişim kişisi (mesaj buna)", width: 28 },
    { header: "İletişim kişisi cep", width: 16 },
    { header: "İletişim kişisi e-posta", width: 28 },
    { header: "Diğer iletişim kişileri", width: 44 },
    { header: "Tahsilat takibi", width: 20 },
    { header: "Sorumlu", width: 22 },
    { header: "Son not", width: 60 },
    { header: "Not tarihi", width: 16 },
    { header: "Notu yazan", width: 20 },
    { header: "Mesaj durumu", width: 22 },
    { header: "Neden", width: 40 },
    { header: "Tahsilat ayarı", width: 16 },
    { header: "Aylık fatura (TL)", width: 16, style: { numFmt: "#,##0.00" } },
    { header: "Son WhatsApp", width: 16 },
    { header: "Son WhatsApp tarihi", width: 18 },
    { header: "İşlenmemiş cevap", width: 30 },
  ];
  sheet.getRow(1).font = { bold: true };
  for (const r of rows) {
    sheet.addRow([
      r.title,
      r.customerName ?? "",
      r.unit ?? "",
      r.code ?? "",
      r.taxNumber ?? "",
      r.balance,
      r.previousBalance ?? "",
      r.overdueAmount ?? "",
      r.dueDate ? formatDate(r.dueDate) : "",
      r.overdueDays ?? "",
      r.mobile ?? "",
      r.phoneRaw ?? "",
      primaryContact(r)?.name ?? "",
      primaryContact(r) ? formatMobile(primaryContact(r)!.mobile) : "",
      primaryContact(r)?.email ?? "",
      (r.contacts ?? [])
        .filter((c) => !c.isPrimary)
        .map((c) => [c.name || "isimsiz", formatMobile(c.mobile), c.email].filter(Boolean).join(" "))
        .join("; "),
      collectorOf(r),
      r.assignee?.name ?? "",
      r.lastNote?.text ?? "",
      r.lastNote ? formatDateTime(r.lastNote.at) : "",
      r.lastNote?.user ?? "",
      r.decision.label,
      r.decision.reason ?? "",
      MODE_LABELS[r.firm.mode],
      r.firm.monthlyAmount ?? "",
      r.firm.lastMessage ? OUTBOUND_LABELS[r.firm.lastMessage.status] : "",
      r.firm.lastMessage ? formatDateTime(r.firm.lastMessage.sentAt) : "",
      r.firm.reply ? (r.firm.reply.text ?? "") : "",
    ]);
  }
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
