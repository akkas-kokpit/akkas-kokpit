import { AppError } from "../errors/app-error.js";
import type { Prisma, ShipmentStatus } from "../generated/prisma/client.js";
import type {
    ShipmentRepository,
    ShipmentWithRelations,
} from "../repositories/shipment.repository.js";
import type {
    CloseShipmentInput,
    CreateIncomingInput,
    CreateOutgoingInput,
    DeliverShipmentInput,
    SaveCarrierInput,
    SavePackageTypeInput,
    ShipmentDirectionValue,
    ShipmentEmployee,
    ShipmentItem,
    ShipmentOptions,
    ShipmentSettingsView,
    UpdateShipmentInput,
} from "../types/shipment.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
    istanbulDayStart,
    isValidDateString,
    todayInIstanbul,
} from "../utils/istanbul-date.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";
import { titleCaseName } from "../utils/title-case.js";
import { auditLogService } from "./audit-log.service.js";
import { sendPushToUser } from "./push.service.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Geçmiş aramasında en fazla bu kadar günlük aralık */
const MAX_HISTORY_DAYS = 366;
/** Hafta şeridi sayılarında en fazla bu kadar günlük aralık */
const MAX_COUNT_DAYS = 42;
/** Takip bağlantısında takip numarasının yerine geçen işaret */
const TRACKING_PLACEHOLDER = "{takipNo}";

function unprocessable(message: string, code: string, field?: string): AppError {
    return new AppError(message, {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code,
        ...(field ? { errors: [{ field, message }] } : {}),
    });
}

function notFound(message = "Kargo kaydı bulunamadı."): AppError {
    return new AppError(message, {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "SHIPMENT_NOT_FOUND",
    });
}

/** Kayıt bu arada başka biri tarafından kapatıldıysa verilen mesaj */
function stateChanged(shipment: ShipmentWithRelations): AppError {
    const messages: Record<ShipmentStatus, string> = {
        WAITING: "Kayıt güncellenemedi, listeyi yenileyip tekrar deneyin.",
        SHIPPED: "Kayıt güncellenemedi, listeyi yenileyip tekrar deneyin.",
        DELIVERED: "Bu kargo zaten teslim edildi olarak kapatılmış.",
        FORWARDED: "Bu kargo zaten başka yere gönderilmiş.",
        RETURNED: "Bu kargo zaten iade olarak kapatılmış.",
        CANCELLED: "Bu gönderi iptal edilmiş.",
    };
    return new AppError(messages[shipment.status], {
        statusCode: HTTP_STATUS.CONFLICT,
        code: "SHIPMENT_STATE_CHANGED",
    });
}

function text(value: string | null | undefined): string | null {
    const trimmed = value?.trim().replace(/\s+/g, " ");
    return trimmed ? trimmed : null;
}

/** Takip numarası: boşluklar atılır, harfler büyük yazılır */
function trackingText(value: string | null | undefined): string | null {
    const cleaned = value?.replace(/\s+/g, "").toLocaleUpperCase("tr-TR");
    return cleaned ? cleaned : null;
}

function teamOf(person: { teamMemberships: { team: { name: string } }[] }): string | null {
    return person.teamMemberships[0]?.team.name ?? null;
}

/** Bir anın İstanbul'a göre günü (YYYY-MM-DD) */
function istanbulDay(date: Date): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);
}

/**
 * Geliş gününden sonra bugüne kadar geçen iş günü (Pzt–Cuma) sayısı.
 * Bugün gelen 0, cuma gelip pazartesi bakılan 1 olur. Resmî tatiller sayılır.
 */
export function workDaysSince(from: Date, now = new Date()): number {
    const start = istanbulDayStart(istanbulDay(from));
    const end = istanbulDayStart(istanbulDay(now));
    let count = 0;
    for (let t = start.getTime() + DAY_MS; t <= end.getTime(); t += DAY_MS) {
        // Gün başı İstanbul'da 00:00 = UTC 21:00 (önceki gün); öğlen ile gün adı kesin bulunur
        const weekday = new Date(t + 12 * 60 * 60 * 1000).getUTCDay();
        if (weekday !== 0 && weekday !== 6) count += 1;
    }
    return count;
}

/** Kargo firmasının takip adresine takip numarasını yerleştirir */
export function buildTrackingLink(template: string | null | undefined, trackingNo: string | null): string | null {
    if (!template || !trackingNo) return null;
    const encoded = encodeURIComponent(trackingNo);
    return template.includes(TRACKING_PLACEHOLDER)
        ? template.split(TRACKING_PLACEHOLDER).join(encoded)
        : template;
}

function describe(shipment: ShipmentWithRelations): string {
    const who =
        shipment.direction === "INCOMING"
            ? `${shipment.senderName ?? "?"} → ${shipment.employee ? `${shipment.employee.firstName} ${shipment.employee.lastName}` : "?"}`
            : `→ ${shipment.recipientName ?? "?"}`;
    return [who, shipment.carrier?.name, shipment.trackingNo].filter(Boolean).join(", ");
}

export class ShipmentService {
    constructor(private readonly repository: ShipmentRepository) { }

    /* ---------- Seçenekler ---------- */

    async options(): Promise<ShipmentOptions> {
        const [[carriers, packageTypes, locations], settings] = await Promise.all([
            this.repository.listActiveOptions(),
            this.repository.getSettings(),
        ]);
        return {
            carriers: carriers.map((carrier) => ({
                id: carrier.id,
                name: carrier.name,
                hasTracking: !!carrier.trackingUrl,
            })),
            packageTypes,
            locations,
            reminderDays: settings.reminderDays,
        };
    }

    async employees(): Promise<ShipmentEmployee[]> {
        const users = await this.repository.listEmployees();
        return users.map((user) => ({
            id: user.id,
            firstName: user.firstName,
            lastName: user.lastName,
            team: teamOf(user),
        }));
    }

    /* ---------- Resepsiyon ---------- */

    /**
     * Açık kargolar (tarihten bağımsız) ve seçilen günde kapananlar.
     * Gün verilmezse bugün.
     */
    async open(locationId?: number, day?: string): Promise<ShipmentItem[]> {
        const date = day ?? todayInIstanbul();
        if (!isValidDateString(date)) {
            throw unprocessable("Geçerli bir tarih seçin.", "INVALID_DATE");
        }
        const dayStart = istanbulDayStart(date);
        const dayEnd = new Date(dayStart.getTime() + DAY_MS);
        const [list, settings] = await Promise.all([
            this.repository.listOpen(dayStart, dayEnd, locationId),
            this.repository.getSettings(),
        ]);
        return list.map((item) => this.serialize(item, settings.reminderDays));
    }

    async history(filter: {
        from?: string;
        to?: string;
        q?: string;
        direction?: ShipmentDirectionValue;
    }): Promise<ShipmentItem[]> {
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

        const [list, settings] = await Promise.all([
            this.repository.listHistory({ from, to, q: filter.q, direction: filter.direction }),
            this.repository.getSettings(),
        ]);
        return list.map((item) => this.serialize(item, settings.reminderDays));
    }

    /** Hafta şeridi: aralıktaki her günde kaydedilen kargo sayısı ("2026-12-07" → 3) */
    async dayCounts(filter: {
        from?: string;
        to?: string;
        locationId?: number;
    }): Promise<Record<string, number>> {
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

        const times = await this.repository.listRegisteredTimes(from, to, filter.locationId);
        const counts: Record<string, number> = {};
        for (const time of times) {
            const key = istanbulDay(time);
            counts[key] = (counts[key] ?? 0) + 1;
        }
        return counts;
    }

    countWaiting(): Promise<number> {
        return this.repository.countWaiting();
    }

    async createIncoming(actorId: number, input: CreateIncomingInput): Promise<ShipmentItem> {
        const employeeId = Number(input.employeeId);
        await this.assertEmployee(employeeId);
        const refs = await this.assertRefs({
            carrierId: input.carrierId == null ? null : Number(input.carrierId),
            packageTypeId: Number(input.packageTypeId),
            locationId: input.locationId == null ? null : Number(input.locationId),
        });

        const created = await this.repository.create({
            direction: "INCOMING",
            status: "WAITING",
            ...refs,
            trackingNo: trackingText(input.trackingNo),
            pieces: input.pieces ?? 1,
            employeeId,
            senderName: text(input.senderName),
            recipientName: null,
            recipientCompany: null,
            recipientAddress: null,
            recipientPhone: null,
            note: text(input.note),
            createdById: actorId,
        });

        await this.audit(actorId, "CREATE", created.id, `Gelen kargo: ${describe(created)}`);
        this.notifyArrival(created, actorId);
        return this.serializeFresh(created);
    }

    async createOutgoing(actorId: number, input: CreateOutgoingInput): Promise<ShipmentItem> {
        const employeeId = input.employeeId == null ? null : Number(input.employeeId);
        if (employeeId !== null) await this.assertEmployee(employeeId);
        const refs = await this.assertRefs({
            carrierId: input.carrierId == null ? null : Number(input.carrierId),
            packageTypeId: Number(input.packageTypeId),
            locationId: input.locationId == null ? null : Number(input.locationId),
        });

        const created = await this.repository.create({
            direction: "OUTGOING",
            status: "SHIPPED",
            ...refs,
            trackingNo: trackingText(input.trackingNo),
            pieces: input.pieces ?? 1,
            employeeId,
            senderName: null,
            // Kurum adı da olabilir ("SGK İl Müdürlüğü"): yazıldığı gibi kalır
            recipientName: text(input.recipientName),
            recipientCompany: text(input.recipientCompany),
            recipientAddress: text(input.recipientAddress),
            recipientPhone: text(input.recipientPhone),
            note: text(input.note),
            createdById: actorId,
        });

        await this.audit(actorId, "CREATE", created.id, `Giden kargo: ${describe(created)}`);
        return this.serializeFresh(created);
    }

    async update(actorId: number, id: number, input: UpdateShipmentInput): Promise<ShipmentItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();

        if (existing.status !== "WAITING" && existing.status !== "SHIPPED") {
            throw unprocessable("Kapanmış kargo kaydı düzenlenemez.", "SHIPMENT_CLOSED");
        }

        const isIncoming = existing.direction === "INCOMING";
        const data: Prisma.ShipmentUncheckedUpdateInput = {};

        if (input.trackingNo !== undefined) data.trackingNo = trackingText(input.trackingNo);
        if (input.pieces !== undefined) data.pieces = input.pieces;
        if (input.note !== undefined) data.note = text(input.note);

        if (isIncoming) {
            if (input.senderName !== undefined) data.senderName = text(input.senderName);
            if (input.employeeId !== undefined && input.employeeId !== existing.employeeId) {
                if (input.employeeId === null) {
                    throw unprocessable("Alıcı çalışanı seçin.", "EMPLOYEE_REQUIRED", "employeeId");
                }
                await this.assertEmployee(Number(input.employeeId));
                data.employeeId = Number(input.employeeId);
                // Yeni alıcıya bildirmek için rozet yeniden yanar
                data.employeeSeenAt = null;
            }
        } else {
            if (input.recipientName !== undefined) data.recipientName = text(input.recipientName);
            if (input.recipientCompany !== undefined) data.recipientCompany = text(input.recipientCompany);
            if (input.recipientAddress !== undefined) data.recipientAddress = text(input.recipientAddress);
            if (input.recipientPhone !== undefined) data.recipientPhone = text(input.recipientPhone);
            if (input.employeeId !== undefined && input.employeeId !== existing.employeeId) {
                if (input.employeeId !== null) await this.assertEmployee(Number(input.employeeId));
                data.employeeId = input.employeeId === null ? null : Number(input.employeeId);
            }
        }

        if (
            input.carrierId !== undefined ||
            input.packageTypeId !== undefined ||
            input.locationId !== undefined
        ) {
            const carrierId =
                input.carrierId !== undefined
                    ? input.carrierId === null ? null : Number(input.carrierId)
                    : existing.carrierId;
            const refs = await this.assertRefs(
                {
                    carrierId,
                    packageTypeId: Number(input.packageTypeId ?? existing.packageTypeId),
                    locationId:
                        input.locationId !== undefined
                            ? input.locationId === null ? null : Number(input.locationId)
                            : existing.locationId,
                },
                // Pasife alınmış eski seçimler kayıtta kalabilir
                {
                    carrierId: existing.carrierId,
                    packageTypeId: existing.packageTypeId,
                    locationId: existing.locationId,
                },
            );
            Object.assign(data, refs);
        }

        const updated = await this.repository.update(id, data);
        await this.audit(actorId, "UPDATE", id, `Düzenlendi: ${describe(updated)}`);
        // Gelen kargonun alıcısı değiştiyse yeni alıcıya bildirim
        if (isIncoming && data.employeeId !== undefined) this.notifyArrival(updated, actorId);
        return this.serializeFresh(updated);
    }

    /**
     * Teslim: gelen kargoyu alıcı (ya da onun yerine biri) teslim aldı; giden
     * kargo alıcısına ulaştı. deliveredTo verilmezse gelen kargoda alıcının adı yazılır.
     */
    async deliver(actorId: number, id: number, input: DeliverShipmentInput): Promise<ShipmentItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();

        const from: ShipmentStatus = existing.direction === "INCOMING" ? "WAITING" : "SHIPPED";
        if (existing.status !== from) throw stateChanged(existing);

        const employeeName = existing.employee
            ? `${existing.employee.firstName} ${existing.employee.lastName}`
            : null;
        const deliveredTo =
            existing.direction === "INCOMING"
                ? text(input.deliveredTo) ? titleCaseName(input.deliveredTo!) : employeeName
                : null;

        await this.close(existing, from, actorId, {
            status: "DELIVERED",
            deliveredTo,
        });

        await this.audit(
            actorId,
            "UPDATE",
            id,
            existing.direction === "INCOMING"
                ? `Teslim edildi: ${describe(existing)}${deliveredTo && deliveredTo !== employeeName ? ` (teslim alan: ${deliveredTo})` : ""}`
                : `Alıcıya ulaştı: ${describe(existing)}`,
        );
        return this.serializeFresh((await this.repository.findById(id))!);
    }

    /** Gelen kargo başka bir ofise / adrese yönlendirildi */
    async forward(actorId: number, id: number, closeNote: string): Promise<ShipmentItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();
        if (existing.direction !== "INCOMING") {
            throw unprocessable("Yalnızca gelen kargo başka yere gönderilebilir.", "NOT_INCOMING");
        }
        if (existing.status !== "WAITING") throw stateChanged(existing);

        await this.close(existing, "WAITING", actorId, {
            status: "FORWARDED",
            closeNote: text(closeNote),
        });
        await this.audit(actorId, "UPDATE", id, `Yönlendirildi: ${describe(existing)} → ${text(closeNote)}`);
        return this.serializeFresh((await this.repository.findById(id))!);
    }

    /** Gelen kargo göndericiye iade edildi ya da giden kargo iade döndü */
    async markReturned(actorId: number, id: number, input: CloseShipmentInput): Promise<ShipmentItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();

        const from: ShipmentStatus = existing.direction === "INCOMING" ? "WAITING" : "SHIPPED";
        if (existing.status !== from) throw stateChanged(existing);

        await this.close(existing, from, actorId, {
            status: "RETURNED",
            closeNote: text(input.closeNote),
        });
        await this.audit(actorId, "UPDATE", id, `İade: ${describe(existing)}`);
        return this.serializeFresh((await this.repository.findById(id))!);
    }

    /** Giden kargo iptal (yanlış kayıt ya da gönderilmekten vazgeçildi) */
    async cancel(actorId: number, id: number, input: CloseShipmentInput): Promise<ShipmentItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();
        if (existing.direction !== "OUTGOING") {
            throw unprocessable(
                "Gelen kargo iptal edilemez; teslim edin, yönlendirin ya da iade edin.",
                "NOT_OUTGOING",
            );
        }
        if (existing.status !== "SHIPPED") throw stateChanged(existing);

        await this.close(existing, "SHIPPED", actorId, {
            status: "CANCELLED",
            closeNote: text(input.closeNote),
        });
        await this.audit(actorId, "CANCEL", id, `Gönderi iptal: ${describe(existing)}`);
        return this.serializeFresh((await this.repository.findById(id))!);
    }

    /**
     * Yanlış girilen kaydı siler. Yalnızca açık kayıt (resepsiyonda bekleyen
     * gelen ya da yoldaki giden) silinebilir; kapanmış kargo gerçekten olmuş
     * bir iştir ve silinmez. Kaydın bilgileri işlem geçmişine yazılır.
     */
    async remove(actorId: number, id: number): Promise<void> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();

        const from: ShipmentStatus = existing.direction === "INCOMING" ? "WAITING" : "SHIPPED";
        if (existing.status !== from) {
            throw unprocessable("Kapanmış kargo kaydı silinemez.", "SHIPMENT_CLOSED");
        }

        if (!(await this.repository.deleteIfStatus(id, from))) {
            const fresh = await this.repository.findById(id);
            throw fresh ? stateChanged(fresh) : notFound();
        }

        const kind = existing.direction === "INCOMING" ? "Gelen" : "Giden";
        const createdBy = `${existing.createdBy.firstName} ${existing.createdBy.lastName}`;
        await this.audit(
            actorId,
            "DELETE",
            id,
            `${kind} kargo kaydı silindi: ${describe(existing)} (kayıt: ${existing.registeredAt.toISOString()}, giren: ${createdBy})`,
        );
    }

    /* ---------- Çalışan ---------- */

    /**
     * "Kargolarım" bu kişiye açık mı: izni varsa ya da adına (gelen alıcısı
     * ya da giden "kimin adına") en az bir kargo kaydı varsa. Kayıt bir kez
     * olunca sayfa açık kalır; kargo geldiğinde izin vermeye gerek kalmaz.
     */
    async canViewMine(employeeId: number, hasPermission: boolean): Promise<boolean> {
        if (hasPermission) return true;
        return this.repository.hasAnyForEmployee(employeeId);
    }

    async listMine(employeeId: number): Promise<{ shipments: ShipmentItem[]; unseenCount: number }> {
        const [list, unseenCount, settings] = await Promise.all([
            this.repository.listForEmployee(employeeId),
            this.repository.countUnseen(employeeId),
            this.repository.getSettings(),
        ]);
        return {
            shipments: list.map((item) => this.serialize(item, settings.reminderDays)),
            unseenCount,
        };
    }

    countUnseen(employeeId: number): Promise<number> {
        return this.repository.countUnseen(employeeId);
    }

    markSeen(employeeId: number): Promise<void> {
        return this.repository.markSeen(employeeId);
    }

    /* ---------- Ayarlar ---------- */

    async settings(): Promise<ShipmentSettingsView> {
        const [[carriers, packageTypes], settings] = await Promise.all([
            this.repository.listAllSettings(),
            this.repository.getSettings(),
        ]);
        return { carriers, packageTypes, reminderDays: settings.reminderDays };
    }

    async updateGeneral(actorId: number, input: { reminderDays: number }) {
        const updated = await this.repository.updateSettings({ reminderDays: input.reminderDays });
        await this.auditSetting(actorId, "genel", `Hatırlatma süresi: ${updated.reminderDays} iş günü`);
        return { reminderDays: updated.reminderDays };
    }

    async createCarrier(actorId: number, input: SaveCarrierInput) {
        const name = input.name.trim();
        const sortOrder = input.sortOrder ?? (await this.repository.nextSortOrder("carrier"));
        const created = await this.withUniqueName(
            () => this.repository.createCarrier({ name, trackingUrl: text(input.trackingUrl), sortOrder }),
            "Bu adla bir kargo firması zaten var.",
        );
        await this.auditSetting(actorId, `firma-${created.id}`, `Kargo firması eklendi: ${name}`);
        return created;
    }

    async updateCarrier(actorId: number, id: number, input: Partial<SaveCarrierInput>) {
        if (!(await this.repository.findCarrier(id))) throw notFound("Kargo firması bulunamadı.");
        const updated = await this.withUniqueName(
            () =>
                this.repository.updateCarrier(id, {
                    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
                    ...(input.trackingUrl !== undefined ? { trackingUrl: text(input.trackingUrl) } : {}),
                    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
                    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
                }),
            "Bu adla bir kargo firması zaten var.",
        );
        await this.auditSetting(actorId, `firma-${id}`, `Kargo firması güncellendi: ${updated.name}`);
        return updated;
    }

    async createPackageType(actorId: number, input: SavePackageTypeInput) {
        const name = input.name.trim();
        const sortOrder = input.sortOrder ?? (await this.repository.nextSortOrder("packageType"));
        const created = await this.withUniqueName(
            () =>
                this.repository.createPackageType({
                    name,
                    isOfficial: input.isOfficial ?? false,
                    sortOrder,
                }),
            "Bu adla bir paket türü zaten var.",
        );
        await this.auditSetting(actorId, `tur-${created.id}`, `Paket türü eklendi: ${name}`);
        return created;
    }

    async updatePackageType(actorId: number, id: number, input: Partial<SavePackageTypeInput>) {
        if (!(await this.repository.findPackageType(id))) throw notFound("Paket türü bulunamadı.");
        const updated = await this.withUniqueName(
            () =>
                this.repository.updatePackageType(id, {
                    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
                    ...(input.isOfficial !== undefined ? { isOfficial: input.isOfficial } : {}),
                    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
                    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
                }),
            "Bu adla bir paket türü zaten var.",
        );
        await this.auditSetting(actorId, `tur-${id}`, `Paket türü güncellendi: ${updated.name}`);
        return updated;
    }

    /* ---------- Yardımcılar ---------- */

    /**
     * Gelen kargonun alıcısına telefon / bilgisayar bildirimi. Arka planda
     * gider; hata kaydı durdurmaz. Kaydı alıcının kendisi girdiyse gitmez.
     */
    private notifyArrival(shipment: ShipmentWithRelations, actorId: number): void {
        const employeeId = shipment.employeeId;
        if (!employeeId || employeeId === actorId) return;

        const what = shipment.packageType.isOfficial ? "tebligat" : "kargo";
        const pieces = shipment.pieces > 1 ? ` (${shipment.pieces} adet)` : "";
        void sendPushToUser(employeeId, {
            title: `Size ${what} geldi`,
            body: `${shipment.senderName ?? "Gönderen belirtilmemiş"} · ${shipment.packageType.name}${pieces}. Resepsiyondan alabilirsiniz.`,
            url: "/kargolarim",
            tag: `shipment-${shipment.id}`,
        }).catch((error) => {
            console.error("[bildirim] Kargo bildirimi gönderilemedi:", error);
        });
    }

    private async close(
        existing: ShipmentWithRelations,
        from: ShipmentStatus,
        actorId: number,
        data: Prisma.ShipmentUncheckedUpdateManyInput,
    ): Promise<void> {
        const ok = await this.repository.transition(existing.id, from, {
            ...data,
            closedAt: new Date(),
            closedById: actorId,
        });
        if (!ok) {
            const fresh = await this.repository.findById(existing.id);
            throw fresh ? stateChanged(fresh) : notFound();
        }
    }

    private audit(
        actorId: number,
        action: "CREATE" | "UPDATE" | "CANCEL" | "DELETE",
        entityId: number,
        details: string,
    ) {
        return auditLogService.create({
            userId: actorId,
            action,
            module: "SHIPMENT",
            entityId,
            details,
        });
    }

    private auditSetting(actorId: number, entityId: string, details: string) {
        return auditLogService.create({
            userId: actorId,
            action: "UPDATE",
            module: "SHIPMENT",
            entityId: `ayar-${entityId}`,
            details,
        });
    }

    private async withUniqueName<T>(action: () => Promise<T>, message: string): Promise<T> {
        try {
            return await action();
        } catch (error) {
            if (isUniqueConstraintError(error)) {
                throw new AppError(message, {
                    statusCode: HTTP_STATUS.CONFLICT,
                    code: "NAME_IN_USE",
                    errors: [{ field: "name", message }],
                });
            }
            throw error;
        }
    }

    private async assertEmployee(employeeId: number): Promise<void> {
        if (!Number.isInteger(employeeId) || !(await this.repository.findActiveUser(employeeId))) {
            throw unprocessable("Çalışan bulunamadı.", "EMPLOYEE_NOT_FOUND", "employeeId");
        }
    }

    /**
     * Kargo firması, paket türü ve lokasyon geçerli mi.
     * keep: kayıtta zaten olan seçimler pasife alınmış olsa da kabul edilir.
     */
    private async assertRefs(
        refs: { carrierId: number | null; packageTypeId: number; locationId: number | null },
        keep: { carrierId?: number | null; packageTypeId?: number; locationId?: number | null } = {},
    ): Promise<{ carrierId: number | null; packageTypeId: number; locationId: number | null }> {
        const [carrier, packageType, location] = await Promise.all([
            refs.carrierId === null ? Promise.resolve(null) : this.repository.findCarrier(refs.carrierId),
            this.repository.findPackageType(refs.packageTypeId),
            refs.locationId === null ? Promise.resolve(null) : this.repository.findLocation(refs.locationId),
        ]);

        if (refs.carrierId !== null && (!carrier || (!carrier.isActive && carrier.id !== keep.carrierId))) {
            throw unprocessable("Kargo firması bulunamadı.", "CARRIER_NOT_FOUND", "carrierId");
        }
        if (!packageType || (!packageType.isActive && packageType.id !== keep.packageTypeId)) {
            throw unprocessable("Paket türünü seçin.", "PACKAGE_TYPE_NOT_FOUND", "packageTypeId");
        }
        if (refs.locationId !== null && (!location || (!location.isActive && location.id !== keep.locationId))) {
            throw unprocessable("Lokasyonu seçin.", "LOCATION_NOT_FOUND", "locationId");
        }

        return refs;
    }

    private async serializeFresh(shipment: ShipmentWithRelations): Promise<ShipmentItem> {
        const settings = await this.repository.getSettings();
        return this.serialize(shipment, settings.reminderDays);
    }

    private serialize(shipment: ShipmentWithRelations, reminderDays: number): ShipmentItem {
        const isWaiting = shipment.direction === "INCOMING" && shipment.status === "WAITING";
        const waitingWorkDays = isWaiting ? workDaysSince(shipment.registeredAt) : null;

        return {
            id: shipment.id,
            direction: shipment.direction,
            status: shipment.status,
            carrier: shipment.carrier ? { id: shipment.carrier.id, name: shipment.carrier.name } : null,
            trackingNo: shipment.trackingNo,
            trackingLink: buildTrackingLink(shipment.carrier?.trackingUrl, shipment.trackingNo),
            packageType: shipment.packageType,
            pieces: shipment.pieces,
            location: shipment.location,
            employee: shipment.employee
                ? {
                    id: shipment.employee.id,
                    firstName: shipment.employee.firstName,
                    lastName: shipment.employee.lastName,
                    team: teamOf(shipment.employee),
                }
                : null,
            senderName: shipment.senderName,
            recipientName: shipment.recipientName,
            recipientCompany: shipment.recipientCompany,
            recipientAddress: shipment.recipientAddress,
            recipientPhone: shipment.recipientPhone,
            note: shipment.note,
            registeredAt: shipment.registeredAt.toISOString(),
            closedAt: shipment.closedAt?.toISOString() ?? null,
            deliveredTo: shipment.deliveredTo,
            closeNote: shipment.closeNote,
            createdBy: shipment.createdBy,
            closedBy: shipment.closedBy,
            waitingWorkDays,
            isOverdue: waitingWorkDays !== null && waitingWorkDays >= reminderDays,
            isUnseen: isWaiting && !shipment.employeeSeenAt,
            createdAt: shipment.createdAt.toISOString(),
        };
    }
}