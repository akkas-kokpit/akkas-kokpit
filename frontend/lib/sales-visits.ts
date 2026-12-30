import { ApiError, apiFetch } from "@/lib/api";
import { validateAttachment } from "@/lib/work-reports";


const USE_MOCK = false;

/* ---------- Tipler ---------- */
export type MeetingType = "IN_PERSON" | "ONLINE" | "PHONE";

export const MEETING_TYPE_LABELS: Record<MeetingType, string> = {
  IN_PERSON: "Yüz yüze",
  ONLINE: "Online",
  PHONE: "Telefon",
};

/** Veritabanındaki bütün hizmetler (eski kayıtlarda görünenler dahil) */
export const ALL_SALES_SERVICES = [
  "YTB",
  "STS",
  "OSGB",
  "MARKA",
  "YURT_DISI_MARKA",
  "ISO",
  "CE_TSE",
  "KVKK",
  "KOSGEB",
  "KARBON",
  "PROJE",
  "PATENT",
  "DIGER",
] as const;

export type SalesService = (typeof ALL_SALES_SERVICES)[number];

/**
 * Formda seçilebilen hizmetler, ekrandaki sırasıyla.
 * CE-TSE artık seçilmiyor; eski ziyaretlerde etiketi görünmeye devam eder.
 * "Diğer" seçilince ne olduğu otherService alanına yazılır.
 */
export const SALES_SERVICES: SalesService[] = [
  "YTB",
  "STS",
  "OSGB",
  "MARKA",
  "YURT_DISI_MARKA",
  "ISO",
  "KVKK",
  "KOSGEB",
  "KARBON",
  "PROJE",
  "PATENT",
  "DIGER",
];

export const SERVICE_LABELS: Record<SalesService, string> = {
  YTB: "YTB",
  STS: "STS",
  OSGB: "OSGB",
  MARKA: "Marka",
  YURT_DISI_MARKA: "Yurt dışı marka",
  ISO: "ISO",
  CE_TSE: "CE-TSE",
  KVKK: "KVKK",
  KOSGEB: "KOSGEB",
  KARBON: "Karbon",
  PROJE: "Proje",
  PATENT: "Patent / faydalı model",
  DIGER: "Diğer",
};

/** Ziyarete eklenen dosya (teklif vb.) */
export type SalesVisitAttachment = {
  id: number;
  fileName: string;
  size: number;
  mimeType: string;
  /** Kısa süreli indirme adresi */
  url: string;
  uploadedAt: string;
};

/**
 * Dosya eklenemiyorsa nedenini, eklenebiliyorsa null döner.
 * Sayı sınırı yok; tür ve boyut kuralları rapor ekleriyle aynı (10 MB, program dosyası yok).
 */
export function validateVisitFile(file: File): string | null {
  return validateAttachment(file, 0);
}

export type PersonSummary = { id: number; firstName: string; lastName: string };

export type DayStatus = "DRAFT" | "SUBMITTED";

export type SalesVisit = {
  id: number;
  /** Ziyaretin günü: "2026-10-16" */
  date: string;
  /** Ziyaret saati (ISO) */
  visitedAt: string;
  rep: PersonSummary;
  firmName: string;
  meetingType?: MeetingType | null;
  address: string | null;
  employeeCount: number | null;
  contactName: string;
  contactTitle: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  potentialJobs: string | null;
  services: SalesService[];
  /** "Diğer" hizmet seçildiyse yazılan açıklama */
  otherService?: string | null;
  /** Eklenen dosyalar (teklif vb.) */
  attachments?: SalesVisitAttachment[];
  /** Yönetici ziyareti açtı mı */
  isRead: boolean;
};

export type VisitInput = {
  date: string;
  /** "14:30" */
  time: string;
  firmName: string;
  address: string | null;
  employeeCount: number | null;
  contactName: string;
  contactTitle: string | null;
  phone: string | null;
  email: string | null;
  meetingType?: MeetingType | null;
  notes: string | null;
  potentialJobs: string | null;
  services: SalesService[];
  otherService?: string | null;
  /** Firma listeden seçildiyse firma numarası (yoksa sunucu adla eşleştirir) */
  customerId?: number | null;
};

export type MyDay = {
  date: string;
  status: DayStatus;
  submittedAt: string | null;
  visits: SalesVisit[];
};

export type TeamMemberDay = {
  user: PersonSummary;
  /** NONE: o gün hiç ziyaret girilmedi */
  status: DayStatus | "NONE";
  visitCount: number;
  submittedAt: string | null;
  /** Aralık istendiyse: bu aralıkta gönderilmiş ziyaret sayısı */
  periodVisitCount?: number;
  /** Aralık istendiyse: bu aralıktaki son ziyaret günü */
  lastVisitDate?: string | null;
};


export const VISITS_CHANGED_EVENT = "sales-visits:changed";

/** Ziyaret girilmiş ama "Günü kapat ve gönder" denmemiş gün */
export type UnsentVisitDay = { date: string; visitCount: number };

/**
 * Bildirim: kendi gönderilmemiş ziyaret günlerim (eskiden yeniye).
 * Geçmiş günler hemen, bugün ise akşam 18:30'dan sonra gelir.
 */
export async function fetchUnsentDays(): Promise<UnsentVisitDay[]> {
  const result = await apiFetch<{ days: UnsentVisitDay[] }>(
    "/sales-visits/my-day/unsent",
  );
  return result.days;
}

/** Ziyaret eklenince / silinince / gün gönderilince bildirim sayıları yenilensin */
function notifyVisitsChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(VISITS_CHANGED_EVENT));
  }
}

/** Yönetici: henüz açılmamış ziyaret sayısı (menü rozeti) */
export async function fetchUnreadVisitCount(): Promise<number> {
  if (USE_MOCK) return mock.unreadCount();
  const result = await apiFetch<{ count: number }>(
    "/sales-visits/unread-count",
  );
  return result.count;
}



/* ---------- API ---------- */

export async function fetchMyDay(date: string): Promise<MyDay> {
  if (USE_MOCK) return mock.myDay(date);
  const result = await apiFetch<{ day: MyDay }>(
    `/sales-visits/my-day?${new URLSearchParams({ date })}`,
  );
  return result.day;
}

/** Geçmiş görüşme; dayStatus: o gün gönderilmiş mi */
export type PastVisit = SalesVisit & { dayStatus: DayStatus };

/**
 * Kendi görüşmelerim, en yeni üstte (sayfa sayfa). excludeDate: ekranda açık
 * olan gün; arama yapılırken o gün de aranır.
 */
export async function fetchMyPastVisits(options: {
  query?: string;
  excludeDate?: string;
  offset?: number;
}): Promise<{ visits: PastVisit[]; total: number }> {
  if (USE_MOCK) return { visits: [], total: 0 };
  const params = new URLSearchParams();
  if (options.query) params.set("q", options.query);
  if (options.excludeDate) params.set("exclude", options.excludeDate);
  if (options.offset) params.set("offset", String(options.offset));
  return apiFetch(`/sales-visits/mine?${params}`);
}

export async function createVisit(input: VisitInput): Promise<SalesVisit> {
  if (USE_MOCK) return mock.create(input);
  const result = await apiFetch<{ visit: SalesVisit }>("/sales-visits", {
    method: "POST",
    body: JSON.stringify(input),
  });
  notifyVisitsChanged();
  return result.visit;
}

export async function updateVisit(
  id: number,
  input: VisitInput,
): Promise<SalesVisit> {
  if (USE_MOCK) return mock.update(id, input);
  const result = await apiFetch<{ visit: SalesVisit }>(`/sales-visits/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  notifyVisitsChanged();
  return result.visit;
}

export async function deleteVisit(id: number): Promise<void> {
  if (USE_MOCK) return mock.remove(id);
  await apiFetch<null>(`/sales-visits/${id}`, { method: "DELETE" });
  notifyVisitsChanged();
}

/** Ziyarete dosya ekler, güncel ziyareti döner. */
export async function uploadVisitAttachment(
  visitId: number,
  file: File,
): Promise<SalesVisit> {
  const form = new FormData();
  form.append("file", file);
  const result = await apiFetch<{ visit: SalesVisit }>(
    `/sales-visits/${visitId}/attachments`,
    { method: "POST", body: form },
  );
  return result.visit;
}

/** Dosyayı siler (gün gönderilmeden önce), güncel ziyareti döner. */
export async function deleteVisitAttachment(id: number): Promise<SalesVisit> {
  const result = await apiFetch<{ visit: SalesVisit }>(
    `/sales-visits/attachments/${id}`,
    { method: "DELETE" },
  );
  return result.visit;
}

export async function submitDay(date: string): Promise<MyDay> {
  if (USE_MOCK) return mock.submit(date);
  const result = await apiFetch<{ day: MyDay }>("/sales-visits/my-day/submit", {
    method: "POST",
    body: JSON.stringify({ date }),
  });
  notifyVisitsChanged();
  return result.day;
}

/** Yönetici: tarih aralığındaki tüm ziyaretler */
export async function fetchVisits(
  from: string,
  to: string,
): Promise<SalesVisit[]> {
  if (USE_MOCK) return mock.list(from, to);
  const result = await apiFetch<{ visits: SalesVisit[] }>(
    `/sales-visits?${new URLSearchParams({ from, to })}`,
  );
  return result.visits;
}

/**
 * Yönetici: satış ekibinin o günkü rapor durumu. range verilirse kişi başına
 * o aralıkta gönderilmiş ziyaret sayısı da gelir.
 */
export async function fetchTeamDay(
  date: string,
  range?: { from: string; to: string },
): Promise<TeamMemberDay[]> {
  if (USE_MOCK) return mock.team(date);
  const result = await apiFetch<{ team: TeamMemberDay[] }>(
    `/sales-visits/team?${new URLSearchParams({ date, ...range })}`,
  );
  return result.team;
}

export async function markVisitRead(id: number): Promise<void> {
  if (USE_MOCK) await mock.markRead(id);
  else await apiFetch<null>(`/sales-visits/${id}/read`, { method: "POST" });
  window.dispatchEvent(new Event(VISITS_CHANGED_EVENT));
}

/** Yönetici: tarih sınırı olmadan firma, kişi ve notlarda arar */
export async function searchVisits(query: string): Promise<SalesVisit[]> {
  if (USE_MOCK) return mock.search(query);
  const result = await apiFetch<{ visits: SalesVisit[] }>(
    `/sales-visits/search?${new URLSearchParams({ q: query })}`,
  );
  return result.visits;
}

/** Yönetici: bir firmaya yapılmış bütün ziyaretler (en yeni önce) */
export async function fetchFirmHistory(
  firmName: string,
): Promise<SalesVisit[]> {
  if (USE_MOCK) return mock.firmHistory(firmName);
  const result = await apiFetch<{ visits: SalesVisit[] }>(
    `/sales-visits/firm-history?${new URLSearchParams({ firmName })}`,
  );
  return result.visits;
}

/** Aramalarda büyük/küçük harf ve boşluk farkını yok sayar */
export function normalizeText(value: string): string {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
}

/* ---------- Tarih yardımcıları (İstanbul saati) ---------- */

const isoDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const clockFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const dayLabelFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "UTC",
  day: "numeric",
  month: "long",
  year: "numeric",
  weekday: "long",
});

/** Bugünün tarihi: "2026-10-16" */
export function todayIstanbul(): string {
  return isoDateFormatter.format(new Date());
}

/** Şu anki saat: "14:30" */
export function nowClock(): string {
  return clockFormatter.format(new Date());
}

export function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** "16 Ekim 2026 Cuma" */
export function formatDayLabel(date: string): string {
  return dayLabelFormatter.format(new Date(`${date}T12:00:00Z`));
}

export function formatShortDate(date: string): string {
  const [, month, day] = date.split("-");
  return `${day}.${month}`;
}

/** ISO zamanı "14:30" olarak gösterir */
export function formatClock(iso: string): string {
  return clockFormatter.format(new Date(iso));
}

export type Period = "today" | "week" | "month" | "lastMonth" | "all";

export const PERIOD_LABELS: Record<Period, string> = {
  today: "Bugün",
  week: "Bu hafta",
  month: "Bu ay",
  lastMonth: "Geçen ay",
  all: "Tümü",
};

/** Cümle başında kullanılan hâli ("Bu hafta 3 ziyaret", "Şimdiye kadar 16 ziyaret") */
export const PERIOD_PHRASES: Record<Period, string> = {
  today: "Bugün",
  week: "Bu hafta",
  month: "Bu ay",
  lastMonth: "Geçen ay",
  all: "Şimdiye kadar",
};

/** "Tümü": sistemdeki ilk ziyaretten önceki bir gün */
const ALL_FROM = "2000-01-01";

/** Dönemin ilk ve son günü (hafta pazartesi başlar) */
export function periodRange(
  period: Period,
  today: string,
): { from: string; to: string } {
  if (period === "today") return { from: today, to: today };
  if (period === "all") return { from: ALL_FROM, to: today };
  if (period === "lastMonth") {
    const firstOfMonth = `${today.slice(0, 8)}01`;
    const lastOfPrevious = shiftDate(firstOfMonth, -1);
    return { from: `${lastOfPrevious.slice(0, 8)}01`, to: lastOfPrevious };
  }
  if (period === "month") return { from: `${today.slice(0, 8)}01`, to: today };

  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  return { from: shiftDate(today, -weekday), to: today };
}

export function personName(person: PersonSummary): string {
  return `${person.firstName} ${person.lastName}`;
}

/* ---------- Excel'e aktarma ---------- */

/** Satış ekibinin kullandığı Excel tablosuyla aynı sütunlar, aynı sırada */
const EXCEL_COLUMNS: { header: string; width: number; red?: boolean }[] = [
  { header: "FİRMA ADI", width: 40 },
  { header: "GÖRÜŞÜLEN KİŞİ", width: 18 },
  { header: "ADRES", width: 22 },
  { header: "TELEFON NUMARASI", width: 14 },
  { header: "MAİL ADRESİ", width: 18 },
  { header: "ZİYARET NOTLARI", width: 36 },
  { header: "Ç. SAYI", width: 7, red: true },
  { header: "YTB", width: 6, red: true },
  { header: "STS", width: 6, red: true },
  { header: "OSGB", width: 6, red: true },
  { header: "MARKA", width: 7, red: true },
  { header: "Y.DIŞI MARKA", width: 7, red: true },
  { header: "İSO", width: 6, red: true },
  { header: "KVKK", width: 6, red: true },
  { header: "KOSGEB", width: 6, red: true },
  { header: "KARBON", width: 6, red: true },
  { header: "PROJE", width: 6, red: true },
  { header: "PATENT / F. MODEL", width: 7, red: true },
  { header: "DİĞER", width: 18, red: true },
  { header: "Çıkabilecek İşler", width: 24, red: true },
  { header: "TARİH", width: 12 },
];

/** Excel sayfa adında kullanılamayan karakterleri temizler (en çok 31 karakter) */
function toSheetName(value: string, used: Set<string>): string {
  const base =
    value
      .replace(/[\\/?*[\]:]/g, " ")
      .trim()
      .slice(0, 28) || "Sayfa";
  let name = base;
  for (let i = 2; used.has(name); i++) name = `${base} ${i}`;
  used.add(name);
  return name;
}

/**
 * Ziyaretleri satış ekibinin Excel şablonuyla aynı biçimde .xlsx olarak indirir.
 * Her satışçı ayrı sayfada ("AYŞE YILMAZ" gibi), ziyaretler tarih sırasıyla.
 */
export async function downloadVisitsExcel(
  visits: SalesVisit[],
  fileName: string,
): Promise<void> {
  // Kütüphane büyük; yalnızca Excel'e aktar'a basılınca yüklenir
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();

  const byRep = new Map<number, SalesVisit[]>();
  for (const visit of visits) {
    byRep.set(visit.rep.id, [...(byRep.get(visit.rep.id) ?? []), visit]);
  }

  const thin = { style: "thin" as const, color: { argb: "FF808080" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const usedNames = new Set<string>();

  for (const repVisits of byRep.values()) {
    const sheet = workbook.addWorksheet(
      toSheetName(
        personName(repVisits[0].rep).toLocaleUpperCase("tr-TR"),
        usedNames,
      ),
      {
        views: [{ state: "frozen", ySplit: 1 }],
        // Yazdırınca tek sayfa genişliğine sığsın
        pageSetup: {
          paperSize: 9,
          orientation: "landscape",
          fitToPage: true,
          fitToWidth: 1,
          fitToHeight: 0,
        },
      },
    );
    sheet.columns = EXCEL_COLUMNS.map((column) => ({ width: column.width }));

    const header = sheet.addRow(EXCEL_COLUMNS.map((column) => column.header));
    header.height = 100;
    header.eachCell((cell, index) => {
      const column = EXCEL_COLUMNS[index - 1];
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: column.red ? "FFC00000" : "FF00B0F0" },
      };
      cell.font = { name: "Calibri", size: 11, color: { argb: "FF000000" } };
      cell.alignment = {
        horizontal: "center",
        vertical: "middle",
        wrapText: true,
        textRotation: column.red ? 90 : 0,
      };
      cell.border = border;
    });

    const sorted = [...repVisits].sort((a, b) =>
      a.visitedAt.localeCompare(b.visitedAt),
    );

    for (const visit of sorted) {
      const row = sheet.addRow([
        visit.firmName,
        visit.contactTitle
          ? `${visit.contactName} (${visit.contactTitle})`
          : visit.contactName,
        visit.address ?? "",
        visit.phone ?? "",
        visit.email ?? "",
        visit.notes ?? "",
        visit.employeeCount ?? "",
        // Excel sütunlarıyla aynı sıra; "Diğer" sütununa yazılan açıklama gelir
        ...SALES_SERVICES.map((service) =>
          !visit.services.includes(service)
            ? ""
            : service === "DIGER"
              ? visit.otherService || "X"
              : "X",
        ),
        visit.potentialJobs ?? "",
        `${formatShortDate(visit.date)}.${visit.date.slice(0, 4)}`,
      ]);

      row.eachCell({ includeEmpty: true }, (cell, index) => {
        // Ç. sayı ve hizmet işaretleri ortalı; "Diğer" açıklaması sola dayalı
        const isCentered = index >= 7 && index <= 18;
        cell.font = { name: "Calibri", size: 11 };
        cell.alignment = {
          vertical: "top",
          horizontal: isCentered ? "center" : "left",
          wrapText: true,
        };
        cell.border = border;
      });
    }
  }

  if (workbook.worksheets.length === 0) {
    workbook.addWorksheet("Sayfa1");
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
/* ---------- Örnek veriler (USE_MOCK) ---------- */

const mock = (() => {
  const reps: PersonSummary[] = [
    { id: 1, firstName: "Ayşe", lastName: "Yılmaz" },
    { id: 2, firstName: "Mehmet", lastName: "Demir" },
    { id: 3, firstName: "Can", lastName: "Arslan" },
    { id: 4, firstName: "Zeynep", lastName: "Çelik" },
  ];
  /** Örnek modda giriş yapan satışçı */
  const me = reps[0];
  const today = todayIstanbul();

  let nextId = 100;
  const dayStatus = new Map<
    string,
    { status: DayStatus; submittedAt: string | null }
  >();

  const at = (date: string, time: string) => `${date}T${time}:00+03:00`;

  const sample = (
    rep: PersonSummary,
    date: string,
    time: string,
    data: Partial<SalesVisit> & Pick<SalesVisit, "firmName" | "contactName">,
  ): SalesVisit => ({
    id: nextId++,
    date,
    visitedAt: at(date, time),
    rep,
    address: null,
    employeeCount: null,
    contactTitle: null,
    phone: null,
    email: null,
    notes: null,
    potentialJobs: null,
    services: [],
    isRead: false,
    ...data,
  });

  const visits: SalesVisit[] = [
    sample(me, today, "09:30", {
      firmName: "Yıldız Ambalaj San. Tic. Ltd. Şti.",
      contactName: "Murat Kaya",
      contactTitle: "Genel müdür",
      employeeCount: 85,
      address: "İkitelli OSB, Başakşehir / İstanbul",
      phone: "0 532 000 00 00",
      email: "murat@ornekfirma.com",
      notes:
        "Yeni hat yatırımı planlıyorlar. Teşvik konusunu ayrıca konuşmak istedi.",
      potentialJobs: "YTB başvurusu, KOSGEB makine desteği",
      services: ["YTB", "ISO", "KOSGEB"],
    }),
    sample(reps[2], shiftDate(today, -25), "10:30", {
      firmName: "Yıldız Ambalaj San. Tic. Ltd. Şti.",
      contactName: "Murat Kaya",
      contactTitle: "Genel müdür",
      employeeCount: 80,
      address: "İkitelli OSB, Başakşehir / İstanbul",
      notes:
        "İlk tanışma. ISO belgeleri yenilenecek, teşvikle ilgilenebilirler.",
      potentialJobs: "ISO 9001 yenileme",
      services: ["ISO"],
      isRead: true,
    }),

    sample(me, today, "11:15", {
      firmName: "Demir Mobilya A.Ş.",
      contactName: "Elif Şahin",
      contactTitle: "İnsan kaynakları",
      employeeCount: 42,
      address: "Masko, Başakşehir / İstanbul",
      phone: "0533 000 00 00",
      email: "elif@ornekfirma.com",
      notes:
        "OSGB sözleşmeleri ay sonunda bitiyor. KVKK envanteri hiç hazırlanmamış.",
      potentialJobs: "OSGB hizmeti, KVKK uyum çalışması",
      services: ["OSGB", "KVKK"],
    }),
    sample(reps[1], today, "14:00", {
      firmName: "Akdeniz Gıda Ltd. Şti.",
      contactName: "Hasan Öztürk",
      contactTitle: "Kurucu ortak",
      employeeCount: 120,
      address: "Hadımköy, Arnavutköy / İstanbul",
      phone: "0535 000 00 00",
      email: "hasan@ornekfirma.com",
      notes:
        "İhracata başlıyorlar, markayı yurt dışında tescil ettirmek istiyorlar.",
      potentialJobs: "Yurt dışı marka tescili, CE belgesi",
      services: ["MARKA", "YURT_DISI_MARKA", "CE_TSE", "KARBON"],
    }),
    sample(reps[1], shiftDate(today, -1), "10:00", {
      firmName: "Kaya Metal San. A.Ş.",
      contactName: "Selin Aydın",
      contactTitle: "Kalite müdürü",
      employeeCount: 210,
      address: "Gebze OSB / Kocaeli",
      notes: "Avrupalı müşterileri karbon raporu istiyor.",
      potentialJobs: "Karbon ayak izi raporu, ISO 14001",
      services: ["STS", "ISO", "KARBON"],
      isRead: true,
    }),
    sample(reps[2], shiftDate(today, -1), "15:30", {
      firmName: "Ege Tekstil Ltd. Şti.",
      contactName: "Burak Koç",
      contactTitle: "Muhasebe",
      employeeCount: 64,
      address: "Bağcılar / İstanbul",
      notes: "Yeni marka çıkaracaklar, isim araştırması istediler.",
      potentialJobs: "Marka tescili",
      services: ["OSGB", "MARKA"],
      isRead: true,
    }),
    sample(reps[3], shiftDate(today, -2), "11:00", {
      firmName: "Marmara Plastik A.Ş.",
      contactName: "Deniz Acar",
      contactTitle: "Genel müdür yardımcısı",
      employeeCount: 150,
      address: "Tuzla OSB / İstanbul",
      notes: "Mevcut teşvik belgelerinin süresi doluyor.",
      potentialJobs: "Teşvik belgesi revizyonu, KVKK",
      services: ["YTB", "KOSGEB", "KVKK"],
      isRead: true,
    }),
  ];

  dayStatus.set(`${reps[1].id}:${shiftDate(today, -1)}`, {
    status: "SUBMITTED",
    submittedAt: at(shiftDate(today, -1), "17:40"),
  });
  dayStatus.set(`${reps[2].id}:${shiftDate(today, -1)}`, {
    status: "SUBMITTED",
    submittedAt: at(shiftDate(today, -1), "18:05"),
  });
  dayStatus.set(`${reps[3].id}:${shiftDate(today, -2)}`, {
    status: "SUBMITTED",
    submittedAt: at(shiftDate(today, -2), "17:15"),
  });

  const wait = () => new Promise((resolve) => setTimeout(resolve, 250));
  const copy = <T>(value: T): T => structuredClone(value);
  const byTime = (a: SalesVisit, b: SalesVisit) =>
    a.visitedAt.localeCompare(b.visitedAt);

  const statusOf = (repId: number, date: string) =>
    dayStatus.get(`${repId}:${date}`) ?? {
      status: "DRAFT" as const,
      submittedAt: null,
    };

  function validate(input: VisitInput) {
    const errors: { field: string; message: string }[] = [];
    if (!input.firmName.trim()) {
      errors.push({ field: "firmName", message: "Firma adı zorunlu." });
    }
    if (!input.contactName.trim()) {
      errors.push({ field: "contactName", message: "Görüşülen kişi zorunlu." });
    }
    if (errors.length > 0) {
      throw new ApiError("Eksik alanlar var.", 400, "VALIDATION_ERROR", errors);
    }
    if (statusOf(me.id, input.date).status === "SUBMITTED") {
      throw new ApiError("Bu günün raporu gönderildi, değiştirilemez.", 409);
    }
  }

  function fromInput(
    input: VisitInput,
  ): Omit<SalesVisit, "id" | "rep" | "isRead"> {
    return {
      date: input.date,
      visitedAt: at(input.date, input.time),
      firmName: input.firmName.trim(),
      address: input.address,
      employeeCount: input.employeeCount,
      contactName: input.contactName.trim(),
      contactTitle: input.contactTitle,
      phone: input.phone,
      email: input.email,
      notes: input.notes,
      potentialJobs: input.potentialJobs,
      services: input.services,
    };
  }

  return {
    async myDay(date: string): Promise<MyDay> {
      await wait();
      return copy({
        date,
        ...statusOf(me.id, date),
        visits: visits
          .filter((v) => v.rep.id === me.id && v.date === date)
          .sort(byTime),
      });
    },

    async create(input: VisitInput): Promise<SalesVisit> {
      await wait();
      validate(input);
      const visit: SalesVisit = {
        id: nextId++,
        rep: me,
        isRead: false,
        ...fromInput(input),
      };
      visits.push(visit);
      return copy(visit);
    },

    async update(id: number, input: VisitInput): Promise<SalesVisit> {
      await wait();
      validate(input);
      const index = visits.findIndex((v) => v.id === id);
      if (index === -1) throw new ApiError("Ziyaret bulunamadı.", 404);
      visits[index] = { ...visits[index], ...fromInput(input) };
      return copy(visits[index]);
    },

    async remove(id: number): Promise<void> {
      await wait();
      const index = visits.findIndex((v) => v.id === id);
      if (index !== -1) visits.splice(index, 1);
    },

    async submit(date: string): Promise<MyDay> {
      await wait();
      dayStatus.set(`${me.id}:${date}`, {
        status: "SUBMITTED",
        submittedAt: new Date().toISOString(),
      });
      return this.myDay(date);
    },

    async list(from: string, to: string): Promise<SalesVisit[]> {
      await wait();
      return copy(
        visits
          .filter((v) => v.date >= from && v.date <= to)
          .sort((a, b) => byTime(b, a)),
      );
    },

    async team(date: string): Promise<TeamMemberDay[]> {
      await wait();
      return reps.map((user) => {
        const count = visits.filter(
          (v) => v.rep.id === user.id && v.date === date,
        ).length;
        const state = dayStatus.get(`${user.id}:${date}`);
        return copy({
          user,
          status: state?.status ?? (count > 0 ? "DRAFT" : "NONE"),
          visitCount: count,
          submittedAt: state?.submittedAt ?? null,
        });
      });
    },
    async search(query: string): Promise<SalesVisit[]> {
      await wait();
      const q = normalizeText(query);
      return copy(
        visits
          .filter((v) =>
            [
              v.firmName,
              v.contactName,
              v.address ?? "",
              v.notes ?? "",
              v.potentialJobs ?? "",
              // "OSGB" yazınca OSGB işaretlenmiş bütün ziyaretler de gelsin
              ...v.services.map((service) => SERVICE_LABELS[service]),
            ].some((text) => normalizeText(text).includes(q)),
          )
          .sort((a, b) => byTime(b, a)),
      );
    },

    async firmHistory(firmName: string): Promise<SalesVisit[]> {
      await wait();
      const name = normalizeText(firmName);
      return copy(
        visits
          .filter((v) => normalizeText(v.firmName) === name)
          .sort((a, b) => byTime(b, a)),
      );
    },

        async unreadCount(): Promise<number> {
      return visits.filter((v) => !v.isRead).length;
    },

    async markRead(id: number): Promise<void> {
      const visit = visits.find((v) => v.id === id);
      if (visit) visit.isRead = true;
    },
  };
})();

