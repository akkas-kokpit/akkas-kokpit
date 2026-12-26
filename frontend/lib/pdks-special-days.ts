import { apiFetch } from "@/lib/api";

/** ÇSYS > Özel Çalışma Günleri: ör. ayda 1–2 cumartesi mesaisi */
export type PdksSpecialDayBreakMode = "NONE" | "NORMAL" | "CUSTOM";

export type PdksSpecialDay = {
  id: number;
  date: string;
  /** 0 = pazar … 6 = cumartesi */
  weekday: number;
  startTime: string;
  endTime: string;
  breakMode: PdksSpecialDayBreakMode;
  breakStart: string | null;
  breakEnd: string | null;
  allTeams: boolean;
  teamIds: number[];
  teams: string[];
  note: string | null;
  /** Molalar düşülmüş günlük hedef (dk) */
  netMinutes: number;
  createdAt: string;
};

export type PdksSpecialDaysResponse = {
  today: string;
  normalBreakMinutes: number;
  teams: { id: number; name: string }[];
  items: PdksSpecialDay[];
};

export type PdksSpecialDayInput = {
  date: string;
  startTime: string;
  endTime: string;
  breakMode: PdksSpecialDayBreakMode;
  breakStart: string | null;
  breakEnd: string | null;
  allTeams: boolean;
  teamIds: number[];
  note: string | null;
};

/** Mesai Takibim: kişinin yaklaşan çalışma günleri */
export type PdksMySpecialDay = {
  id: number;
  date: string;
  weekday: number;
  startTime: string;
  endTime: string;
  breakText: string;
  note: string | null;
};

export async function fetchPdksSpecialDays(): Promise<PdksSpecialDaysResponse> {
  const result = await apiFetch<{ data: PdksSpecialDaysResponse }>("/pdks/special-days");
  return result.data;
}

export async function createPdksSpecialDay(input: PdksSpecialDayInput): Promise<PdksSpecialDay> {
  const result = await apiFetch<{ data: PdksSpecialDay }>("/pdks/special-days", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return result.data;
}

export async function updatePdksSpecialDay(id: number, input: PdksSpecialDayInput): Promise<PdksSpecialDay> {
  const result = await apiFetch<{ data: PdksSpecialDay }>(`/pdks/special-days/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return result.data;
}

export async function deletePdksSpecialDay(id: number): Promise<void> {
  await apiFetch<void>(`/pdks/special-days/${id}`, { method: "DELETE" });
}

export async function fetchMyPdksSpecialDays(): Promise<PdksMySpecialDay[]> {
  const result = await apiFetch<{ data: PdksMySpecialDay[] }>("/pdks/special-days/mine");
  return result.data;
}
