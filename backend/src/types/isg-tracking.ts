/*
 * İSG Takip: API'nin döndürdüğü kayıtlar. Tarihler "YYYY-MM-DD" metnidir.
 * Durumlar (süresi geçti, yaklaşıyor) ekranda ve Excel'de tarihten hesaplanır.
 */

export type {
    CreateIsgCalibrationInput,
    CreateIsgMachineInput,
    CreateIsgMaintenanceInput,
    CreateIsgTrainingInput,
    CreateIsgTrainingTypeInput,
    UpdateIsgCalibrationInput,
    UpdateIsgMachineInput,
    UpdateIsgMaintenanceInput,
    UpdateIsgTrainingInput,
    UpdateIsgTrainingTypeInput,
} from "../schemas/isg-tracking.schema.js";

export type IsgMaintenanceType = "MONTHLY" | "ANNUAL" | "PERIODIC_CHECK" | "BREAKDOWN";
export type IsgCalibrationResult = "PASSED" | "FAILED";

/** Yüklenmiş dosyanın özeti (dosyanın kendisi ayrı uçtan açılır) */
export type IsgFileInfo = {
    fileName: string;
    mimeType: string;
    size: number;
};

export type IsgPersonItem = {
    id: number;
    fullName: string;
    isActive: boolean;
};

export type IsgTrainingTypeItem = {
    id: number;
    name: string;
    validityMonths: number | null;
    isActive: boolean;
    /** Bu türde kayıtlı (silinmemiş) eğitim sayısı */
    recordCount: number;
};

export type IsgTrainingItem = {
    id: number;
    person: IsgPersonItem;
    trainingType: { id: number; name: string };
    trainingDate: string;
    validUntil: string | null;
    provider: string | null;
    note: string | null;
    certificate: IsgFileInfo | null;
    updatedAt: string;
};

export type IsgMaintenanceItem = {
    id: number;
    machineId: number;
    type: IsgMaintenanceType;
    maintenanceDate: string;
    nextDate: string | null;
    performedBy: string | null;
    note: string | null;
    file: IsgFileInfo | null;
};

export type IsgCalibrationItem = {
    id: number;
    machineId: number;
    calibrationDate: string;
    result: IsgCalibrationResult;
    nextDate: string | null;
    performedBy: string | null;
    certificateNo: string | null;
    note: string | null;
    file: IsgFileInfo | null;
};

/** Makine; bakım ve kalibrasyonlar tarihe göre yeniden eskiye sıralı */
export type IsgMachineItem = {
    id: number;
    name: string;
    brand: string | null;
    model: string | null;
    serialNumber: string | null;
    location: string | null;
    supplier: string | null;
    purchaseDate: string | null;
    warrantyMonths: number | null;
    warrantyEndDate: string | null;
    requiresCalibration: boolean;
    note: string | null;
    contract: IsgFileInfo | null;
    isActive: boolean;
    maintenances: IsgMaintenanceItem[];
    calibrations: IsgCalibrationItem[];
};

/** Dosya açmak için gerekenler (controller dosyayı gönderir) */
export type IsgTrackingFile = {
    path: string;
    fileName: string;
    mimeType: string;
    inline: boolean;
};

/** İşlemi yapan kişi */
export type IsgTrackingActor = {
    id: number;
};
