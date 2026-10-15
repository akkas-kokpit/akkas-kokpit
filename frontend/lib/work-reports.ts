import { ApiError, apiFetch } from "@/lib/api";

/**
 * Backend'i henüz yazılmamış bölümler.
 * İlgili backend adımı bitince bu değerler değiştirilecek.
 */
const MOCK_TEAM_REPORTS = true;
const ATTACHMENTS_READY = false;

export type ReportStatus = "DRAFT" | "SUBMITTED";

export type ReportVehicle = {
  plate: string;
  brandModel: string;
};

export type PersonItem = {
  id: number;
  firstName: string;
  lastName: string;
};

export type ReportReader = {
  userId: number;
  fullName: string;
  readAt: string;
};

export type ReportAttachment = {
  id: number;
  fileName: string;
  size: number;
  mimeType: string;
  url: string;
  uploadedAt: string;
};

export type DailyReport = {
  id: number;
  reportDate: string;
  title: string;
  body: string;
  status: ReportStatus;
  submittedAt: string | null;
  updatedAt: string;
  vehicle: ReportVehicle | null;
  recipients: PersonItem[];
  readBy: ReportReader[];
  attachments: ReportAttachment[];
};

export type MyReportDay = {
  date: string;
  today: string;
  isLocked: boolean;
  vehicle: ReportVehicle | null;
  report: DailyReport | null;
  /** Bugünün raporu yoksa: en son gönderilen raporun alıcıları */
  suggestedRecipients: PersonItem[];
};

export type ReportInput = {
  reportDate: string;
  title: string;
  body: string;
  recipientIds: number[];
};

export function personName(person: PersonItem): string {
  return `${person.firstName} ${person.lastName}`;
}

/* ---------- Dosya kuralları ---------- */

export const ATTACHMENT_MAX_SIZE = 10 * 1024 * 1024;
export const ATTACHMENT_MAX_COUNT = 10;

const ATTACHMENT_EXTENSIONS = [
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "jpg",
  "jpeg",
  "png",
  "webp",
];

export const ATTACHMENT_ACCEPT = ATTACHMENT_EXTENSIONS.map(
  (ext) => `.${ext}`,
).join(",");

/** Dosya eklenemiyorsa nedenini, eklenebiliyorsa null döner. */
export function validateAttachment(
  file: File,
  currentCount: number,
): string | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";

  if (!ATTACHMENT_EXTENSIONS.includes(extension)) {
    return `"${file.name}" eklenemedi. Yalnızca PDF, Word, Excel ve görsel dosyaları eklenebilir.`;
  }
  if (file.size > ATTACHMENT_MAX_SIZE) {
    return `"${file.name}" eklenemedi. Dosya 10 MB'tan büyük.`;
  }
  if (currentCount >= ATTACHMENT_MAX_COUNT) {
    return `Bir rapora en fazla ${ATTACHMENT_MAX_COUNT} dosya eklenebilir.`;
  }
  return null;
}

/** "48 KB" ya da "2,4 MB" */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toLocaleString("tr-TR", {
    maximumFractionDigits: 1,
  })} MB`;
}

/** Biçimli rapor metnindeki düz yazı. Karakter sınırı ve boşluk kontrolü için. */
export function htmlToPlainText(html: string): string {
  if (!html) return "";
  if (typeof window === "undefined") return html.replace(/<[^>]*>/g, " ");
  return (
    new DOMParser().parseFromString(html, "text/html").body.textContent ?? ""
  );
}

/* ---------- Günlük raporum ---------- */

export async function fetchMyReport(date?: string): Promise<MyReportDay> {
  const query = date ? `?date=${date}` : "";
  return apiFetch<MyReportDay>(`/daily-reports/me${query}`);
}

/** Raporun gönderilebileceği kişiler */
export async function fetchRecipientOptions(): Promise<PersonItem[]> {
  const result = await apiFetch<{ people: PersonItem[] }>(
    "/daily-reports/me/recipient-options",
  );
  return result.people;
}

/** Taslak olarak kaydeder. Gönderilmiş rapor gönderilmiş olarak kalır. */
export async function saveMyReport(input: ReportInput): Promise<DailyReport> {
  const result = await apiFetch<{ report: DailyReport }>("/daily-reports/me", {
    method: "PUT",
    body: JSON.stringify(input),
  });
  return result.report;
}

/** Kaydeder ve seçilen kişilere gönderir. */
export async function submitMyReport(input: ReportInput): Promise<DailyReport> {
  const result = await apiFetch<{ report: DailyReport }>(
    "/daily-reports/me/submit",
    { method: "POST", body: JSON.stringify(input) },
  );
  return result.report;
}

function attachmentsNotReady(): ApiError {
  return new ApiError(
    "Dosya ekleme bir sonraki adımda etkinleşecek.",
    501,
    "NOT_READY",
  );
}

/** Dosyayı ekler. Rapor henüz yoksa taslak olarak oluşturulur. */
export async function uploadReportAttachment(
  reportDate: string,
  file: File,
): Promise<DailyReport> {
  if (!ATTACHMENTS_READY) throw attachmentsNotReady();

  const form = new FormData();
  form.append("reportDate", reportDate);
  form.append("file", file);

  const result = await apiFetch<{ report: DailyReport }>(
    "/daily-reports/me/attachments",
    { method: "POST", body: form },
  );
  return result.report;
}

export async function deleteReportAttachment(id: number): Promise<DailyReport> {
  if (!ATTACHMENTS_READY) throw attachmentsNotReady();

  const result = await apiFetch<{ report: DailyReport }>(
    `/daily-reports/me/attachments/${id}`,
    { method: "DELETE" },
  );
  return result.report;
}

/* ---------- Geçmiş raporlarım ---------- */

export type MyReportSummary = {
  id: number;
  reportDate: string;
  title: string;
  status: ReportStatus;
  submittedAt: string | null;
  readCount: number;
  attachmentCount: number;
};

/** Son 30 günün raporları, yeniden eskiye. */
export async function fetchMyRecentReports(): Promise<MyReportSummary[]> {
  const result = await apiFetch<{ reports: MyReportSummary[] }>(
    "/daily-reports/me/recent",
  );
  return result.reports;
}

/* ---------- Gelen raporlar ---------- */

export type ReportAuthor = PersonItem & {
  phone: string | null;
};

export type TeamReport = DailyReport & {
  author: ReportAuthor;
  isReadByMe: boolean;
};

export type ReportsOverview = {
  date: string;
  today: string;
  /** Yalnızca gönderilmiş raporlar. Taslaklar görünmez. */
  reports: TeamReport[];
  /** O gün rapor göndermemiş kişiler. */
  missing: ReportAuthor[];
};

export async function fetchReports(date?: string): Promise<ReportsOverview> {
  if (MOCK_TEAM_REPORTS) return teamMock.fetchReports(date);

  const query = date ? `?date=${date}` : "";
  return apiFetch<ReportsOverview>(`/daily-reports${query}`);
}

/** Raporu okundu olarak işaretler ve güncel halini döner. */
export async function markReportRead(id: number): Promise<TeamReport> {
  if (MOCK_TEAM_REPORTS) return teamMock.markRead(id);

  const result = await apiFetch<{ report: TeamReport }>(
    `/daily-reports/${id}/read`,
    { method: "POST" },
  );
  return result.report;
}

/* ---------- Gelen raporlar için örnek veri (backend gelince silinecek) ---------- */

type MockPerson = ReportAuthor & { vehicle: ReportVehicle };

const MOCK_PEOPLE: MockPerson[] = [
  {
    id: 101,
    firstName: "Nazlı",
    lastName: "Test",
    phone: "05000000001",
    vehicle: { plate: "34 AK 120", brandModel: "Hyundai i20" },
  },
  {
    id: 102,
    firstName: "Murathan",
    lastName: "Test",
    phone: "05000000002",
    vehicle: { plate: "34 AK 245", brandModel: "Renault Clio" },
  },
  {
    id: 103,
    firstName: "Ezgi",
    lastName: "Test",
    phone: "05000000003",
    vehicle: { plate: "34 AK 318", brandModel: "Fiat Egea" },
  },
  {
    id: 104,
    firstName: "Yaşar",
    lastName: "Test",
    phone: "05000000004",
    vehicle: { plate: "34 AK 420", brandModel: "Toyota Corolla" },
  },
  {
    id: 105,
    firstName: "Deniz",
    lastName: "Test",
    phone: null,
    vehicle: { plate: "34 AK 512", brandModel: "Dacia Duster" },
  },
];

const MOCK_SAMPLES = [
  {
    time: "14:31",
    title: "Dudullu ve İMES saha ziyaretleri",
    body: "<p><strong>Dudullu:</strong> Firma görüşmesi tamamlandı, evraklar teslim edildi.</p><p><strong>İMES:</strong> Keşif yapıldı, ölçüler alındı.</p><ul><li><p>Teklif için ölçüler yarın iletilecek</p></li><li><p>Sigorta siparişi verilmeli</p></li></ul>",
  },
  {
    time: "11:40",
    title: "Tuzla evrak teslimi",
    body: "<p>Tuzla'daki firmaya imzalı evraklar teslim edildi. Dönüşte <em>Pendik</em> şubesine uğrandı.</p>",
  },
  {
    time: "09:58",
    title: "Ümraniye firma görüşmesi",
    body: "<p>Ümraniye'de yeni proje için ilk görüşme yapıldı.</p><ol><li><p>Fiyat listesi gönderilecek</p></li><li><p>Haftaya ikinci toplantı planlandı</p></li></ol>",
  },
  {
    time: "13:05",
    title: "Ekip haftalık durum",
    body: "<p>Araç bakım planı güncellendi. <strong>34 AK 512</strong> plakalı araç perşembe servise gidecek.</p>",
  },
];

const MOCK_ME = { userId: 1, fullName: "Erkan Akkaş" };

const teamReports = new Map<string, TeamReport[]>();
let mockTodayFirstSeen: number | null = null;

function wait(ms = 300): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** İstanbul saatine göre bugün: "2026-10-14" */
function istanbulToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** "2026-10-14" + "14:31" → İstanbul saatine göre ISO zaman */
function istanbulIso(date: string, time: string): string {
  return new Date(`${date}T${time}:00+03:00`).toISOString();
}

function toAuthor(person: MockPerson): ReportAuthor {
  return {
    id: person.id,
    firstName: person.firstName,
    lastName: person.lastName,
    phone: person.phone,
  };
}

function mockReport(
  person: MockPerson,
  sample: (typeof MOCK_SAMPLES)[number],
  date: string,
  id: number,
  submittedAt: string,
  isRead: boolean,
): TeamReport {
  return {
    id,
    reportDate: date,
    title: sample.title,
    body: sample.body,
    status: "SUBMITTED",
    submittedAt,
    updatedAt: submittedAt,
    vehicle: person.vehicle,
    recipients: [],
    readBy: isRead ? [{ ...MOCK_ME, readAt: istanbulIso(date, "17:30") }] : [],
    attachments: [],
    author: toAuthor(person),
    isReadByMe: isRead,
  };
}

function buildMockDay(date: string, today: string): TeamReport[] {
  if (date > today) return [];

  const isPast = date < today;
  const writers = isPast ? MOCK_PEOPLE.slice(0, 4) : MOCK_PEOPLE.slice(0, 3);
  const dayNumber = Number(date.replace(/-/g, ""));

  return writers.map((person, index) => {
    const sample = MOCK_SAMPLES[index % MOCK_SAMPLES.length];
    return mockReport(
      person,
      sample,
      date,
      dayNumber * 10 + index,
      istanbulIso(date, sample.time),
      isPast,
    );
  });
}

/** Sayfa açıldıktan ~1 dakika sonra yeni bir rapor gelmiş gibi davranır. */
function simulateLiveReport(today: string) {
  const now = Date.now();

  if (mockTodayFirstSeen === null) {
    mockTodayFirstSeen = now;
    return;
  }

  if (now - mockTodayFirstSeen < 45_000) return;

  const list = teamReports.get(today) ?? [];
  const person = MOCK_PEOPLE[3];

  if (list.some((report) => report.author.id === person.id)) return;

  teamReports.set(today, [
    ...list,
    mockReport(
      person,
      MOCK_SAMPLES[3],
      today,
      Number(today.replace(/-/g, "")) * 10 + 9,
      new Date().toISOString(),
      false,
    ),
  ]);
}

const teamMock = {
  async fetchReports(date?: string): Promise<ReportsOverview> {
    await wait();
    const today = istanbulToday();
    const target = date ?? today;

    if (!teamReports.has(target)) {
      teamReports.set(target, buildMockDay(target, today));
    }
    if (target === today) simulateLiveReport(today);

    const reports = teamReports.get(target) ?? [];
    const writerIds = new Set(reports.map((report) => report.author.id));
    const missing =
      target > today
        ? []
        : MOCK_PEOPLE.filter((person) => !writerIds.has(person.id)).map(
            toAuthor,
          );

    return {
      date: target,
      today,
      reports: [...reports].sort((a, b) =>
        (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""),
      ),
      missing,
    };
  },

  async markRead(id: number): Promise<TeamReport> {
    await wait(150);

    for (const [date, list] of teamReports) {
      const index = list.findIndex((report) => report.id === id);
      if (index === -1) continue;

      const current = list[index];
      if (current.isReadByMe) return current;

      const updated: TeamReport = {
        ...current,
        isReadByMe: true,
        readBy: [
          ...current.readBy,
          { ...MOCK_ME, readAt: new Date().toISOString() },
        ],
      };

      const next = [...list];
      next[index] = updated;
      teamReports.set(date, next);
      return updated;
    }

    throw new ApiError("Rapor bulunamadı.", 404, "NOT_FOUND");
  },
};