import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { clearSession, getAccessToken } from "@/lib/auth-storage";

/**
 * İSG: uzmanın firmaları ve aylık ziyaret takvimi (backend: /api/isg).
 * Uzman kendi kayıtlarını görür; "isg:view-all" izni olan uzman seçer.
 * expertId verilmezse işlem giriş yapan kişinin kendisi içindir.
 */

export type IsgFirmStatus = "ACTIVE" | "ENDED";
export type IsgEntryKind =
  "VISIT" | "OFFICE" | "HOME_OFFICE" | "TRAINING" | "LEAVE" | "OTHER";
export type IsgEntryStatus = "PLANNED" | "DONE" | "MISSED";

export type IsgExpert = {
  id: number;
  name: string;
  isActive?: boolean;
  activeFirmCount: number;
  /** false: yalnız izni olan kişi (yönetici, yazılım) */
  isExpert?: boolean;
};

export type IsgFirm = {
  id: number;
  /** Sorumlu uzman; null = atanmamış */
  expertId: number | null;
  /** Resmi unvan */
  name: string;
  /** Uzmanın yazdığı kısa ad (boş olabilir) */
  shortName: string | null;
  /** Takvimde görünen ad: kısa ad, yoksa unvandan türetilen ("ASK FİNANSAL") */
  displayName: string;
  customerId: number | null;
  customerName: string | null;
  district: string | null;
  physicianName: string | null;
  monthlyVisits: number;
  note: string | null;
  /** Uzmanın kendi eklediği: yalnız o uzman ve yöneticiler görür */
  isPrivate: boolean;
  status: IsgFirmStatus;
  endedAt: string | null;
  createdAt: string;
};

export type IsgFirmWithStats = IsgFirm & {
  expertName: string | null;
  lastVisitDate: string | null;
  doneVisitCount: number;
  /** Seçilmiş giden uzman; atalı uzmandan farklı olabilir */
  visitorId: number | null;
  visitorName: string | null;
  /** Bu ay takviminde bu firma olan uzmanlar (atalı olmayabilir) */
  visitors: { id: number; name: string; visits: number }[];
  /** Uzmanın eklediği firmayla Kokpit'ten gelen firma için "Aynı firma mı?" sorusu bekliyor */
  matchPending: boolean;
  /** Yönetici her firmayı, uzman kendi firmasını düzenler */
  canEdit: boolean;
  /** Kişinin kendi listesinde (gittiği firma); atamadan ayrıdır */
  isListed: boolean;
  /** Firmayı listesinde tutan uzmanlar; boşsa firmaya giden yok */
  listedBy: { id: number; name: string }[];
};

/** Firma listesi filtresi: kendi firmalarım, atanmamışlar ya da bir uzman */
export type IsgFirmFilter = "all" | "mine" | "unassigned" | number;

export type IsgCalendarFirm = IsgFirm & {
  /** Uzmanın kendi takvimi için verdiği kısa ad; yoksa ortak ad görünür */
  nickname: string | null;
  /** Uzman firmanın kâğıt üzerindeki sorumlusu; listeyi etkilemez */
  isOwn: boolean;
  /** Uzmanın listesinde: gittiği firma */
  isListed: boolean;
  /** Firmanın sorumlu uzmanı (başka uzmanın firmasıysa gösterilir) */
  expertName: string | null;
  /** Bu ay takvime konan (gidilmedi hariç) ve gidilen ziyaret sayısı */
  plannedCount: number;
  doneCount: number;
};

export type IsgEntry = {
  id: number;
  expertId: number;
  /** "2026-12-01" */
  date: string;
  kind: IsgEntryKind;
  firmId: number | null;
  withPhysician: boolean;
  physicianName: string | null;
  status: IsgEntryStatus;
  note: string | null;
  sortOrder: number;
};

/** Uzmanın ayın planını yöneticiye gönderdiği kayıt */
export type IsgPlan = {
  id: number;
  submittedAt: string;
  submitCount: number;
  note: string | null;
  /** Gönderildikten sonra takvimde değişiklik yapıldı */
  changedAfterSubmit: boolean;
};

/** Kontrol tabloları (uzmanların Excel'indeki başlıklar) */
export type IsgCheckCategory =
  | "MUKERRER"
  | "OP_OLAN_BURADA_OLMAYAN"
  | "OP_BULUNAMAYAN"
  | "OP_FARKLI_UZMANDA"
  | "GIDEN_VE_ATALI"
  | "IPTAL";

/** Kontrol tablosuna uzmanın elle yazdığı satır */
export type IsgCheckNote = {
  id: number;
  category: IsgCheckCategory;
  firmId: number | null;
  /** Firma (ya da serbest satır) */
  text: string;
  /** İkinci sütun: açıklama */
  note: string | null;
};

export type IsgCalendar = {
  month: string;
  expert: { id: number; name: string } | null;
  plan: IsgPlan | null;
  entries: IsgEntry[];
  /** Gün başlığı: bölge (text) ve kiminle (Bireysel / hekim adı) */
  dayNotes: IsgDayNote[];
  checkNotes: IsgCheckNote[];
  /** Kokpit'teki hekimler ("Dr. Ali KÖSE"): öneri listesi */
  physicians: string[];
  firms: IsgCalendarFirm[];
};

/** Takvime firma dışında eklenebilen gün işleri */
export const ISG_DAY_KINDS: {
  kind: Exclude<IsgEntryKind, "VISIT">;
  label: string;
}[] = [
  { kind: "OFFICE", label: "Ofis" },
  { kind: "HOME_OFFICE", label: "Home ofis" },
  { kind: "TRAINING", label: "Eğitim" },
  { kind: "LEAVE", label: "İzin / Tatil" },
  { kind: "OTHER", label: "Diğer" },
];

export const ISG_KIND_LABEL: Record<IsgEntryKind, string> = {
  VISIT: "Ziyaret",
  OFFICE: "Ofis",
  HOME_OFFICE: "Home ofis",
  TRAINING: "Eğitim",
  LEAVE: "İzin / Tatil",
  OTHER: "Diğer",
};

export const ISG_STATUS_LABEL: Record<IsgEntryStatus, string> = {
  PLANNED: "Planlandı",
  DONE: "Gidildi",
  MISSED: "Gidilmedi",
};

const withExpert = (
  params: Record<string, string>,
  expertId?: number | null,
) => {
  const query = new URLSearchParams(params);
  if (expertId) query.set("expertId", String(expertId));
  return query.toString();
};

/* ---------- Uzmanlar ---------- */

/** includeId: adla aranıp seçilen, henüz kaydı olmayan kişi de listede gelsin */
export function fetchIsgExperts(includeId?: number | null) {
  return apiFetch<{
    experts: IsgExpert[];
    canViewAll: boolean;
    canAssign: boolean;
    me: number;
  }>(`/isg/experts${includeId ? `?dahil=${includeId}` : ""}`);
}

export type IsgPerson = { id: number; name: string; title: string | null };

/** Yönetici: uzman listesinde olmayan kişiyi adıyla arar */
export async function searchIsgPeople(query: string) {
  const result = await apiFetch<{ people: IsgPerson[] }>(
    `/isg/people?${new URLSearchParams({ ara: query })}`,
  );
  return result.people;
}

/* ---------- Firmalar ---------- */

export async function fetchIsgFirms(filter: IsgFirmFilter = "all") {
  const query = filter === "all" ? "" : `?filtre=${filter}`;
  return apiFetch<{ firms: IsgFirmWithStats[]; physicians: string[] }>(
    `/isg/firms${query}`,
  );
}

/** Firmayı uzmanın listesine ekler; atama değişmez */
export async function listIsgFirm(id: number, expertId?: number | null) {
  await apiFetch(`/isg/firms/${id}/list`, {
    method: "POST",
    body: JSON.stringify(expertId ? { expertId } : {}),
  });
}

/** Firmayı uzmanın listesinden çıkarır; atama ve ziyaretler kalır */
export async function unlistIsgFirm(id: number, expertId?: number | null) {
  await apiFetch(
    `/isg/firms/${id}/list${expertId ? `?expertId=${expertId}` : ""}`,
    { method: "DELETE" },
  );
}

/** Uzmanın kendi takvimindeki kısa ad (boş = ortak ad); başkasında değişmez */
export async function setIsgNickname(
  id: number,
  shortName: string | null,
  expertId?: number | null,
) {
  await apiFetch(`/isg/firms/${id}/nickname`, {
    method: "PUT",
    body: JSON.stringify({ shortName, ...(expertId ? { expertId } : {}) }),
  });
}

/** Firmanın atamasını kaldırır (atama izni); takvimdeki ziyaretleri kalır */
export function releaseIsgFirm(id: number) {
  return apiFetch<{ upcomingVisits: number }>(`/isg/firms/${id}/release`, {
    method: "POST",
  });
}

/** Uzmanın eklediği firma Kokpit'ten gelen firmaya benziyor: "Aynı firma mı?" */
export type IsgFirmMatch = {
  id: number;
  /** Uzmanın eklediği */
  firm: { id: number; name: string; displayName: string };
  /** Kokpit'ten gelen */
  official: {
    id: number;
    name: string;
    displayName: string;
    district: string | null;
  };
};

export async function fetchIsgFirmMatches(expertId?: number | null) {
  const query = expertId ? `?uzman=${expertId}` : "";
  const result = await apiFetch<{ matches: IsgFirmMatch[] }>(
    `/isg/firm-matches${query}`,
  );
  return result.matches;
}

/** true: aynı firma (kayıtlar birleşir, uzmanın kısa adı kalır); false: farklı firma */
export function answerIsgFirmMatch(id: number, same: boolean) {
  return apiFetch<{ merged: boolean }>(`/isg/firm-matches/${id}/answer`, {
    method: "POST",
    body: JSON.stringify({ same }),
  });
}

/** Uzmanın eklediği firmayı Kokpit'ten gelmiş firmayla elle eşleştirir */
export function linkIsgFirm(id: number, officialFirmId: number) {
  return apiFetch<{ merged: boolean }>(`/isg/firms/${id}/link`, {
    method: "POST",
    body: JSON.stringify({ officialFirmId }),
  });
}

export type IsgFirmSearchResult = {
  id: number;
  name: string;
  displayName: string;
  district: string | null;
  expertId: number | null;
  expertName: string | null;
  /** Kokpit kaydına bağlı (haftalık aktarımla gelen) firma */
  official: boolean;
};

/** Bütün listede arama (verilen uzmanın kendi firmaları hariç) */
export async function searchIsgFirms(
  query: string,
  excludeExpertId?: number | null,
) {
  const params = new URLSearchParams({ q: query });
  if (excludeExpertId) params.set("haric", String(excludeExpertId));
  const result = await apiFetch<{ firms: IsgFirmSearchResult[] }>(
    `/isg/firms/search?${params}`,
  );
  return result.firms;
}

/** Giden uzmanı seçer (null = seçimi kaldır); firma onun listesine eklenir */
export function setIsgVisitor(firmIds: number[], expertId: number | null) {
  return apiFetch<IsgFirmsChanged>("/isg/firms/visitor", {
    method: "POST",
    body: JSON.stringify({ firmIds, expertId }),
  });
}

/** Firmaların işyeri hekimi (null = boşalt) */
export function setIsgPhysician(
  firmIds: number[],
  physicianName: string | null,
) {
  return apiFetch<IsgFirmsChanged>("/isg/firms/physician", {
    method: "POST",
    body: JSON.stringify({ firmIds, physicianName }),
  });
}

/** Yönetici: seçilen firmaları uzmana atar (null = atamayı kaldır) */
export function assignIsgFirms(
  firmIds: number[],
  expertId: number | null,
  /** Giden uzman da bu kişi olsun */
  alsoVisitor = false,
) {
  return apiFetch<IsgFirmsChanged>("/isg/firms/assign", {
    method: "POST",
    body: JSON.stringify({ firmIds, expertId, alsoVisitor }),
  });
}

/** Son değişikliği geri alır; o arada başkasının değiştirdiği firma atlanır */
export function restoreIsgFirms(changes: IsgFirmChange[]) {
  return apiFetch<{ updated: number; skipped: number }>("/isg/firms/restore", {
    method: "POST",
    body: JSON.stringify({ changes }),
  });
}

/** Firmada ne, neyden neye değişti; "Geri al" bunu geri gönderir */
export type IsgFirmChange = {
  firmId: number;
  field: "expert" | "visitor" | "physician";
  from: number | string | null;
  to: number | string | null;
  lists?: { expertId: number; listed: boolean }[];
};
type IsgFirmsChanged = { updated: number; changes: IsgFirmChange[] };

export type IsgOsgbImportPreview = {
  /** Listeye yeni eklenecek firma sayısı */
  newCount: number;
  /** Listede elle eklenmiş, Kokpit kaydına bağlanacak firmalar */
  links: { firmName: string; customerName: string }[];
  /** Listede zaten Kokpit kaydına bağlı firma sayısı */
  alreadyInList: number;
  /** Eşleşen birim adları (örn. "AKKAŞ OSGB") */
  units: { name: string; count: number }[];
  sample: string[];
};

export function previewIsgOsgbImport() {
  return apiFetch<IsgOsgbImportPreview>("/isg/firms/osgb-import");
}

export function importIsgOsgbFirms() {
  return apiFetch<{ created: number; linked: number; suggested: number }>(
    "/isg/firms/osgb-import",
    { method: "POST" },
  );
}

export type IsgFirmInput = {
  shortName?: string | null;
  customerId?: number | null;
  district?: string | null;
  physicianName?: string | null;
  monthlyVisits?: number;
  note?: string | null;
};

/** Birden çok ad verilirse toplu eklenir; listede zaten olanlar atlanır */
export function createIsgFirms(
  input: IsgFirmInput & {
    names: string[];
    expertId?: number | null;
    /** Takvimden ekleme: atanmaz, uzmanın listesine girer */
    list?: boolean;
  },
) {
  // claimed: firma zaten varmış; yenisi açılmadı, listeye eklendi
  return apiFetch<{
    created: number;
    claimed: number;
    skipped: string[];
    firmIds: number[];
  }>("/isg/firms", {
    method: "POST",
    body: JSON.stringify({ ...input, expertId: input.expertId ?? undefined }),
  });
}

export async function updateIsgFirm(
  id: number,
  input: IsgFirmInput & {
    name?: string;
    status?: IsgFirmStatus;
    expertId?: number | null;
  },
) {
  const result = await apiFetch<{ firm: IsgFirm }>(`/isg/firms/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return result.firm;
}

export async function deleteIsgFirm(id: number) {
  await apiFetch<null>(`/isg/firms/${id}`, { method: "DELETE" });
}

/* ---------- Takvim ---------- */

export function fetchIsgCalendar(month: string, expertId?: number | null) {
  return apiFetch<IsgCalendar>(
    `/isg/calendar?${withExpert({ month }, expertId)}`,
  );
}

export async function createIsgEntry(input: {
  expertId?: number | null;
  date: string;
  kind: IsgEntryKind;
  firmId?: number | null;
  withPhysician?: boolean;
  physicianName?: string | null;
  note?: string | null;
}) {
  const result = await apiFetch<{ entry: IsgEntry }>("/isg/entries", {
    method: "POST",
    body: JSON.stringify({ ...input, expertId: input.expertId ?? undefined }),
  });
  return result.entry;
}

export async function updateIsgEntry(
  id: number,
  input: Partial<{
    date: string;
    status: IsgEntryStatus;
    withPhysician: boolean;
    physicianName: string | null;
    note: string | null;
    sortOrder: number;
  }>,
) {
  const result = await apiFetch<{ entry: IsgEntry }>(`/isg/entries/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return result.entry;
}

export async function deleteIsgEntry(id: number) {
  await apiFetch<null>(`/isg/entries/${id}`, { method: "DELETE" });
}

export type IsgDayNote = {
  date: string;
  text: string;
  companion: string | null;
};

/** Gönderilmeyen alan (text ya da companion) değişmez */
export async function saveIsgDayNote(input: {
  expertId?: number | null;
  date: string;
  text?: string;
  companion?: string;
}) {
  const result = await apiFetch<{ note: IsgDayNote }>(
    "/isg/calendar/day-notes",
    {
      method: "PUT",
      body: JSON.stringify({ ...input, expertId: input.expertId ?? undefined }),
    },
  );
  return result.note;
}

/** from ayının planı month ayına kopyalanır */
export function copyIsgMonth(input: {
  expertId?: number | null;
  month: string;
  from: string;
}) {
  return apiFetch<{
    copied: number;
    /** Hedef ayda karşılığı olmayan günler (5. hafta) */
    skipped: number;
    /** Hedef ayda o günde zaten olanlar */
    existing: number;
    undo: IsgImportUndo;
  }>("/isg/calendar/copy-previous", {
    method: "POST",
    body: JSON.stringify({ ...input, expertId: input.expertId ?? undefined }),
  });
}

/* ---------- Excel'den yükle ---------- */

/** Excel'deki bir firma adı için karar */
export type IsgImportChoice =
  | { key: string; action: "firm"; firmId: number }
  | { key: string; action: "new"; name?: string }
  /** Dosyadaki başka bir adın farklı yazımı */
  | { key: string; action: "same"; as: string }
  | { key: string; action: "skip" };

export type IsgImportFirmOption = {
  id: number;
  displayName: string;
  name: string;
  expertName: string | null;
  own: boolean;
};

export type IsgImportName = {
  key: string;
  /** Excel'de yazan ad */
  name: string;
  dates: string[];
  /** MATCHED: kesin · CHECK: öneri seçili, bakılmalı · CHOOSE: seçim gerekiyor · NEW: listede yok */
  state: "MATCHED" | "CHECK" | "CHOOSE" | "NEW";
  /** Excel'deki renkli işaretler (hangi kontrol tablosunun rengi) */
  marks: IsgCheckCategory[];
  reason: string | null;
  choice: IsgImportChoice | null;
  options: IsgImportFirmOption[];
  sameAs: { key: string; name: string }[];
  canCreate: boolean;
};

export type IsgImportPreview = {
  title: string;
  month: string;
  expertName: string;
  /** Dosyanın başlığında seçili uzmanın adı geçmiyor */
  otherExpert: boolean;
  visits: number;
  dayWorks: number;
  checks: number;
  /** Bu ay takvimde şimdiden olan kayıt sayısı */
  existing: number;
  names: IsgImportName[];
  warnings: string[];
};

export type IsgImportUndo = {
  entryIds: number[];
  checkNoteIds: number[];
  createdFirmIds: number[];
  claimedFirmIds: number[];
  listedFirmIds?: number[];
  noteDates: string[];
  /** Eski yüklemelerde ortak ada yazılırdı */
  shortNames?: { firmId: number; shortName: string }[];
  /** Uzmanın takvimine Excel'den alınan kısa adlar */
  nicknames?: { firmId: number; shortName: string }[];
};

export type IsgImportResult = {
  visits: number;
  dayWorks: number;
  existing: number;
  skipped: number;
  createdFirms: number;
  checks: number;
  /** Kısa adı Excel'deki yazım olan firma sayısı */
  shortNames: number;
  undo: IsgImportUndo;
};

type IsgImportInput = { expertId?: number | null; month: string; file: File };

function importForm({ expertId, month, file }: IsgImportInput) {
  const body = new FormData();
  body.append("month", month);
  if (expertId) body.append("expertId", String(expertId));
  body.append("file", file);
  return body;
}

/** Hiçbir şey yazılmaz; hangi firmanın neyle eşleştiği döner */
export function previewIsgImport(input: IsgImportInput) {
  return apiFetch<IsgImportPreview>("/isg/calendar/import", {
    method: "POST",
    body: importForm(input),
  });
}

export function runIsgImport(
  input: IsgImportInput & {
    choices: IsgImportChoice[];
    /** Gidilen firmalar uzmanın listesine de eklensin (atama değildir) */
    list: boolean;
    /** Eşleşmeyen firmalar sorulmaz, Excel'deki adıyla uzmanın listesine yazılır */
    quick?: boolean;
  },
) {
  const body = importForm(input);
  if (input.quick) body.append("quick", "1");
  body.append("choices", JSON.stringify(input.choices));
  body.append("list", input.list ? "1" : "0");
  return apiFetch<IsgImportResult>("/isg/calendar/import", {
    method: "POST",
    body,
  });
}

/** Son yüklemeyi ya da ay kopyasını geri alır (gidildi işaretlenen kayıtlar kalır) */
export function undoIsgImport(input: {
  expertId?: number | null;
  month: string;
  undo: IsgImportUndo;
}) {
  return apiFetch<{ deleted: number }>("/isg/calendar/import/undo", {
    method: "POST",
    body: JSON.stringify({ ...input, expertId: input.expertId ?? undefined }),
  });
}

/** Yönetici: bir uzmanın gününü başka uzmana / güne taşır (kaynaktan silinir) */
export function moveIsgDay(input: {
  fromExpertId: number;
  fromDate: string;
  toExpertId: number;
  toDate: string;
  entryIds?: number[];
}) {
  return apiFetch<{ moved: number; merged: number }>("/isg/calendar/move-day", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/* ---------- Plan gönderimi ve Plan Takibi ---------- */

/** Plan gönderilince / yönetici görünce menü rozeti yenilensin */
export const ISG_PLANS_CHANGED_EVENT = "isg-plans:changed";

function notifyPlansChanged() {
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(ISG_PLANS_CHANGED_EVENT));
}

export async function submitIsgPlan(input: {
  expertId?: number | null;
  month: string;
  note?: string | null;
}) {
  const result = await apiFetch<{ plan: IsgPlan }>("/isg/plans/submit", {
    method: "POST",
    body: JSON.stringify({ ...input, expertId: input.expertId ?? undefined }),
  });
  notifyPlansChanged();
  return result.plan;
}

/** Yöneticinin henüz açmadığı gönderilmiş planlar; yönetici değilse 0 */
export async function fetchUnseenIsgPlanCount(): Promise<number> {
  const result = await apiFetch<{ count: number }>("/isg/plans/unseen-count");
  return result.count;
}

export async function markIsgPlanSeen(planId: number) {
  await apiFetch<null>(`/isg/plans/${planId}/seen`, { method: "POST" });
  notifyPlansChanged();
}

export type IsgOverviewRow = {
  expert: { id: number; name: string; isActive: boolean };
  activeFirms: number;
  requiredVisits: number;
  plannedVisits: number;
  doneVisits: number;
  missedVisits: number;
  /** Bu ay gereken sayıda planlanmamış firma */
  missingFirms: number;
  plan: IsgPlan | null;
  /** Yönetici bu gönderimi henüz açmadı */
  unseen: boolean;
};

export type IsgFirmOverviewRow = {
  id: number;
  name: string;
  displayName: string;
  district: string | null;
  monthlyVisits: number;
  ended: boolean;
  unregistered: boolean;
  expert: { id: number; name: string } | null;
  visits: {
    date: string;
    status: IsgEntryStatus;
    withPhysician: boolean;
    /** Firmanın uzmanından başka biri gittiyse adı */
    by: string | null;
  }[];
  planned: number;
};

export function fetchIsgFirmsOverview(month: string) {
  return apiFetch<{ month: string; rows: IsgFirmOverviewRow[] }>(
    `/isg/plans/firms?${new URLSearchParams({ month })}`,
  );
}

export function fetchIsgOverview(month: string) {
  return apiFetch<{ month: string; rows: IsgOverviewRow[] }>(
    `/isg/plans/overview?${new URLSearchParams({ month })}`,
  );
}

/** Aylık programı Excel olarak indirir (takvimle aynı düzende) */
export function downloadIsgExcel(month: string, expertId?: number | null) {
  return downloadIsgFile("xlsx", month, expertId);
}

/** Aylık programı PDF olarak indirir (A4 yatay; takvim ve kontrol tabloları) */
export function downloadIsgPdf(month: string, expertId?: number | null) {
  return downloadIsgFile("pdf", month, expertId);
}

async function downloadIsgFile(
  type: "xlsx" | "pdf",
  month: string,
  expertId?: number | null,
) {
  let response: Response;
  try {
    const token = getAccessToken();
    response = await fetch(
      `${API_URL}/isg/calendar/export.${type}?${withExpert({ month }, expertId)}`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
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
    throw new ApiError(
      data?.message ?? "Dosya indirilemedi.",
      response.status,
      data?.code,
    );
  }
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const fileName = match
    ? decodeURIComponent(match[1])
    : `Ziyaret programı ${month}.${type}`;

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/* ---------- Kontrol tablolarına elle yazılan satırlar ---------- */

export async function addIsgCheckNote(input: {
  expertId?: number | null;
  month: string;
  category: IsgCheckCategory;
  firmId?: number | null;
  text: string;
  note?: string | null;
}) {
  const result = await apiFetch<{ note: IsgCheckNote }>("/isg/check-notes", {
    method: "POST",
    body: JSON.stringify({ ...input, expertId: input.expertId ?? undefined }),
  });
  return result.note;
}

export async function updateIsgCheckNote(id: number, note: string | null) {
  const result = await apiFetch<{ note: IsgCheckNote }>(
    `/isg/check-notes/${id}`,
    {
      method: "PATCH",
      body: JSON.stringify({ note }),
    },
  );
  return result.note;
}

export async function deleteIsgCheckNote(id: number) {
  await apiFetch<null>(`/isg/check-notes/${id}`, { method: "DELETE" });
}
