import type { PersonSummary } from "./vehicle.js";

/**
 * Aramanın sonucu:
 * - CONNECTED: çalışana aktarıldı, görüştüler
 * - CALLBACK: çalışana ulaşılamadı, mesaj alındı; geri dönülmesi gerekiyor
 * - HANDLED: resepsiyon kendisi cevapladı, kimseye aktarılmadı
 */
export type SwitchboardCallOutcomeValue = "CONNECTED" | "CALLBACK" | "HANDLED";

export type SwitchboardCallItem = {
    id: number;
    calledAt: string;
    /** Nereden aradı (firma / kurum) */
    companyName: string | null;
    /** Firma listeden seçildiyse firma kaydının numarası */
    customerId: number | null;
    callerName: string | null;
    callerPhone: string | null;
    outcome: SwitchboardCallOutcomeValue;
    /** Kime aktarıldı / kim görüştü */
    employee: (PersonSummary & { team: string | null }) | null;
    note: string | null;
    /** Geri dönüş bekliyor (CALLBACK ve henüz dönülmedi) */
    isCallbackPending: boolean;
    callbackAt: string | null;
    callbackBy: PersonSummary | null;
    callbackNote: string | null;
    /** Geri dönüş bekliyor ve çalışan henüz görmedi */
    isUnseen: boolean;
    createdBy: PersonSummary;
    createdAt: string;
};

export type SaveSwitchboardCallInput = {
    calledAt?: string | null;
    companyName?: string | null;
    customerId?: number | null;
    callerName?: string | null;
    callerPhone?: string | null;
    outcome: SwitchboardCallOutcomeValue;
    employeeId?: number | null;
    note?: string | null;
};

export type UpdateSwitchboardCallInput = Partial<SaveSwitchboardCallInput>;

export type SwitchboardCallEmployee = PersonSummary & { team: string | null };

/** Daha önce arayan biri: formda tekrar yazmamak için öneri */
export type KnownCaller = {
    callerName: string | null;
    callerPhone: string | null;
    companyName: string | null;
    customerId: number | null;
    lastCalledAt: string;
    callCount: number;
};