import { API_URL, apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/auth-storage";

/** Kayıt, düzenleme ya da geri dönüş olunca yayılır (menü rozetleri ve listeler yenilenir) */
export const CALLS_CHANGED_EVENT = "calls:changed";

/**
 * Aramanın sonucu:
 * - CONNECTED: çalışana aktarıldı, görüştüler
 * - CALLBACK: ulaşılamadı, mesaj alındı; geri dönülmesi gerekiyor
 * - HANDLED: resepsiyon kendisi cevapladı
 */
export type CallOutcome = "CONNECTED" | "CALLBACK" | "HANDLED";

export type Person = { id: number; firstName: string; lastName: string };

export type CallEmployee = Person & { team: string | null };

export type SwitchboardCall = {
    id: number;
    calledAt: string;
    /** Nereden aradı (firma / kurum) */
    companyName: string | null;
    customerId: number | null;
    callerName: string | null;
    callerPhone: string | null;
    outcome: CallOutcome;
    /** Kime aktarıldı / kim görüştü */
    employee: CallEmployee | null;
    note: string | null;
    isCallbackPending: boolean;
    callbackAt: string | null;
    callbackBy: Person | null;
    callbackNote: string | null;
    /** Geri dönüş bekliyor ve çalışan henüz görmedi */
    isUnseen: boolean;
    createdBy: Person;
    createdAt: string;
};

export type CallInput = {
    calledAt: string | null;
    companyName: string | null;
    customerId: number | null;
    callerName: string | null;
    callerPhone: string | null;
    outcome: CallOutcome;
    employeeId: number | null;
    note: string | null;
};

/** Daha önce arayan biri (formda öneri) */
export type KnownCaller = {
    callerName: string | null;
    callerPhone: string | null;
    companyName: string | null;
    customerId: number | null;
    lastCalledAt: string;
    callCount: number;
};

/**
 * Formda iki seçenek var: Aktarıldı ve Geri aranacak. HANDLED eski kayıtlar içindir
 * ("Resepsiyon cevapladı"), Aktarıldı gibi görünür.
 */
export const OUTCOME_LABELS: Record<CallOutcome, string> = {
    CONNECTED: "Aktarıldı",
    CALLBACK: "Geri aranacak",
    HANDLED: "Aktarıldı",
};

/** Kısa etiket (tablo rozetleri) */
export const OUTCOME_SHORT = OUTCOME_LABELS;

function notifyChanged() {
    window.dispatchEvent(new Event(CALLS_CHANGED_EVENT));
}

export function personName(person: { firstName: string; lastName: string }): string {
    return `${person.firstName} ${person.lastName}`.trim();
}

/** Listede arayanın başlığı: "Ayşe Kaya · Karamela Gıda" */
export function callerTitle(call: Pick<SwitchboardCall, "callerName" | "companyName" | "callerPhone">): string {
    return [call.callerName, call.companyName].filter(Boolean).join(" · ") || call.callerPhone || "Bilinmeyen arayan";
}

/** Telefon bağlantısı için: yalnızca rakam ve + */
/** Yalnızca bugünün aramaları düzenlenebilir */
export function isCallEditable(call: Pick<SwitchboardCall, "calledAt">): boolean {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" });
    return day.format(new Date(call.calledAt)) === day.format(new Date());
}

export function telHref(phone: string): string {
    return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

/* ---------- Resepsiyon ---------- */

export async function fetchCallEmployees(): Promise<CallEmployee[]> {
    const result = await apiFetch<{ employees: CallEmployee[] }>("/calls/employees");
    return result.employees;
}

/** Seçilen günün aramaları ve (günden bağımsız) geri dönüş bekleyenler. Gün verilmezse bugün. */
export async function fetchDayCalls(date?: string): Promise<SwitchboardCall[]> {
    const query = date ? `?${new URLSearchParams({ date })}` : "";
    const result = await apiFetch<{ calls: SwitchboardCall[] }>(`/calls/day${query}`);
    return result.calls;
}

/** Hafta şeridi: aralıktaki her gündeki arama sayısı */
export async function fetchCallDayCounts(filter: { from: string; to: string }): Promise<Record<string, number>> {
    const params = new URLSearchParams(filter);
    const result = await apiFetch<{ counts: Record<string, number> }>(`/calls/day-counts?${params}`);
    return result.counts;
}

export async function fetchCallHistory(filter: {
    from: string;
    to: string;
    q?: string;
    outcome?: CallOutcome;
    employeeId?: number;
}): Promise<SwitchboardCall[]> {
    const params = new URLSearchParams({ from: filter.from, to: filter.to });
    if (filter.q?.trim()) params.set("q", filter.q.trim());
    if (filter.outcome) params.set("outcome", filter.outcome);
    if (filter.employeeId) params.set("employeeId", String(filter.employeeId));
    const result = await apiFetch<{ calls: SwitchboardCall[] }>(`/calls/history?${params}`);
    return result.calls;
}

export async function fetchPendingCallCount(): Promise<number> {
    const result = await apiFetch<{ count: number }>("/calls/pending-count");
    return result.count;
}

/** Daha önce arayanlar (en az 2 harf) */
export async function fetchKnownCallers(q: string): Promise<KnownCaller[]> {
    const result = await apiFetch<{ callers: KnownCaller[] }>(`/calls/callers?${new URLSearchParams({ q })}`);
    return result.callers;
}

export async function createCall(input: CallInput): Promise<SwitchboardCall> {
    const result = await apiFetch<{ call: SwitchboardCall }>("/calls", {
        method: "POST",
        body: JSON.stringify(input),
    });
    notifyChanged();
    return result.call;
}

export async function updateCall(id: number, input: Partial<CallInput>): Promise<SwitchboardCall> {
    const result = await apiFetch<{ call: SwitchboardCall }>(`/calls/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
    });
    notifyChanged();
    return result.call;
}

export async function deleteCall(id: number): Promise<void> {
    await apiFetch(`/calls/${id}`, { method: "DELETE" });
    notifyChanged();
}

/** Geri dönüldü (resepsiyon ya da aramanın aktarıldığı kişi) */
export async function markCallbackDone(id: number, callbackNote?: string | null): Promise<SwitchboardCall> {
    const result = await apiFetch<{ call: SwitchboardCall }>(`/calls/${id}/callback-done`, {
        method: "POST",
        body: JSON.stringify({ callbackNote: callbackNote?.trim() || null }),
    });
    notifyChanged();
    return result.call;
}

/** Daha önce yazılan firma (Nereden aradı önerisi) */
export type KnownCompany = { name: string; callCount: number; lastCalledAt: string };

/** Daha önce yazılan firmalar (en az 2 harf) */
export async function fetchKnownCompanies(q: string): Promise<KnownCompany[]> {
    const result = await apiFetch<{ companies: KnownCompany[] }>(`/calls/companies?${new URLSearchParams({ q })}`);
    return result.companies;
}

/* ---------- Akşam raporları ---------- */

export type CallDailyReport = {
    id: number;
    /** YYYY-MM-DD */
    date: string;
    callCount: number;
    callbackCount: number;
    fileName: string;
    mailStatus: "PENDING" | "SENT" | "FAILED" | "OFF";
    mailedAt: string | null;
    createdAt: string;
};

/** Gönderilen akşam raporları (yeniden eskiye) */
export async function fetchCallDailyReports(): Promise<CallDailyReport[]> {
    const result = await apiFetch<{ reports: CallDailyReport[] }>("/calls/daily-reports");
    return result.reports;
}

/** Akşam raporları sekmesinin adresi (zil, bildirim ve e-postadaki bağlantı) */
export const CALL_REPORTS_HREF = "/iletisim-merkezi?sekme=raporlar";

/** Zil: bana bildirilen, henüz görmediğim akşam raporları */
export async function fetchUnseenCallReports(): Promise<CallDailyReport[]> {
    const result = await apiFetch<{ reports: CallDailyReport[] }>("/calls/daily-reports/unseen");
    return result.reports;
}

/** Sekme açıldı: bildirim zilden kalkar */
export async function markCallReportsSeen(): Promise<void> {
    const result = await apiFetch<{ count: number }>("/calls/daily-reports/seen", { method: "POST" });
    if (result.count > 0) notifyChanged();
}

/** Akşam e-postayla giden Excel'in aynısı */
export async function fetchCallDailyReportFile(id: number): Promise<Blob> {
    const response = await fetch(`${API_URL}/calls/daily-reports/${id}/file`, {
        headers: { Authorization: `Bearer ${getAccessToken() ?? ""}` },
    });
    if (!response.ok) throw new Error("Rapor indirilemedi.");
    return response.blob();
}

/* ---------- Çalışan: Aramalarım ---------- */

export function fetchMyCalls(): Promise<{ calls: SwitchboardCall[]; unseenCount: number }> {
    return apiFetch("/calls/mine");
}

/** Menü rozeti: bana düşen, geri dönülmemiş aramalar */
export async function fetchMyPendingCallCount(): Promise<number> {
    const result = await apiFetch<{ count: number }>("/calls/mine/pending-count");
    return result.count;
}

/** Menü için: "Aramalarım" bu kişide görünsün mü (izin ya da kendisine aktarılmış arama) */
export async function fetchMyCallsAccess(): Promise<boolean> {
    const result = await apiFetch<{ canView: boolean }>("/calls/mine/access");
    return result.canView;
}

export async function markMyCallsSeen(): Promise<void> {
    await apiFetch("/calls/mine/seen", { method: "POST" });
}

/* ---------- Tarih yardımcıları ---------- */

const localParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
});

/** Bir an → datetime-local kutusunun değeri (İstanbul saatiyle): "2026-12-08T09:42" */
export function toLocalInput(value: string | Date): string {
    const parts = Object.fromEntries(
        localParts.formatToParts(typeof value === "string" ? new Date(value) : value).map((p) => [p.type, p.value]),
    );
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** datetime-local değeri (İstanbul saati) → ISO. Türkiye'de fark sabit UTC+3. */
export function fromLocalInput(value: string): string | null {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
    const date = new Date(`${value}:00+03:00`);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Kim aradı (isteğe bağlı). Ziyaretçi adıyla aynı kural (lib/visitor-validation.ts);
 * backend karşılığı: utils/call-fields.ts. Hata yoksa null döner.
 */
export function callerNameError(input: string): string | null {
    const value = input.trim().replace(/\s+/g, " ");
    if (!value) return null;
    if (value.length > 120) return "Ad soyad en fazla 120 karakter olabilir.";
    if (!/^\p{L}[\p{L}\p{M}\s.'’-]*$/u.test(value)) {
        return "Ad soyad yalnızca harf, boşluk, nokta, kesme ve tire içerebilir.";
    }
    if ((value.match(/\p{L}/gu) ?? []).length < 2) return "Ad soyad en az 2 harf olmalı.";
    return null;
}