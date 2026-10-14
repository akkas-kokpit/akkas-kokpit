import { ApiError, apiFetch } from "@/lib/api";
import { addDays } from "@/lib/daily-entries";
/**
 * Backend hazır olana kadar örnek verilerle çalışır.
 * Backend tamamlanınca false yapılacak.
 */
const USE_MOCK = true;

export type ReportStatus = "DRAFT" | "SUBMITTED";

export type ReportVehicle = {
  plate: string;
  brandModel: string;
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
  readBy: ReportReader[];
  attachments: ReportAttachment[];
};

export type MyReportDay = {
  date: string;
  today: string;
  isLocked: boolean;
  vehicle: ReportVehicle | null;
  report: DailyReport | null;
};

export type ReportInput = {
  reportDate: string;
  title: string;
  body: string;
};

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

/* ---------- İstekler ---------- */

export async function fetchMyReport(date?: string): Promise<MyReportDay> {
  if (USE_MOCK) return mock.fetchMyReport(date);

  const query = date ? `?date=${date}` : "";
  return apiFetch<MyReportDay>(`/daily-reports/me${query}`);
}

/** Taslak olarak kaydeder. Gönderilmiş rapor gönderilmiş olarak kalır. */
export async function saveMyReport(input: ReportInput): Promise<DailyReport> {
  if (USE_MOCK) return mock.save(input, "DRAFT");

  const result = await apiFetch<{ report: DailyReport }>("/daily-reports/me", {
    method: "PUT",
    body: JSON.stringify(input),
  });
  return result.report;
}

/** Kaydeder ve yöneticilere gönderir. */
export async function submitMyReport(input: ReportInput): Promise<DailyReport> {
  if (USE_MOCK) return mock.save(input, "SUBMITTED");

  const result = await apiFetch<{ report: DailyReport }>(
    "/daily-reports/me/submit",
    { method: "POST", body: JSON.stringify(input) },
  );
  return result.report;
}

/** Dosyayı ekler. Rapor henüz yoksa taslak olarak oluşturulur. */
export async function uploadReportAttachment(
  reportDate: string,
  file: File,
): Promise<DailyReport> {
  if (USE_MOCK) return mock.uploadAttachment(reportDate, file);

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
  if (USE_MOCK) return mock.deleteAttachment(id);

  const result = await apiFetch<{ report: DailyReport }>(
    `/daily-reports/me/attachments/${id}`,
    { method: "DELETE" },
  );
  return result.report;
}

/** Biçimli rapor metnindeki düz yazı. Karakter sınırı ve boşluk kontrolü için. */
export function htmlToPlainText(html: string): string {
  if (!html) return "";
  if (typeof window === "undefined") return html.replace(/<[^>]*>/g, " ");
  return (
    new DOMParser().parseFromString(html, "text/html").body.textContent ?? ""
  );
}

/* ---------- Örnek veri (backend gelince silinecek) ---------- */

const MOCK_VEHICLE: ReportVehicle = {
  plate: "34 AK 120",
  brandModel: "Hyundai i20",
};

const mockReports = new Map<string, DailyReport>();
let mockNextId = 1;
let mockNextAttachmentId = 1;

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

function lockedError(): ApiError {
  return new ApiError(
    "Yalnızca bugünün raporu değiştirilebilir.",
    409,
    "REPORT_LOCKED",
  );
}

function emptyDraft(reportDate: string, now: string): DailyReport {
  return {
    id: mockNextId++,
    reportDate,
    title: "",
    body: "",
    status: "DRAFT",
    submittedAt: null,
    updatedAt: now,
    vehicle: MOCK_VEHICLE,
    readBy: [],
    attachments: [],
  };
}

const mock = {
  async fetchMyReport(date?: string): Promise<MyReportDay> {
    await wait();
    const today = istanbulToday();
    const target = date ?? today;

    return {
      date: target,
      today,
      isLocked: target < today,
      vehicle: MOCK_VEHICLE,
      report: mockReports.get(target) ?? null,
    };
  },

  async save(input: ReportInput, status: ReportStatus): Promise<DailyReport> {
    await wait();

    if (input.reportDate !== istanbulToday()) throw lockedError();

    const now = new Date().toISOString();
    const existing =
      mockReports.get(input.reportDate) ?? emptyDraft(input.reportDate, now);
    const nextStatus: ReportStatus =
      existing.status === "SUBMITTED" ? "SUBMITTED" : status;

    const report: DailyReport = {
      ...existing,
      title: input.title,
      body: input.body,
      status: nextStatus,
      submittedAt:
        nextStatus === "SUBMITTED" ? (existing.submittedAt ?? now) : null,
      updatedAt: now,
    };

    mockReports.set(input.reportDate, report);
    return report;
  },

  async uploadAttachment(reportDate: string, file: File): Promise<DailyReport> {
    await wait(600);

    if (reportDate !== istanbulToday()) throw lockedError();

    const now = new Date().toISOString();
    const report = mockReports.get(reportDate) ?? emptyDraft(reportDate, now);
    const problem = validateAttachment(file, report.attachments.length);

    if (problem) throw new ApiError(problem, 400, "INVALID_ATTACHMENT");

    const attachment: ReportAttachment = {
      id: mockNextAttachmentId++,
      fileName: file.name,
      size: file.size,
      mimeType: file.type,
      url: URL.createObjectURL(file),
      uploadedAt: now,
    };

    const updated: DailyReport = {
      ...report,
      attachments: [...report.attachments, attachment],
      updatedAt: now,
    };

    mockReports.set(reportDate, updated);
    return updated;
  },

  async deleteAttachment(id: number): Promise<DailyReport> {
    await wait();

    for (const report of mockReports.values()) {
      const target = report.attachments.find((item) => item.id === id);
      if (!target) continue;

      if (report.reportDate !== istanbulToday()) throw lockedError();

      URL.revokeObjectURL(target.url);

      const updated: DailyReport = {
        ...report,
        attachments: report.attachments.filter((item) => item.id !== id),
        updatedAt: new Date().toISOString(),
      };

      mockReports.set(report.reportDate, updated);
      return updated;
    }

    throw new ApiError("Dosya bulunamadı.", 404, "NOT_FOUND");
  },
};

/* ---------- Raporlar (Erkan Bey ve yöneticiler) ---------- */

export type ReportAuthor = {
  id: number;
  firstName: string;
  lastName: string;
  phone: string | null;
};

export type TeamReport = DailyReport & {
  author: ReportAuthor;
  isReadByMe: boolean;
};

export type ReportsOverview = {
  date: string;
  today: string;
  /** Yalnızca gönderilmiş raporlar. Taslaklar yöneticilere görünmez. */
  reports: TeamReport[];
  /** O gün rapor göndermemiş kişiler. */
  missing: ReportAuthor[];
};

export async function fetchReports(date?: string): Promise<ReportsOverview> {
  if (USE_MOCK) return teamMock.fetchReports(date);

  const query = date ? `?date=${date}` : "";
  return apiFetch<ReportsOverview>(`/daily-reports${query}`);
}

/** Raporu okundu olarak işaretler ve güncel halini döner. */
export async function markReportRead(id: number): Promise<TeamReport> {
  if (USE_MOCK) return teamMock.markRead(id);

  const result = await apiFetch<{ report: TeamReport }>(
    `/daily-reports/${id}/read`,
    { method: "POST" },
  );
  return result.report;
}

/* ---------- Raporlar için örnek veri (backend gelince silinecek) ---------- */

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

function toAuthor(person: MockPerson): ReportAuthor {
  return {
    id: person.id,
    firstName: person.firstName,
    lastName: person.lastName,
    phone: person.phone,
  };
}

/** "2026-10-14" + "14:31" → İstanbul saatine göre ISO zaman */
function istanbulIso(date: string, time: string): string {
  return new Date(`${date}T${time}:00+03:00`).toISOString();
}

function buildMockDay(date: string, today: string): TeamReport[] {
  if (date > today) return [];

  const isPast = date < today;
  const writers = isPast ? MOCK_PEOPLE.slice(0, 4) : MOCK_PEOPLE.slice(0, 3);
  const dayNumber = Number(date.replace(/-/g, ""));

  return writers.map((person, index) => {
    const sample = MOCK_SAMPLES[index % MOCK_SAMPLES.length];
    const submittedAt = istanbulIso(date, sample.time);

    return {
      id: dayNumber * 10 + index,
      reportDate: date,
      title: sample.title,
      body: sample.body,
      status: "SUBMITTED",
      submittedAt,
      updatedAt: submittedAt,
      vehicle: person.vehicle,
      readBy: isPast
        ? [{ ...MOCK_ME, readAt: istanbulIso(date, "17:30") }]
        : [],
      attachments: [],
      author: toAuthor(person),
      isReadByMe: isPast,
    };
  });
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
  if (USE_MOCK) return myHistoryMock.recent();

  const result = await apiFetch<{ reports: MyReportSummary[] }>(
    "/daily-reports/me/recent",
  );
  return result.reports;
}

/* ---------- Geçmiş raporlar için örnek veri (backend gelince silinecek) ---------- */

let myHistorySeeded = false;

function seedMyHistory(today: string) {
  if (myHistorySeeded) return;
  myHistorySeeded = true;

  const samples: {
    daysAgo: number;
    status: ReportStatus;
    readers: string[];
    sample: (typeof MOCK_SAMPLES)[number];
  }[] = [
    {
      daysAgo: 1,
      status: "SUBMITTED",
      readers: ["Yaşar Test", "Erkan Akkaş"],
      sample: MOCK_SAMPLES[2],
    },
    {
      daysAgo: 2,
      status: "SUBMITTED",
      readers: ["Erkan Akkaş"],
      sample: MOCK_SAMPLES[1],
    },
    { daysAgo: 4, status: "DRAFT", readers: [], sample: MOCK_SAMPLES[0] },
  ];

  for (const item of samples) {
    const date = addDays(today, -item.daysAgo);
    if (mockReports.has(date)) continue;

    const submittedAt =
      item.status === "SUBMITTED" ? istanbulIso(date, item.sample.time) : null;

    mockReports.set(date, {
      id: mockNextId++,
      reportDate: date,
      title: item.sample.title,
      body: item.sample.body,
      status: item.status,
      submittedAt,
      updatedAt: submittedAt ?? istanbulIso(date, "16:00"),
      vehicle: MOCK_VEHICLE,
      readBy: item.readers.map((fullName, index) => ({
        userId: 200 + index,
        fullName,
        readAt: istanbulIso(date, "18:00"),
      })),
      attachments: [],
    });
  }
}

const myHistoryMock = {
  async recent(): Promise<MyReportSummary[]> {
    await wait();
    const today = istanbulToday();
    seedMyHistory(today);

    const since = addDays(today, -30);

    return [...mockReports.values()]
      .filter((report) => report.reportDate >= since)
      .sort((a, b) => b.reportDate.localeCompare(a.reportDate))
      .map((report) => ({
        id: report.id,
        reportDate: report.reportDate,
        title: report.title,
        status: report.status,
        submittedAt: report.submittedAt,
        readCount: report.readBy.length,
        attachmentCount: report.attachments.length,
      }));
  },
};
/* ---------- Canlı yenilenme denemesi (backend gelince silinecek) ---------- */

let mockTodayFirstSeen: number | null = null;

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

  const sample = MOCK_SAMPLES[3];
  const submittedAt = new Date().toISOString();

  teamReports.set(today, [
    ...list,
    {
      id: Number(today.replace(/-/g, "")) * 10 + 9,
      reportDate: today,
      title: sample.title,
      body: sample.body,
      status: "SUBMITTED",
      submittedAt,
      updatedAt: submittedAt,
      vehicle: person.vehicle,
      readBy: [],
      attachments: [],
      author: toAuthor(person),
      isReadByMe: false,
    },
  ]);
}
