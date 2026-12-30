import type { NextFunction, Request, Response } from "express";

import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { exportIsgTrackingSchema, type IsgTrackingFileKind } from "../schemas/isg-tracking.schema.js";
import { auditLogService } from "../services/audit-log.service.js";
import type { IsgTrackingService } from "../services/isg-tracking.service.js";
import type {
    CreateIsgCalibrationInput,
    CreateIsgInsuranceInput,
    CreateIsgMachineInput,
    CreateIsgMaintenanceInput,
    CreateIsgPeriodicControlInput,
    CreateIsgTrainingInput,
    CreateIsgTrainingTypeInput,
    IsgTrackingActor,
    UpdateIsgCalibrationInput,
    UpdateIsgInsuranceInput,
    UpdateIsgMachineInput,
    UpdateIsgMaintenanceInput,
    UpdateIsgPeriodicControlInput,
    UpdateIsgTrainingInput,
    UpdateIsgTrainingTypeInput,
} from "../types/isg-tracking.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };
type FileParams = { kind: IsgTrackingFileKind; id: string };

type Handler<P = Record<string, string>> = (
    req: Request<P>,
    res: Response,
    next: NextFunction,
) => Promise<void>;

const FILE_LABELS: Record<IsgTrackingFileKind, string> = {
    trainings: "Eğitim sertifikası",
    machines: "Makine satın alma sözleşmesi",
    maintenances: "Bakım belgesi",
    calibrations: "Kalibrasyon sertifikası",
    "periodic-controls": "Periyodik kontrol raporu",
    insurances: "Sigorta poliçesi",
};

function requireActor(req: Request<unknown>): IsgTrackingActor {
    const user = req.user;
    if (!user?.id) throw new Error("Authenticated user information is missing.");
    return { id: user.id };
}

/** try/catch kalıbı: hata error-handler'a gider */
function handle<P>(fn: (req: Request<P>, res: Response) => Promise<void>): Handler<P> {
    return async (req, res, next) => {
        try {
            await fn(req, res);
        } catch (error) {
            next(error);
        }
    };
}

export class IsgTrackingController {
    constructor(private readonly service: IsgTrackingService) { }

    /** Kayıt yazılamazsa işlem bozulmasın: hata sadece konsola düşer */
    private async log(
        req: Request<unknown>,
        action: AuditAction,
        entityId: number,
        details: string,
    ): Promise<void> {
        try {
            await auditLogService.create({
                userId: requireActor(req).id,
                action,
                module: AuditModule.ISG_TRACKING,
                entityId,
                details,
                ipAddress: req.ip,
            });
        } catch (error) {
            console.error("İSG Takip audit log kaydedilemedi:", error);
        }
    }

    /* ------------------------------- Kişiler ------------------------------- */

    listPeople = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ people: await this.service.listPeople() });
    });

    /* ---------------------------- Eğitim türleri ---------------------------- */

    listTrainingTypes = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ trainingTypes: await this.service.listTrainingTypes() });
    });

    createTrainingType = handle(async (req, res) => {
        const trainingType = await this.service.createTrainingType(req.body as CreateIsgTrainingTypeInput);
        await this.log(req, AuditAction.CREATE, trainingType.id, `Eğitim türü eklendi: ${trainingType.name}`);
        res.status(HTTP_STATUS.CREATED).json({ trainingType });
    });

    updateTrainingType = handle<IdParams>(async (req, res) => {
        const trainingType = await this.service.updateTrainingType(
            Number(req.params.id),
            req.body as UpdateIsgTrainingTypeInput,
        );
        await this.log(req, AuditAction.UPDATE, trainingType.id, `Eğitim türü güncellendi: ${trainingType.name}`);
        res.status(HTTP_STATUS.OK).json({ trainingType });
    });

    /* ------------------------------- Eğitimler ------------------------------ */

    listTrainings = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ trainings: await this.service.listTrainings() });
    });

    createTraining = handle(async (req, res) => {
        const training = await this.service.createTraining(requireActor(req), req.body as CreateIsgTrainingInput);
        await this.log(
            req,
            AuditAction.CREATE,
            training.id,
            `${training.person.fullName} için eğitim kaydı eklendi: ${training.trainingType.name}`,
        );
        res.status(HTTP_STATUS.CREATED).json({ training });
    });

    updateTraining = handle<IdParams>(async (req, res) => {
        const training = await this.service.updateTraining(
            requireActor(req),
            Number(req.params.id),
            req.body as UpdateIsgTrainingInput,
        );
        await this.log(
            req,
            AuditAction.UPDATE,
            training.id,
            `${training.person.fullName} eğitim kaydı güncellendi: ${training.trainingType.name}`,
        );
        res.status(HTTP_STATUS.OK).json({ training });
    });

    deleteTraining = handle<IdParams>(async (req, res) => {
        const training = await this.service.deleteTraining(requireActor(req), Number(req.params.id));
        await this.log(
            req,
            AuditAction.DELETE,
            training.id,
            `${training.person.fullName} eğitim kaydı kaldırıldı: ${training.trainingType.name}`,
        );
        res.status(HTTP_STATUS.NO_CONTENT).end();
    });

    /* ------------------------------- Makineler ------------------------------ */

    listMachines = handle(async (_req, res) => {
        res.status(HTTP_STATUS.OK).json({ machines: await this.service.listMachines() });
    });

    createMachine = handle(async (req, res) => {
        const machine = await this.service.createMachine(requireActor(req), req.body as CreateIsgMachineInput);
        await this.log(req, AuditAction.CREATE, machine.id, `Makine eklendi: ${machine.name}`);
        res.status(HTTP_STATUS.CREATED).json({ machine });
    });

    updateMachine = handle<IdParams>(async (req, res) => {
        const machine = await this.service.updateMachine(
            requireActor(req),
            Number(req.params.id),
            req.body as UpdateIsgMachineInput,
        );
        await this.log(req, AuditAction.UPDATE, machine.id, `Makine güncellendi: ${machine.name}`);
        res.status(HTTP_STATUS.OK).json({ machine });
    });

    /* --------------------------------- Bakım -------------------------------- */

    createMaintenance = handle<IdParams>(async (req, res) => {
        const maintenance = await this.service.createMaintenance(
            requireActor(req),
            Number(req.params.id),
            req.body as CreateIsgMaintenanceInput,
        );
        await this.log(
            req,
            AuditAction.CREATE,
            maintenance.id,
            `Bakım kaydı eklendi (makine ID: ${maintenance.machineId}, ${maintenance.maintenanceDate}).`,
        );
        res.status(HTTP_STATUS.CREATED).json({ maintenance });
    });

    updateMaintenance = handle<IdParams>(async (req, res) => {
        const maintenance = await this.service.updateMaintenance(
            requireActor(req),
            Number(req.params.id),
            req.body as UpdateIsgMaintenanceInput,
        );
        await this.log(req, AuditAction.UPDATE, maintenance.id, `Bakım kaydı güncellendi (makine ID: ${maintenance.machineId}).`);
        res.status(HTTP_STATUS.OK).json({ maintenance });
    });

    deleteMaintenance = handle<IdParams>(async (req, res) => {
        const maintenance = await this.service.deleteMaintenance(requireActor(req), Number(req.params.id));
        await this.log(req, AuditAction.DELETE, maintenance.id, `Bakım kaydı kaldırıldı (makine ID: ${maintenance.machineId}).`);
        res.status(HTTP_STATUS.NO_CONTENT).end();
    });

    /* ------------------------------ Kalibrasyon ----------------------------- */

    createCalibration = handle<IdParams>(async (req, res) => {
        const calibration = await this.service.createCalibration(
            requireActor(req),
            Number(req.params.id),
            req.body as CreateIsgCalibrationInput,
        );
        await this.log(
            req,
            AuditAction.CREATE,
            calibration.id,
            `Kalibrasyon kaydı eklendi (makine ID: ${calibration.machineId}, ${calibration.calibrationDate}).`,
        );
        res.status(HTTP_STATUS.CREATED).json({ calibration });
    });

    updateCalibration = handle<IdParams>(async (req, res) => {
        const calibration = await this.service.updateCalibration(
            requireActor(req),
            Number(req.params.id),
            req.body as UpdateIsgCalibrationInput,
        );
        await this.log(req, AuditAction.UPDATE, calibration.id, `Kalibrasyon kaydı güncellendi (makine ID: ${calibration.machineId}).`);
        res.status(HTTP_STATUS.OK).json({ calibration });
    });

    deleteCalibration = handle<IdParams>(async (req, res) => {
        const calibration = await this.service.deleteCalibration(requireActor(req), Number(req.params.id));
        await this.log(req, AuditAction.DELETE, calibration.id, `Kalibrasyon kaydı kaldırıldı (makine ID: ${calibration.machineId}).`);
        res.status(HTTP_STATUS.NO_CONTENT).end();
    });

    /* --------------------------- Periyodik kontrol -------------------------- */

    createPeriodicControl = handle<IdParams>(async (req, res) => {
        const periodicControl = await this.service.createPeriodicControl(
            requireActor(req),
            Number(req.params.id),
            req.body as CreateIsgPeriodicControlInput,
        );
        await this.log(
            req,
            AuditAction.CREATE,
            periodicControl.id,
            `Periyodik kontrol kaydı eklendi (makine ID: ${periodicControl.machineId}, ${periodicControl.controlDate}).`,
        );
        res.status(HTTP_STATUS.CREATED).json({ periodicControl });
    });

    updatePeriodicControl = handle<IdParams>(async (req, res) => {
        const periodicControl = await this.service.updatePeriodicControl(
            requireActor(req),
            Number(req.params.id),
            req.body as UpdateIsgPeriodicControlInput,
        );
        await this.log(
            req,
            AuditAction.UPDATE,
            periodicControl.id,
            `Periyodik kontrol kaydı güncellendi (makine ID: ${periodicControl.machineId}).`,
        );
        res.status(HTTP_STATUS.OK).json({ periodicControl });
    });

    deletePeriodicControl = handle<IdParams>(async (req, res) => {
        const periodicControl = await this.service.deletePeriodicControl(requireActor(req), Number(req.params.id));
        await this.log(
            req,
            AuditAction.DELETE,
            periodicControl.id,
            `Periyodik kontrol kaydı kaldırıldı (makine ID: ${periodicControl.machineId}).`,
        );
        res.status(HTTP_STATUS.NO_CONTENT).end();
    });

    /* -------------------------------- Sigorta ------------------------------- */

    createInsurance = handle<IdParams>(async (req, res) => {
        const insurance = await this.service.createInsurance(
            requireActor(req),
            Number(req.params.id),
            req.body as CreateIsgInsuranceInput,
        );
        await this.log(
            req,
            AuditAction.CREATE,
            insurance.id,
            `Sigorta poliçesi eklendi (makine ID: ${insurance.machineId}, ${insurance.insurer}, ${insurance.startDate} – ${insurance.endDate}).`,
        );
        res.status(HTTP_STATUS.CREATED).json({ insurance });
    });

    updateInsurance = handle<IdParams>(async (req, res) => {
        const insurance = await this.service.updateInsurance(
            requireActor(req),
            Number(req.params.id),
            req.body as UpdateIsgInsuranceInput,
        );
        await this.log(req, AuditAction.UPDATE, insurance.id, `Sigorta poliçesi güncellendi (makine ID: ${insurance.machineId}).`);
        res.status(HTTP_STATUS.OK).json({ insurance });
    });

    deleteInsurance = handle<IdParams>(async (req, res) => {
        const insurance = await this.service.deleteInsurance(requireActor(req), Number(req.params.id));
        await this.log(req, AuditAction.DELETE, insurance.id, `Sigorta poliçesi kaldırıldı (makine ID: ${insurance.machineId}).`);
        res.status(HTTP_STATUS.NO_CONTENT).end();
    });

    /* -------------------------------- Dosyalar ------------------------------- */

    uploadFile = handle<FileParams>(async (req, res) => {
        const id = Number(req.params.id);
        await this.service.uploadFile(requireActor(req), req.params.kind, id, req.file);
        await this.log(req, AuditAction.UPDATE, id, `${FILE_LABELS[req.params.kind]} yüklendi (kayıt ID: ${id}).`);
        res.status(HTTP_STATUS.NO_CONTENT).end();
    });

    /** PDF ve görseller tarayıcıda açılır */
    downloadFile = async (req: Request<FileParams>, res: Response, next: NextFunction): Promise<void> => {
        try {
            const file = await this.service.getFile(req.params.kind, Number(req.params.id));
            res.setHeader("Content-Type", file.mimeType);
            res.setHeader("X-Content-Type-Options", "nosniff");
            res.setHeader("Cache-Control", "private, no-store");
            res.setHeader(
                "Content-Disposition",
                `${file.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
            );
            res.sendFile(file.path, (error) => {
                if (error && !res.headersSent) next(error);
            });
        } catch (error) {
            next(error);
        }
    };

    /* ---------------------------------- Excel --------------------------------- */

    exportExcel = handle(async (req, res) => {
        const { query } = exportIsgTrackingSchema.parse({ query: req.query });
        const buffer = await this.service.exportExcel(query.sheet);

        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="isg-takip-${query.sheet}.xlsx"`);
        res.setHeader("Cache-Control", "private, no-store");
        res.status(HTTP_STATUS.OK).send(buffer);
    });
}
