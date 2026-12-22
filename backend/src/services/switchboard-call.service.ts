import { AppError } from "../errors/app-error.js";
import type { Prisma, SwitchboardCallOutcome } from "../generated/prisma/client.js";
import type {
    SwitchboardCallRepository,
    SwitchboardCallWithRelations,
} from "../repositories/switchboard-call.repository.js";
import type {
    KnownCaller,
    SaveSwitchboardCallInput,
    SwitchboardCallEmployee,
    SwitchboardCallItem,
    SwitchboardCallOutcomeValue,
    UpdateSwitchboardCallInput,
} from "../types/switchboard-call.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
    istanbulDayStart,
    isValidDateString,
    todayInIstanbul,
} from "../utils/istanbul-date.js";
import { checkCallerName, checkCompanyName, checkPhone, type FieldResult } from "../utils/call-fields.js";
import { titleCaseName } from "../utils/title-case.js";
import { auditLogService } from "./audit-log.service.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Geçmiş aramasında en fazla bu kadar günlük aralık */
const MAX_HISTORY_DAYS = 366;
/** Hafta şeridi sayılarında en fazla bu kadar günlük aralık */
const MAX_COUNT_DAYS = 42;
/** Saat farkları için: aramanın anı en fazla bu kadar ileride olabilir */
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
/** Daha önce arayanlar önerisinde en fazla bu kadar kişi */
const KNOWN_CALLER_LIMIT = 8;

/** HANDLED eski kayıtlar içindir; formda yalnızca Aktarıldı ve Geri aranacak var */
const OUTCOME_LABELS: Record<SwitchboardCallOutcomeValue, string> = {
    CONNECTED: "aktarıldı",
    CALLBACK: "geri aranacak",
    HANDLED: "aktarıldı",
};

function unprocessable(message: string, code: string, field?: string): AppError {
    return new AppError(message, {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code,
        ...(field ? { errors: [{ field, message }] } : {}),
    });
}

function notFound(): AppError {
    return new AppError("Arama kaydı bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "CALL_NOT_FOUND",
    });
}

function forbidden(): AppError {
    return new AppError("Bu işlem için yetkiniz bulunmuyor.", {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "FORBIDDEN",
    });
}

function text(value: string | null | undefined): string | null {
    const trimmed = value?.trim().replace(/\s+/g, " ");
    return trimmed ? trimmed : null;
}

/** Alan kuralına uymayan değer: alanın adıyla 422 */
function checked(result: FieldResult, field: string): string | null {
    if (result.error !== undefined) throw unprocessable(result.error, "INVALID_FIELD", field);
    return result.value;
}

/** Aynı telefonu farklı yazımlarla eşleştirmek için: son 10 rakam */
function phoneKey(value: string | null): string | null {
    const digits = value?.replace(/\D/g, "") ?? "";
    return digits.length >= 7 ? digits.slice(-10) : null;
}

function teamOf(person: { teamMemberships: { team: { name: string } }[] }): string | null {
    return person.teamMemberships[0]?.team.name ?? null;
}

/** Bir anın İstanbul'a göre günü (YYYY-MM-DD) */
function istanbulDay(date: Date): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);
}

function describe(call: SwitchboardCallWithRelations): string {
    const who = [call.callerName, call.companyName].filter(Boolean).join(", ") || call.callerPhone || "?";
    const to = call.employee ? ` → ${call.employee.firstName} ${call.employee.lastName}` : "";
    return `${who}${to} (${OUTCOME_LABELS[call.outcome]})`;
}

export class SwitchboardCallService {
    constructor(private readonly repository: SwitchboardCallRepository) { }

    async employees(): Promise<SwitchboardCallEmployee[]> {
        const users = await this.repository.listEmployees();
        return users.map((user) => ({
            id: user.id,
            firstName: user.firstName,
            lastName: user.lastName,
            team: teamOf(user),
        }));
    }

    /* ---------- Resepsiyon ---------- */

    /** Seçilen günün aramaları ve (günden bağımsız) geri dönüş bekleyenler. Gün verilmezse bugün. */
    async day(day?: string): Promise<SwitchboardCallItem[]> {
        const date = day ?? todayInIstanbul();
        if (!isValidDateString(date)) {
            throw unprocessable("Geçerli bir tarih seçin.", "INVALID_DATE");
        }
        const dayStart = istanbulDayStart(date);
        const list = await this.repository.listDay(dayStart, new Date(dayStart.getTime() + DAY_MS));
        return list.map((item) => this.serialize(item));
    }

    async history(filter: {
        from?: string;
        to?: string;
        q?: string;
        outcome?: SwitchboardCallOutcomeValue;
        employeeId?: number;
    }): Promise<SwitchboardCallItem[]> {
        const today = todayInIstanbul();
        const fromDay = filter.from ?? today;
        const toDay = filter.to ?? today;

        if (!isValidDateString(fromDay) || !isValidDateString(toDay)) {
            throw unprocessable("Geçerli bir tarih aralığı seçin.", "INVALID_RANGE");
        }

        const from = istanbulDayStart(fromDay);
        const to = new Date(istanbulDayStart(toDay).getTime() + DAY_MS);

        if (to <= from) {
            throw unprocessable("Bitiş tarihi başlangıçtan önce olamaz.", "INVALID_RANGE");
        }
        if (to.getTime() - from.getTime() > MAX_HISTORY_DAYS * DAY_MS) {
            throw unprocessable("En fazla bir yıllık aralık seçilebilir.", "INVALID_RANGE");
        }

        const list = await this.repository.listHistory({
            from,
            to,
            q: filter.q,
            outcome: filter.outcome,
            employeeId: filter.employeeId,
        });
        return list.map((item) => this.serialize(item));
    }

    /** Hafta şeridi: aralıktaki her gündeki arama sayısı ("2026-12-08" → 14) */
    async dayCounts(filter: { from?: string; to?: string }): Promise<Record<string, number>> {
        const today = todayInIstanbul();
        const fromDay = filter.from ?? today;
        const toDay = filter.to ?? today;
        if (!isValidDateString(fromDay) || !isValidDateString(toDay)) {
            throw unprocessable("Geçerli bir tarih aralığı seçin.", "INVALID_RANGE");
        }

        const from = istanbulDayStart(fromDay);
        const to = new Date(istanbulDayStart(toDay).getTime() + DAY_MS);
        if (to <= from || to.getTime() - from.getTime() > MAX_COUNT_DAYS * DAY_MS) {
            throw unprocessable("Geçerli bir tarih aralığı seçin.", "INVALID_RANGE");
        }

        const times = await this.repository.listCallTimes(from, to);
        const counts: Record<string, number> = {};
        for (const time of times) {
            const key = istanbulDay(time);
            counts[key] = (counts[key] ?? 0) + 1;
        }
        return counts;
    }

    countPending(): Promise<number> {
        return this.repository.countPending();
    }

    /**
     * Daha önce arayanlar: formda ad, telefon ya da firma yazılınca öneri.
     * Aynı telefon (ya da telefon yoksa aynı ad + firma) tek satır olur, en son arama önce.
     */
    async knownCallers(q?: string): Promise<KnownCaller[]> {
        const query = q?.trim() ?? "";
        if (query.length < 2) return [];

        const rows = await this.repository.findRecentCallers(query);
        const byKey = new Map<string, KnownCaller>();
        for (const row of rows) {
            const key =
                phoneKey(row.callerPhone) ??
                `${row.callerName ?? ""}|${row.companyName ?? ""}`.toLocaleLowerCase("tr-TR");
            const existing = byKey.get(key);
            if (existing) {
                existing.callCount += 1;
                // Eski kayıtta eksik olan bilgi yenisinden tamamlanır
                existing.callerName ??= row.callerName;
                existing.companyName ??= row.companyName;
                existing.customerId ??= row.customerId;
                existing.callerPhone ??= row.callerPhone;
                continue;
            }
            byKey.set(key, {
                callerName: row.callerName,
                callerPhone: row.callerPhone,
                companyName: row.companyName,
                customerId: row.customerId,
                lastCalledAt: row.calledAt.toISOString(),
                callCount: 1,
            });
        }
        return [...byKey.values()].slice(0, KNOWN_CALLER_LIMIT);
    }

    /** Daha önce yazılan firmalar: "Nereden aradı" kutusunda öneri (en son arayan önce) */
    async knownCompanies(q?: string): Promise<{ name: string; callCount: number; lastCalledAt: string }[]> {
        const query = q?.trim() ?? "";
        if (query.length < 2) return [];
        const rows = await this.repository.findRecentCompanies(query, KNOWN_CALLER_LIMIT * 4);
        // "karamela gıda" ve "Karamela Gıda" tek satır olur; en son yazılan hali kalır
        const byName = new Map<string, { name: string; callCount: number; lastCalledAt: string }>();
        for (const row of rows) {
            const key = row.name.trim().toLocaleLowerCase("tr-TR");
            const existing = byName.get(key);
            if (existing) {
                existing.callCount += row.callCount;
                continue;
            }
            byName.set(key, {
                name: row.name,
                callCount: row.callCount,
                lastCalledAt: row.lastCalledAt.toISOString(),
            });
        }
        return [...byName.values()].slice(0, KNOWN_CALLER_LIMIT);
    }

    async create(actorId: number, input: SaveSwitchboardCallInput): Promise<SwitchboardCallItem> {
        const data = await this.prepare({
            calledAt: input.calledAt ?? null,
            companyName: input.companyName ?? null,
            customerId: input.customerId ?? null,
            callerName: input.callerName ?? null,
            callerPhone: input.callerPhone ?? null,
            outcome: input.outcome,
            employeeId: input.employeeId ?? null,
            note: input.note ?? null,
        });

        const created = await this.repository.create({ ...data, createdById: actorId });
        await this.audit(actorId, "CREATE", created.id, `Santral araması: ${describe(created)}`);
        return this.serialize(created);
    }

    async update(
        actorId: number,
        id: number,
        input: UpdateSwitchboardCallInput,
    ): Promise<SwitchboardCallItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();
        // Yalnızca bugünün aramaları düzenlenebilir
        if (istanbulDay(existing.calledAt) !== todayInIstanbul()) {
            throw unprocessable(
                "Yalnızca bugünün aramaları düzenlenebilir.",
                "PAST_CALL_LOCKED",
            );
        }

        const pick = <K extends keyof UpdateSwitchboardCallInput>(
            key: K,
            current: UpdateSwitchboardCallInput[K],
        ) => (input[key] !== undefined ? input[key] : current);

        const next = await this.prepare(
            {
                calledAt: pick("calledAt", existing.calledAt.toISOString()) ?? null,
                companyName: pick("companyName", existing.companyName) ?? null,
                // Firma adı değiştiyse ve yeni firma kaydı gönderilmediyse eski kayıt bağı kopar
                customerId:
                    input.customerId !== undefined
                        ? input.customerId
                        : input.companyName !== undefined && text(input.companyName) !== existing.companyName
                            ? null
                            : existing.customerId,
                callerName: pick("callerName", existing.callerName) ?? null,
                callerPhone: pick("callerPhone", existing.callerPhone) ?? null,
                outcome: input.outcome ?? existing.outcome,
                employeeId: pick("employeeId", existing.employeeId) ?? null,
                note: pick("note", existing.note) ?? null,
            },
            existing.employeeId,
        );

        const update: Prisma.SwitchboardCallUncheckedUpdateInput = { ...next };

        const wasPending = existing.outcome === "CALLBACK" && !existing.callbackAt;
        if (next.outcome !== "CALLBACK") {
            // Artık geri dönüş gerekmiyor: geri dönüş bilgisi temizlenir
            Object.assign(update, { callbackAt: null, callbackById: null, callbackNote: null });
        }
        if (
            next.outcome === "CALLBACK" &&
            !existing.callbackAt &&
            (!wasPending || next.employeeId !== existing.employeeId)
        ) {
            // Yeni (ya da başkasına devredilen) geri dönüş: kişinin rozeti yeniden yanar
            update.employeeSeenAt = null;
        }

        const updated = await this.repository.update(id, update);
        await this.audit(actorId, "UPDATE", id, `Düzenlendi: ${describe(updated)}`);
        return this.serialize(updated);
    }

    async remove(actorId: number, id: number): Promise<void> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();
        await this.repository.delete(id);
        await this.audit(actorId, "DELETE", id, `Silindi: ${describe(existing)}`);
    }

    /**
     * Geri dönüldü. Resepsiyon (canManage) ya da aramanın aktarıldığı kişi işaretleyebilir.
     */
    async markCallbackDone(
        actorId: number,
        id: number,
        canManage: boolean,
        callbackNote: string | null | undefined,
    ): Promise<SwitchboardCallItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();
        if (!canManage && existing.employeeId !== actorId) throw forbidden();

        if (!text(callbackNote)) {
            throw unprocessable("Geri dönüşte ne konuşulduğunu yazın.", "CALLBACK_NOTE_REQUIRED", "callbackNote");
        }
        if (existing.outcome !== "CALLBACK") {
            throw unprocessable("Bu arama için geri dönüş beklenmiyor.", "NO_CALLBACK");
        }

        const ok = await this.repository.markCallbackDone(id, actorId, text(callbackNote));
        if (!ok) {
            throw new AppError("Bu aramaya zaten geri dönülmüş.", {
                statusCode: HTTP_STATUS.CONFLICT,
                code: "CALLBACK_ALREADY_DONE",
            });
        }

        const fresh = (await this.repository.findById(id))!;
        await this.audit(actorId, "UPDATE", id, `Geri dönüldü: ${describe(fresh)}`);
        return this.serialize(fresh);
    }

    /* ---------- Çalışan: Aramalarım ---------- */

    /**
     * "Aramalarım" bu kişiye açık mı: izni varsa ya da kendisine aktarılmış en az
     * bir arama varsa. Kayıt bir kez olunca sayfa açık kalır.
     */
    async canViewMine(employeeId: number, hasPermission: boolean): Promise<boolean> {
        if (hasPermission) return true;
        return this.repository.hasAnyForEmployee(employeeId);
    }

    async listMine(employeeId: number): Promise<{ calls: SwitchboardCallItem[]; unseenCount: number }> {
        const list = await this.repository.listForEmployee(employeeId);
        const calls = list.map((item) => this.serialize(item));
        return { calls, unseenCount: calls.filter((call) => call.isUnseen).length };
    }

    countPendingForEmployee(employeeId: number): Promise<number> {
        return this.repository.countPendingForEmployee(employeeId);
    }

    markSeen(employeeId: number): Promise<void> {
        return this.repository.markSeen(employeeId);
    }

    /* ---------- Yardımcılar ---------- */

    /**
     * Formdan gelen bilgileri temizler ve kontrol eder.
     * keepEmployeeId: düzenlemede kayıttaki çalışan artık aktif olmasa da kalabilir.
     */
    private async prepare(
        input: {
            calledAt: string | null;
            companyName: string | null;
            customerId: number | null;
            callerName: string | null;
            callerPhone: string | null;
            outcome: SwitchboardCallOutcome;
            employeeId: number | null;
            note: string | null;
        },
        keepEmployeeId?: number | null,
    ) {
        const calledAt = input.calledAt ? new Date(input.calledAt) : new Date();
        if (Number.isNaN(calledAt.getTime())) {
            throw unprocessable("Geçerli bir tarih ve saat girin.", "INVALID_DATE", "calledAt");
        }
        if (calledAt.getTime() > Date.now() + FUTURE_TOLERANCE_MS) {
            throw unprocessable("Aramanın saati ileri bir zaman olamaz.", "FUTURE_CALL", "calledAt");
        }
        // Yalnızca bugünün aramaları kaydedilir
        if (istanbulDay(calledAt) !== todayInIstanbul()) {
            throw unprocessable(
                "Önceki günlere arama kaydı girilemez; yalnızca bugünün aramaları kaydedilir.",
                "PAST_DAY",
                "calledAt",
            );
        }

        let companyName = checked(checkCompanyName(input.companyName), "companyName");
        let customerId: number | null = null;
        if (input.customerId != null) {
            const customer = await this.repository.findCustomer(Number(input.customerId));
            if (!customer) {
                throw unprocessable("Firma bulunamadı.", "CUSTOMER_NOT_FOUND", "customerId");
            }
            customerId = customer.id;
            companyName ??= customer.name;
        }

        const name = checked(checkCallerName(input.callerName), "callerName");
        const callerName = name ? titleCaseName(name) : null;
        const callerPhone = checked(checkPhone(input.callerPhone), "callerPhone");

        if (!companyName && !callerName && !callerPhone) {
            throw unprocessable(
                "Arayanın firmasını, adını ya da telefonunu yazın.",
                "CALLER_REQUIRED",
                "companyName",
            );
        }

        const note = text(input.note);
        if (!note) {
            throw unprocessable("Görüşme notunu yazın.", "NOTE_REQUIRED", "note");
        }

        // Kişi isteğe bağlı: Aktarıldı + boş = resepsiyon cevapladı; Geri aranacak + boş = resepsiyon geri arar
        const employeeId = input.employeeId == null ? null : Number(input.employeeId);
        if (employeeId !== null && employeeId !== keepEmployeeId) {
            if (!(await this.repository.findActiveUser(employeeId))) {
                throw unprocessable("Çalışan bulunamadı.", "EMPLOYEE_NOT_FOUND", "employeeId");
            }
        }

        return {
            calledAt,
            companyName,
            customerId,
            callerName,
            callerPhone,
            // Eski "Resepsiyon cevapladı" seçeneği artık "Aktarıldı" (kişi boş)
            outcome: input.outcome === "HANDLED" ? ("CONNECTED" as const) : input.outcome,
            employeeId,
            note,
        };
    }

    private audit(
        actorId: number,
        action: "CREATE" | "UPDATE" | "DELETE",
        entityId: number,
        details: string,
    ) {
        return auditLogService.create({
            userId: actorId,
            action,
            module: "SWITCHBOARD_CALL",
            entityId,
            details,
        });
    }

    private serialize(call: SwitchboardCallWithRelations): SwitchboardCallItem {
        const isCallbackPending = call.outcome === "CALLBACK" && !call.callbackAt;
        return {
            id: call.id,
            calledAt: call.calledAt.toISOString(),
            companyName: call.companyName,
            customerId: call.customerId,
            callerName: call.callerName,
            callerPhone: call.callerPhone,
            outcome: call.outcome,
            employee: call.employee
                ? {
                    id: call.employee.id,
                    firstName: call.employee.firstName,
                    lastName: call.employee.lastName,
                    team: teamOf(call.employee),
                }
                : null,
            note: call.note,
            isCallbackPending,
            callbackAt: call.callbackAt?.toISOString() ?? null,
            callbackBy: call.callbackBy,
            callbackNote: call.callbackNote,
            isUnseen: isCallbackPending && !call.employeeSeenAt,
            createdBy: call.createdBy,
            createdAt: call.createdAt.toISOString(),
        };
    }
}