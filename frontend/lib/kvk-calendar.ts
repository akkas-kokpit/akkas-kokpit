import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/auth-storage";

/** KVK takvimi (backend: /api/kvk/calendar). İzin: "kvk-calendar:manage". */

/** Takvimde bir hücre; yazısı boş gönderilen hücre silinir */
export type KvkCell = {
  /** Kimin takvimi */
  expertId: number;
  date: string;
  row: number;
  text: string;
  status: KvkCellStatus;
  note: string | null;
};
export type KvkCellStatus = "PLANNED" | "DONE" | "MISSED";
export const KVK_CELL_STATUS_LABEL: Record<KvkCellStatus, string> = {
  PLANNED: "Planlandı",
  DONE: "Gidildi",
  MISSED: "Gidilmedi",
};

/** Cari kayıtlı bir firma; birim fark etmez */
export type KvkCalendarFirm = {
  id: number;
  name: string;
  /** Hücreye yazılacak kısa ad */
  label: string;
  /** Uzmanın kendi verdiği ad (yalnız listesindeki firmada) */
  shortName?: string | null;
  district: string | null;
};

export type KvkCalendar = {
  month: string;
  today: string;
  cells: KvkCell[];
  /** "Firma listem" */
  firms: KvkCalendarFirm[];
  /** Takvimi açılan kişi; me: giriş yapan */
  userId: number;
  me: number;
  plan: KvkPlan | null;
  /** Planın gideceği kişiler (yalnız kendi takviminde) */
  viewers: string[];
  /** Yöneticinin henüz açmadığı planlar, bütün aylardan */
  newPlans: { expertId: number; name: string; month: string }[];
  /** Yalnız "kvk-calendar:view-all" izni olana gelir */
  experts: KvkExpert[] | null;
};

/** Gönderilmiş aylık plan; changed: sonra günlere yazılanlar değişti */
export type KvkPlan = { submittedAt: string; changed: boolean };

export type KvkExpert = {
  id: number;
  name: string;
  isActive: boolean;
  /** Firma listesindeki firma sayısı */
  firmCount: number;
  plan: KvkPlan | null;
  /** Gönderilen plan henüz açılmadı */
  unseen: boolean;
};

const calendarQuery = (month: string, expertId: number | null) =>
  `ay=${month}${expertId ? `&uzman=${expertId}` : ""}`;

/** expertId yoksa kendi takvimi (takvim tutmayan yöneticide ilk uzman) */
export const fetchKvkCalendar = (month: string, expertId: number | null) =>
  apiFetch<KvkCalendar>(`/kvk/calendar?${calendarQuery(month, expertId)}`);

/** Yönetici bir planı açınca menüdeki sayı yenilensin */
export const KVK_PLANS_CHANGED_EVENT = "kvk-plans:changed";

export const fetchUnseenKvkPlanCount = async () =>
  (await apiFetch<{ count: number }>("/kvk/calendar/plans/unseen-count")).count;

export const markKvkPlanSeen = (expertId: number, month: string) =>
  apiFetch<void>("/kvk/calendar/plan/seen", {
    method: "POST",
    body: JSON.stringify({ expertId, month }),
  });

/** Kendi planını yetkili kişilere gönderir */
export const submitKvkPlan = (month: string) =>
  apiFetch<{ plan: KvkPlan }>("/kvk/calendar/plan", {
    method: "POST",
    body: JSON.stringify({ month }),
  });

export const searchKvkCalendarFirms = async (query: string) =>
  (
    await apiFetch<{ firms: KvkCalendarFirm[] }>(
      `/kvk/calendar/firms?ara=${encodeURIComponent(query)}`,
    )
  ).firms;

/** was: ekranda görünen eski yazı; arada başkası değiştirdiyse kaydedilmez */
export const saveKvkCells = (cells: (KvkCell & { was: string })[]) =>
  apiFetch<{ saved: number }>("/kvk/calendar/cells", {
    method: "PUT",
    body: JSON.stringify({ cells }),
  });

export const addKvkFirmsToList = (
  expertId: number,
  firms: { id: number; shortName: string | null }[],
) =>
  apiFetch<{ added: number }>(`/kvk/calendar/list?uzman=${expertId}`, {
    method: "POST",
    body: JSON.stringify({ firms }),
  });

export const removeKvkFirmFromList = (expertId: number, id: number) =>
  apiFetch<{ listed: boolean }>(`/kvk/calendar/list/${id}?uzman=${expertId}`, {
    method: "DELETE",
  });

/** null: otomatik ada döner. Takvime yazılmış olanlar da değişir */
export const renameKvkListedFirm = (
  expertId: number,
  id: number,
  shortName: string | null,
) =>
  apiFetch<{ firm: KvkCalendarFirm }>(
    `/kvk/calendar/list/${id}?uzman=${expertId}`,
    {
      method: "PATCH",
      body: JSON.stringify({ shortName }),
    },
  );

export type KvkExcelProgram = {
  items: { date: string; text: string }[];
  /** Hafta sonuna yazıldığı için alınmayanlar */
  weekend: number;
  /** Dosyadaki günlerde takvimde şimdi yazılı olanlar */
  cells: KvkCell[];
  /** Dosyadaki her ad bir kez: firm tek firmaya uyan, options sorulacak olanlar */
  names: {
    text: string;
    firm: KvkCalendarFirm | null;
    options: KvkCalendarFirm[];
  }[];
};

/** Dosya yalnız okunur, takvime yazılmaz */
export function readKvkExcel(expertId: number, file: File) {
  const body = new FormData();
  body.append("file", file);
  return apiFetch<KvkExcelProgram>(`/kvk/calendar/excel?uzman=${expertId}`, {
    method: "POST",
    body,
  });
}

export async function downloadKvkCalendar(
  type: "xlsx" | "pdf",
  month: string,
  expertId: number | null,
) {
  const token = getAccessToken();
  const response = await fetch(
    `${API_URL}/kvk/calendar/export.${type}?${calendarQuery(month, expertId)}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} },
  );
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(
      data?.message ?? "Dosya indirilemedi.",
      response.status,
      data?.code,
    );
  }
  const name = /filename\*=UTF-8''([^;]+)/i.exec(
    response.headers.get("Content-Disposition") ?? "",
  );
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name
    ? decodeURIComponent(name[1])
    : `KVK Takvim ${month}.${type}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
