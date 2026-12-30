import { access } from "node:fs/promises";

import { AppError } from "../errors/app-error.js";
import type {
    IsgCalibrationRow,
    IsgInsurancePolicyRow,
    IsgMachineRow,
    IsgMaintenanceRow,
    IsgPeriodicControlRow,
    IsgTrackingRepository,
    IsgTrainingRow,
    IsgTrainingTypeRow,
} from "../repositories/isg-tracking.repository.js";
import type { IsgTrackingExportSheet, IsgTrackingFileKind } from "../schemas/isg-tracking.schema.js";
import type {
    CreateIsgCalibrationInput,
    CreateIsgInsuranceInput,
    CreateIsgMachineInput,
    CreateIsgMaintenanceInput,
    CreateIsgPeriodicControlInput,
    CreateIsgTrainingInput,
    CreateIsgTrainingTypeInput,
    IsgCalibrationItem,
    IsgInsurancePolicyItem,
    IsgFileInfo,
    IsgMachineItem,
    IsgMaintenanceItem,
    IsgMaintenanceType,
    IsgPeriodicControlItem,
    IsgPersonItem,
    IsgTrackingActor,
    IsgTrackingFile,
    IsgTrainingItem,
    IsgTrainingTypeItem,
    UpdateIsgCalibrationInput,
    UpdateIsgInsuranceInput,
    UpdateIsgMachineInput,
    UpdateIsgMaintenanceInput,
    UpdateIsgPeriodicControlInput,
    UpdateIsgTrainingInput,
    UpdateIsgTrainingTypeInput,
} from "../types/isg-tracking.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { buildIsgTrackingWorkbook } from "../utils/isg-tracking-excel.js";
import {
    addMonths,
    toDateString,
    toDateStringOrNull,
    toDbDate,
} from "../utils/isg-tracking-dates.js";
import {
    isgTrackingFilePath,
    isgTrackingMimeFor,
    removeIsgTrackingFile,
} from "../utils/isg-tracking-storage.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";
import { cleanFileName, isInlineViewable } from "../utils/report-storage.js";

/* ------------------------------ Yardımcılar ------------------------------ */

/** undefined = dokunma, boş metin = null */
function text(value: string | null | undefined): string | null | undefined {
    if (value === undefined) return undefined;
    const trimmed = value?.trim() ?? "";
    return trimmed === "" ? null : trimmed;
}

function dbDate(value: string | null | undefined): Date | null | undefined {
    if (value === undefined) return undefined;
    return value === null ? null : toDbDate(value);
}

function notFound(message: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code: "ISG_TRACKING_NOT_FOUND" });
}

function invalid(message: string, code: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });
}

function fileInfo(
    fileName: string | null,
    mimeType: string | null,
    size: number | null,
): IsgFileInfo | null {
    return fileName && mimeType ? { fileName, mimeType, size: size ?? 0 } : null;
}

function fullName(person: { firstName: string; lastName: string }): string {
    return `${person.firstName} ${person.lastName}`.trim();
}

/** Bakım tipine göre önerilen sonraki bakım: aylık +1 ay, yıllık +1 yıl, diğerleri boş */
export function suggestedNextMaintenance(type: IsgMaintenanceType, date: string): string | null {
    if (type === "MONTHLY") return addMonths(date, 1);
    if (type === "ANNUAL") return addMonths(date, 12);
    return null;
}

/** Garanti bitişi = satın alma tarihi + garanti süresi; biri boşsa hesaplanmaz */
function warrantyEnd(purchaseDate: string | null, warrantyMonths: number | null): string | null {
    return purchaseDate && warrantyMonths ? addMonths(purchaseDate, warrantyMonths) : null;
}

/** Sonraki tarih, işlem tarihinden önce olamaz */
function assertNotBefore(later: string | null | undefined, earlier: string, message: string): void {
    if (later && later < earlier) throw invalid(message, "INVALID_DATE_ORDER");
}

/* -------------------------------- Dönüşüm -------------------------------- */

function toPerson(row: { id: number; firstName: string; lastName: string; isActive: boolean }): IsgPersonItem {
    return { id: row.id, fullName: fullName(row), isActive: row.isActive };
}

function toTrainingType(row: IsgTrainingTypeRow): IsgTrainingTypeItem {
    return {
        id: row.id,
        name: row.name,
        validityMonths: row.validityMonths,
        isActive: row.isActive,
        recordCount: row._count.records,
    };
}

function toTraining(row: IsgTrainingRow): IsgTrainingItem {
    return {
        id: row.id,
        person: toPerson(row.user),
        trainingType: row.trainingType,
        trainingDate: toDateString(row.trainingDate),
        validUntil: toDateStringOrNull(row.validUntil),
        provider: row.provider,
        note: row.note,
        certificate: fileInfo(row.certificateFileName, row.certificateMimeType, row.certificateSize),
        updatedAt: row.updatedAt.toISOString(),
    };
}

function toMaintenance(row: IsgMaintenanceRow): IsgMaintenanceItem {
    return {
        id: row.id,
        machineId: row.machineId,
        type: row.type,
        maintenanceDate: toDateString(row.maintenanceDate),
        nextDate: toDateStringOrNull(row.nextDate),
        performedBy: row.performedBy,
        note: row.note,
        file: fileInfo(row.fileName, row.mimeType, row.size),
    };
}

function toCalibration(row: IsgCalibrationRow): IsgCalibrationItem {
    return {
        id: row.id,
        machineId: row.machineId,
        calibrationDate: toDateString(row.calibrationDate),
        result: row.result,
        nextDate: toDateStringOrNull(row.nextDate),
        performedBy: row.performedBy,
        certificateNo: row.certificateNo,
        note: row.note,
        file: fileInfo(row.fileName, row.mimeType, row.size),
    };
}

function toPeriodicControl(row: IsgPeriodicControlRow): IsgPeriodicControlItem {
    return {
        id: row.id,
        machineId: row.machineId,
        controlDate: toDateString(row.controlDate),
        result: row.result,
        nextDate: toDateStringOrNull(row.nextDate),
        performedBy: row.performedBy,
        reportNo: row.reportNo,
        note: row.note,
        file: fileInfo(row.fileName, row.mimeType, row.size),
    };
}

function toInsurance(row: IsgInsurancePolicyRow): IsgInsurancePolicyItem {
    return {
        id: row.id,
        machineId: row.machineId,
        insurer: row.insurer,
        policyNo: row.policyNo,
        startDate: toDateString(row.startDate),
        endDate: toDateString(row.endDate),
        note: row.note,
        file: fileInfo(row.fileName, row.mimeType, row.size),
    };
}

function toMachine(row: IsgMachineRow): IsgMachineItem {
    return {
        id: row.id,
        name: row.name,
        brand: row.brand,
        model: row.modelName,
        serialNumber: row.serialNumber,
        location: row.location,
        supplier: row.supplier,
        purchaseDate: toDateStringOrNull(row.purchaseDate),
        warrantyMonths: row.warrantyMonths,
        warrantyEndDate: toDateStringOrNull(row.warrantyEndDate),
        requiresCalibration: row.requiresCalibration,
        requiresPeriodicControl: row.requiresPeriodicControl,
        note: row.note,
        contract: fileInfo(row.contractFileName, row.contractMimeType, row.contractSize),
        isActive: row.isActive,
        maintenances: row.maintenances.map(toMaintenance),
        calibrations: row.calibrations.map(toCalibration),
        periodicControls: row.periodicControls.map(toPeriodicControl),
        insurancePolicies: row.insurancePolicies.map(toInsurance),
    };
}

/** Kayıttaki dosya alanları (tabloya göre adları farklı) */
type StoredFile = { storedName: string | null; fileName: string | null; mimeType: string | null };

/* -------------------------------- Servis -------------------------------- */

export class IsgTrackingService {
    constructor(private readonly repository: IsgTrackingRepository) { }

    /* ------------------------------- Kişiler ------------------------------- */

    async listPeople(): Promise<IsgPersonItem[]> {
        return (await this.repository.listPeople()).map(toPerson);
    }

    /* ---------------------------- Eğitim türleri ---------------------------- */

    async listTrainingTypes(): Promise<IsgTrainingTypeItem[]> {
        return (await this.repository.listTrainingTypes()).map(toTrainingType);
    }

    async createTrainingType(input: CreateIsgTrainingTypeInput): Promise<IsgTrainingTypeItem> {
        try {
            const created = await this.repository.createTrainingType({
                name: input.name.trim(),
                validityMonths: input.validityMonths ?? null,
                sortOrder: await this.repository.nextTrainingTypeOrder(),
            });
            return { ...this.typeItem(created), recordCount: 0 };
        } catch (error) {
            throw this.duplicateTypeName(error);
        }
    }

    async updateTrainingType(id: number, input: UpdateIsgTrainingTypeInput): Promise<IsgTrainingTypeItem> {
        if (!(await this.repository.findTrainingType(id))) throw notFound("Eğitim türü bulunamadı.");

        try {
            await this.repository.updateTrainingType(id, {
                name: input.name?.trim(),
                validityMonths: input.validityMonths,
                isActive: input.isActive,
            });
        } catch (error) {
            throw this.duplicateTypeName(error);
        }

        const types = await this.listTrainingTypes();
        return types.find((type) => type.id === id)!;
    }

    private typeItem(row: { id: number; name: string; validityMonths: number | null; isActive: boolean }) {
        return { id: row.id, name: row.name, validityMonths: row.validityMonths, isActive: row.isActive };
    }

    private duplicateTypeName(error: unknown): unknown {
        return isUniqueConstraintError(error)
            ? new AppError("Bu adla bir eğitim türü zaten var.", {
                statusCode: HTTP_STATUS.CONFLICT,
                code: "ISG_TRAINING_TYPE_EXISTS",
            })
            : error;
    }

    /* ------------------------------- Eğitimler ------------------------------ */

    async listTrainings(): Promise<IsgTrainingItem[]> {
        return (await this.repository.listTrainings()).map(toTraining);
    }

    async createTraining(actor: IsgTrackingActor, input: CreateIsgTrainingInput): Promise<IsgTrainingItem> {
        if (!(await this.repository.findPerson(input.userId))) throw notFound("Personel bulunamadı.");

        const type = await this.repository.findTrainingType(input.trainingTypeId);
        if (!type) throw notFound("Eğitim türü bulunamadı.");
        if (!type.isActive) throw invalid("Bu eğitim türü pasif; başka bir tür seçin.", "ISG_TRAINING_TYPE_INACTIVE");

        // Bitiş gönderilmediyse türün geçerlilik süresinden hesaplanır
        const validUntil =
            input.validUntil !== undefined
                ? input.validUntil
                : type.validityMonths
                    ? addMonths(input.trainingDate, type.validityMonths)
                    : null;
        assertNotBefore(validUntil, input.trainingDate, "Geçerlilik bitişi eğitim tarihinden önce olamaz.");

        const created = await this.repository.createTraining({
            userId: input.userId,
            trainingTypeId: input.trainingTypeId,
            trainingDate: toDbDate(input.trainingDate),
            validUntil: dbDate(validUntil),
            provider: text(input.provider),
            note: text(input.note),
            createdById: actor.id,
        });
        return toTraining(created);
    }

    async updateTraining(
        actor: IsgTrackingActor,
        id: number,
        input: UpdateIsgTrainingInput,
    ): Promise<IsgTrainingItem> {
        const current = await this.repository.findTraining(id);
        if (!current) throw notFound("Eğitim kaydı bulunamadı.");

        if (input.userId !== undefined && input.userId !== current.userId) {
            if (!(await this.repository.findPerson(input.userId))) throw notFound("Personel bulunamadı.");
        }
        if (input.trainingTypeId !== undefined && input.trainingTypeId !== current.trainingTypeId) {
            const type = await this.repository.findTrainingType(input.trainingTypeId);
            if (!type) throw notFound("Eğitim türü bulunamadı.");
            if (!type.isActive) {
                throw invalid("Bu eğitim türü pasif; başka bir tür seçin.", "ISG_TRAINING_TYPE_INACTIVE");
            }
        }

        const trainingDate = input.trainingDate ?? toDateString(current.trainingDate);
        const validUntil =
            input.validUntil !== undefined ? input.validUntil : toDateStringOrNull(current.validUntil);
        assertNotBefore(validUntil, trainingDate, "Geçerlilik bitişi eğitim tarihinden önce olamaz.");

        const updated = await this.repository.updateTraining(id, {
            userId: input.userId,
            trainingTypeId: input.trainingTypeId,
            trainingDate: input.trainingDate ? toDbDate(input.trainingDate) : undefined,
            validUntil: dbDate(input.validUntil),
            provider: text(input.provider),
            note: text(input.note),
            updatedById: actor.id,
        });
        return toTraining(updated);
    }

    /** Kayıt silinmez, listeden kalkar (deletedAt). Sertifika dosyası saklanır. */
    async deleteTraining(actor: IsgTrackingActor, id: number): Promise<IsgTrainingItem> {
        const current = await this.repository.findTraining(id);
        if (!current) throw notFound("Eğitim kaydı bulunamadı.");

        const deleted = await this.repository.updateTraining(id, {
            deletedAt: new Date(),
            deletedById: actor.id,
        });
        return toTraining(deleted);
    }

    /* ------------------------------- Makineler ------------------------------ */

    async listMachines(): Promise<IsgMachineItem[]> {
        return (await this.repository.listMachines()).map(toMachine);
    }

    async createMachine(actor: IsgTrackingActor, input: CreateIsgMachineInput): Promise<IsgMachineItem> {
        const purchaseDate = input.purchaseDate ?? null;
        const warrantyMonths = input.warrantyMonths ?? null;

        const created = await this.repository.createMachine({
            name: input.name.trim(),
            brand: text(input.brand),
            modelName: text(input.model),
            serialNumber: text(input.serialNumber),
            location: text(input.location),
            supplier: text(input.supplier),
            purchaseDate: dbDate(purchaseDate),
            warrantyMonths,
            warrantyEndDate: dbDate(warrantyEnd(purchaseDate, warrantyMonths)),
            requiresCalibration: input.requiresCalibration ?? false,
            requiresPeriodicControl: input.requiresPeriodicControl ?? false,
            note: text(input.note),
            createdById: actor.id,
        });
        return toMachine(created);
    }

    async updateMachine(
        actor: IsgTrackingActor,
        id: number,
        input: UpdateIsgMachineInput,
    ): Promise<IsgMachineItem> {
        const current = await this.repository.findMachine(id);
        if (!current) throw notFound("Makine bulunamadı.");

        // Garanti bitişi her zaman güncel satın alma tarihi ve süreden yeniden hesaplanır
        const purchaseDate =
            input.purchaseDate !== undefined ? input.purchaseDate : toDateStringOrNull(current.purchaseDate);
        const warrantyMonths =
            input.warrantyMonths !== undefined ? input.warrantyMonths : current.warrantyMonths;

        const updated = await this.repository.updateMachine(id, {
            name: input.name?.trim(),
            brand: text(input.brand),
            modelName: text(input.model),
            serialNumber: text(input.serialNumber),
            location: text(input.location),
            supplier: text(input.supplier),
            purchaseDate: dbDate(input.purchaseDate),
            warrantyMonths: input.warrantyMonths,
            warrantyEndDate: dbDate(warrantyEnd(purchaseDate, warrantyMonths)),
            requiresCalibration: input.requiresCalibration,
            requiresPeriodicControl: input.requiresPeriodicControl,
            note: text(input.note),
            isActive: input.isActive,
            updatedById: actor.id,
        });
        return toMachine(updated);
    }

    private async activeMachine(id: number): Promise<IsgMachineRow> {
        const machine = await this.repository.findMachine(id);
        if (!machine) throw notFound("Makine bulunamadı.");
        if (!machine.isActive) {
            throw invalid("Makine pasif; önce makineyi aktif yapın.", "ISG_MACHINE_INACTIVE");
        }
        return machine;
    }

    /* --------------------------------- Bakım -------------------------------- */

    async createMaintenance(
        actor: IsgTrackingActor,
        machineId: number,
        input: CreateIsgMaintenanceInput,
    ): Promise<IsgMaintenanceItem> {
        await this.activeMachine(machineId);

        const nextDate =
            input.nextDate !== undefined
                ? input.nextDate
                : suggestedNextMaintenance(input.type, input.maintenanceDate);
        assertNotBefore(nextDate, input.maintenanceDate, "Sonraki bakım tarihi bakım tarihinden önce olamaz.");

        const created = await this.repository.createMaintenance({
            machineId,
            type: input.type,
            maintenanceDate: toDbDate(input.maintenanceDate),
            nextDate: dbDate(nextDate),
            performedBy: text(input.performedBy),
            note: text(input.note),
            createdById: actor.id,
        });
        return toMaintenance(created);
    }

    async updateMaintenance(
        actor: IsgTrackingActor,
        id: number,
        input: UpdateIsgMaintenanceInput,
    ): Promise<IsgMaintenanceItem> {
        const current = await this.repository.findMaintenance(id);
        if (!current) throw notFound("Bakım kaydı bulunamadı.");

        const date = input.maintenanceDate ?? toDateString(current.maintenanceDate);
        const nextDate = input.nextDate !== undefined ? input.nextDate : toDateStringOrNull(current.nextDate);
        assertNotBefore(nextDate, date, "Sonraki bakım tarihi bakım tarihinden önce olamaz.");

        const updated = await this.repository.updateMaintenance(id, {
            type: input.type,
            maintenanceDate: input.maintenanceDate ? toDbDate(input.maintenanceDate) : undefined,
            nextDate: dbDate(input.nextDate),
            performedBy: text(input.performedBy),
            note: text(input.note),
            updatedById: actor.id,
        });
        return toMaintenance(updated);
    }

    async deleteMaintenance(actor: IsgTrackingActor, id: number): Promise<IsgMaintenanceItem> {
        if (!(await this.repository.findMaintenance(id))) throw notFound("Bakım kaydı bulunamadı.");
        const deleted = await this.repository.updateMaintenance(id, {
            deletedAt: new Date(),
            deletedById: actor.id,
        });
        return toMaintenance(deleted);
    }

    /* ------------------------------ Kalibrasyon ----------------------------- */

    async createCalibration(
        actor: IsgTrackingActor,
        machineId: number,
        input: CreateIsgCalibrationInput,
    ): Promise<IsgCalibrationItem> {
        await this.activeMachine(machineId);

        const nextDate = input.nextDate ?? null;
        assertNotBefore(nextDate, input.calibrationDate, "Sonraki kalibrasyon tarihi kalibrasyon tarihinden önce olamaz.");

        const created = await this.repository.createCalibration({
            machineId,
            calibrationDate: toDbDate(input.calibrationDate),
            result: input.result,
            nextDate: dbDate(nextDate),
            performedBy: text(input.performedBy),
            certificateNo: text(input.certificateNo),
            note: text(input.note),
            createdById: actor.id,
        });
        return toCalibration(created);
    }

    async updateCalibration(
        actor: IsgTrackingActor,
        id: number,
        input: UpdateIsgCalibrationInput,
    ): Promise<IsgCalibrationItem> {
        const current = await this.repository.findCalibration(id);
        if (!current) throw notFound("Kalibrasyon kaydı bulunamadı.");

        const date = input.calibrationDate ?? toDateString(current.calibrationDate);
        const nextDate = input.nextDate !== undefined ? input.nextDate : toDateStringOrNull(current.nextDate);
        assertNotBefore(nextDate, date, "Sonraki kalibrasyon tarihi kalibrasyon tarihinden önce olamaz.");

        const updated = await this.repository.updateCalibration(id, {
            calibrationDate: input.calibrationDate ? toDbDate(input.calibrationDate) : undefined,
            result: input.result,
            nextDate: dbDate(input.nextDate),
            performedBy: text(input.performedBy),
            certificateNo: text(input.certificateNo),
            note: text(input.note),
            updatedById: actor.id,
        });
        return toCalibration(updated);
    }

    async deleteCalibration(actor: IsgTrackingActor, id: number): Promise<IsgCalibrationItem> {
        if (!(await this.repository.findCalibration(id))) throw notFound("Kalibrasyon kaydı bulunamadı.");
        const deleted = await this.repository.updateCalibration(id, {
            deletedAt: new Date(),
            deletedById: actor.id,
        });
        return toCalibration(deleted);
    }

    /* --------------------------- Periyodik kontrol -------------------------- */

    async createPeriodicControl(
        actor: IsgTrackingActor,
        machineId: number,
        input: CreateIsgPeriodicControlInput,
    ): Promise<IsgPeriodicControlItem> {
        await this.activeMachine(machineId);

        const nextDate = input.nextDate ?? null;
        assertNotBefore(nextDate, input.controlDate, "Sonraki kontrol tarihi kontrol tarihinden önce olamaz.");

        const created = await this.repository.createPeriodicControl({
            machineId,
            controlDate: toDbDate(input.controlDate),
            result: input.result,
            nextDate: dbDate(nextDate),
            performedBy: text(input.performedBy),
            reportNo: text(input.reportNo),
            note: text(input.note),
            createdById: actor.id,
        });
        return toPeriodicControl(created);
    }

    async updatePeriodicControl(
        actor: IsgTrackingActor,
        id: number,
        input: UpdateIsgPeriodicControlInput,
    ): Promise<IsgPeriodicControlItem> {
        const current = await this.repository.findPeriodicControl(id);
        if (!current) throw notFound("Periyodik kontrol kaydı bulunamadı.");

        const date = input.controlDate ?? toDateString(current.controlDate);
        const nextDate = input.nextDate !== undefined ? input.nextDate : toDateStringOrNull(current.nextDate);
        assertNotBefore(nextDate, date, "Sonraki kontrol tarihi kontrol tarihinden önce olamaz.");

        const updated = await this.repository.updatePeriodicControl(id, {
            controlDate: input.controlDate ? toDbDate(input.controlDate) : undefined,
            result: input.result,
            nextDate: dbDate(input.nextDate),
            performedBy: text(input.performedBy),
            reportNo: text(input.reportNo),
            note: text(input.note),
            updatedById: actor.id,
        });
        return toPeriodicControl(updated);
    }

    async deletePeriodicControl(actor: IsgTrackingActor, id: number): Promise<IsgPeriodicControlItem> {
        if (!(await this.repository.findPeriodicControl(id))) {
            throw notFound("Periyodik kontrol kaydı bulunamadı.");
        }
        const deleted = await this.repository.updatePeriodicControl(id, {
            deletedAt: new Date(),
            deletedById: actor.id,
        });
        return toPeriodicControl(deleted);
    }

    /* -------------------------------- Sigorta ------------------------------- */

    async createInsurance(
        actor: IsgTrackingActor,
        machineId: number,
        input: CreateIsgInsuranceInput,
    ): Promise<IsgInsurancePolicyItem> {
        await this.activeMachine(machineId);
        assertNotBefore(input.endDate, input.startDate, "Poliçe bitişi başlangıçtan önce olamaz.");

        const created = await this.repository.createInsurance({
            machineId,
            insurer: input.insurer.trim(),
            policyNo: text(input.policyNo),
            startDate: toDbDate(input.startDate),
            endDate: toDbDate(input.endDate),
            note: text(input.note),
            createdById: actor.id,
        });
        return toInsurance(created);
    }

    async updateInsurance(
        actor: IsgTrackingActor,
        id: number,
        input: UpdateIsgInsuranceInput,
    ): Promise<IsgInsurancePolicyItem> {
        const current = await this.repository.findInsurance(id);
        if (!current) throw notFound("Sigorta poliçesi bulunamadı.");

        const startDate = input.startDate ?? toDateString(current.startDate);
        const endDate = input.endDate ?? toDateString(current.endDate);
        assertNotBefore(endDate, startDate, "Poliçe bitişi başlangıçtan önce olamaz.");

        const updated = await this.repository.updateInsurance(id, {
            insurer: input.insurer?.trim(),
            policyNo: text(input.policyNo),
            startDate: input.startDate ? toDbDate(input.startDate) : undefined,
            endDate: input.endDate ? toDbDate(input.endDate) : undefined,
            note: text(input.note),
            updatedById: actor.id,
        });
        return toInsurance(updated);
    }

    async deleteInsurance(actor: IsgTrackingActor, id: number): Promise<IsgInsurancePolicyItem> {
        if (!(await this.repository.findInsurance(id))) throw notFound("Sigorta poliçesi bulunamadı.");
        const deleted = await this.repository.updateInsurance(id, {
            deletedAt: new Date(),
            deletedById: actor.id,
        });
        return toInsurance(deleted);
    }

    /* -------------------------------- Dosyalar ------------------------------- */

    /** Kaydın şu anki dosyası; kayıt yoksa 404 */
    private async storedFile(kind: IsgTrackingFileKind, id: number): Promise<StoredFile> {
        switch (kind) {
            case "trainings": {
                const row = await this.repository.findTraining(id);
                if (!row) throw notFound("Eğitim kaydı bulunamadı.");
                return {
                    storedName: row.certificateStoredName,
                    fileName: row.certificateFileName,
                    mimeType: row.certificateMimeType,
                };
            }
            case "machines": {
                const row = await this.repository.findMachine(id);
                if (!row) throw notFound("Makine bulunamadı.");
                return {
                    storedName: row.contractStoredName,
                    fileName: row.contractFileName,
                    mimeType: row.contractMimeType,
                };
            }
            case "maintenances": {
                const row = await this.repository.findMaintenance(id);
                if (!row) throw notFound("Bakım kaydı bulunamadı.");
                return { storedName: row.storedName, fileName: row.fileName, mimeType: row.mimeType };
            }
            case "calibrations": {
                const row = await this.repository.findCalibration(id);
                if (!row) throw notFound("Kalibrasyon kaydı bulunamadı.");
                return { storedName: row.storedName, fileName: row.fileName, mimeType: row.mimeType };
            }
            case "periodic-controls": {
                const row = await this.repository.findPeriodicControl(id);
                if (!row) throw notFound("Periyodik kontrol kaydı bulunamadı.");
                return { storedName: row.storedName, fileName: row.fileName, mimeType: row.mimeType };
            }
            case "insurances": {
                const row = await this.repository.findInsurance(id);
                if (!row) throw notFound("Sigorta poliçesi bulunamadı.");
                return { storedName: row.storedName, fileName: row.fileName, mimeType: row.mimeType };
            }
        }
    }

    /**
     * Sertifika / sözleşme / form yükler. Kayıtta dosya varsa yenisiyle
     * değiştirilir ve eskisi diskten silinir. Hata olursa yüklenen dosya silinir.
     */
    async uploadFile(
        actor: IsgTrackingActor,
        kind: IsgTrackingFileKind,
        id: number,
        file: Express.Multer.File | undefined,
    ): Promise<void> {
        if (!file) throw invalid("Yüklenecek dosya seçilmedi.", "FILE_REQUIRED");

        try {
            const previous = await this.storedFile(kind, id);
            const fileName = cleanFileName(file.originalname);
            const mimeType = isgTrackingMimeFor(file.originalname) ?? "application/octet-stream";
            const meta = { storedName: file.filename, fileName, mimeType, size: file.size };

            switch (kind) {
                case "trainings":
                    await this.repository.updateTraining(id, {
                        certificateStoredName: meta.storedName,
                        certificateFileName: meta.fileName,
                        certificateMimeType: meta.mimeType,
                        certificateSize: meta.size,
                        updatedById: actor.id,
                    });
                    break;
                case "machines":
                    await this.repository.updateMachine(id, {
                        contractStoredName: meta.storedName,
                        contractFileName: meta.fileName,
                        contractMimeType: meta.mimeType,
                        contractSize: meta.size,
                        updatedById: actor.id,
                    });
                    break;
                case "maintenances":
                    await this.repository.updateMaintenance(id, { ...meta, updatedById: actor.id });
                    break;
                case "calibrations":
                    await this.repository.updateCalibration(id, { ...meta, updatedById: actor.id });
                    break;
                case "periodic-controls":
                    await this.repository.updatePeriodicControl(id, { ...meta, updatedById: actor.id });
                    break;
                case "insurances":
                    await this.repository.updateInsurance(id, { ...meta, updatedById: actor.id });
                    break;
            }

            await removeIsgTrackingFile(previous.storedName);
        } catch (error) {
            await removeIsgTrackingFile(file.filename);
            throw error;
        }
    }

    /** PDF ve görseller tarayıcıda açılır */
    async getFile(kind: IsgTrackingFileKind, id: number): Promise<IsgTrackingFile> {
        const stored = await this.storedFile(kind, id);
        if (!stored.storedName || !stored.fileName || !stored.mimeType) {
            throw notFound("Bu kayda yüklenmiş dosya yok.");
        }

        const filePath = isgTrackingFilePath(stored.storedName);
        try {
            await access(filePath);
        } catch {
            throw notFound("Dosya sunucuda bulunamadı.");
        }

        return {
            path: filePath,
            fileName: stored.fileName,
            mimeType: stored.mimeType,
            inline: isInlineViewable(stored.mimeType),
        };
    }

    /* ---------------------------------- Excel --------------------------------- */

    async exportExcel(sheet: IsgTrackingExportSheet): Promise<Buffer> {
        if (sheet === "trainings") {
            return buildIsgTrackingWorkbook({ sheet, trainings: await this.listTrainings() });
        }
        return buildIsgTrackingWorkbook({ sheet, machines: await this.listMachines() });
    }
}
