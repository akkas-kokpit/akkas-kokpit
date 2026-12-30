import type { Prisma } from "../generated/prisma/client.js";

import { prisma } from "../config/env.js";

/*
 * İSG Takip veritabanı işlemleri. Silinen eğitim, bakım ve kalibrasyon
 * kayıtları (deletedAt dolu) listelerde gelmez.
 */

const personSelect = {
    id: true,
    firstName: true,
    lastName: true,
    isActive: true,
} satisfies Prisma.UserSelect;

const trainingInclude = {
    user: { select: personSelect },
    trainingType: { select: { id: true, name: true } },
} satisfies Prisma.IsgTrainingRecordInclude;

const machineInclude = {
    maintenances: {
        where: { deletedAt: null },
        orderBy: [{ maintenanceDate: "desc" }, { id: "desc" }],
    },
    calibrations: {
        where: { deletedAt: null },
        orderBy: [{ calibrationDate: "desc" }, { id: "desc" }],
    },
    periodicControls: {
        where: { deletedAt: null },
        orderBy: [{ controlDate: "desc" }, { id: "desc" }],
    },
    insurancePolicies: {
        where: { deletedAt: null },
        orderBy: [{ startDate: "desc" }, { id: "desc" }],
    },
} satisfies Prisma.IsgMachineInclude;

export type IsgTrainingRow = Prisma.IsgTrainingRecordGetPayload<{ include: typeof trainingInclude }>;
export type IsgMachineRow = Prisma.IsgMachineGetPayload<{ include: typeof machineInclude }>;
export type IsgTrainingTypeRow = Prisma.IsgTrainingTypeGetPayload<{
    include: { _count: { select: { records: true } } };
}>;
export type IsgMaintenanceRow = Prisma.IsgMaintenanceGetPayload<object>;
export type IsgCalibrationRow = Prisma.IsgCalibrationGetPayload<object>;
export type IsgPeriodicControlRow = Prisma.IsgPeriodicControlGetPayload<object>;
export type IsgInsurancePolicyRow = Prisma.IsgInsurancePolicyGetPayload<object>;

export class IsgTrackingRepository {
    /* ------------------------------- Kişiler ------------------------------- */

    /** Eğitim kaydı girilebilecek kişiler: aktifler (ve eski kayıtlar için pasifler) */
    listPeople() {
        return prisma.user.findMany({
            select: personSelect,
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
        });
    }

    findPerson(id: number) {
        return prisma.user.findUnique({ where: { id }, select: personSelect });
    }

    /* ---------------------------- Eğitim türleri ---------------------------- */

    listTrainingTypes() {
        return prisma.isgTrainingType.findMany({
            include: { _count: { select: { records: { where: { deletedAt: null } } } } },
            orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        });
    }

    findTrainingType(id: number) {
        return prisma.isgTrainingType.findUnique({ where: { id } });
    }

    async nextTrainingTypeOrder(): Promise<number> {
        const last = await prisma.isgTrainingType.aggregate({ _max: { sortOrder: true } });
        return (last._max.sortOrder ?? 0) + 1;
    }

    createTrainingType(data: Prisma.IsgTrainingTypeCreateInput) {
        return prisma.isgTrainingType.create({ data });
    }

    updateTrainingType(id: number, data: Prisma.IsgTrainingTypeUpdateInput) {
        return prisma.isgTrainingType.update({ where: { id }, data });
    }

    /* ------------------------------- Eğitimler ------------------------------ */

    listTrainings() {
        return prisma.isgTrainingRecord.findMany({
            where: { deletedAt: null },
            include: trainingInclude,
            orderBy: [{ trainingDate: "desc" }, { id: "desc" }],
        });
    }

    findTraining(id: number) {
        return prisma.isgTrainingRecord.findFirst({
            where: { id, deletedAt: null },
            include: trainingInclude,
        });
    }

    createTraining(data: Prisma.IsgTrainingRecordUncheckedCreateInput) {
        return prisma.isgTrainingRecord.create({ data, include: trainingInclude });
    }

    updateTraining(id: number, data: Prisma.IsgTrainingRecordUncheckedUpdateInput) {
        return prisma.isgTrainingRecord.update({ where: { id }, data, include: trainingInclude });
    }

    /* ------------------------------- Makineler ------------------------------ */

    listMachines() {
        return prisma.isgMachine.findMany({
            include: machineInclude,
            orderBy: [{ isActive: "desc" }, { name: "asc" }, { id: "asc" }],
        });
    }

    findMachine(id: number) {
        return prisma.isgMachine.findUnique({ where: { id }, include: machineInclude });
    }

    createMachine(data: Prisma.IsgMachineUncheckedCreateInput) {
        return prisma.isgMachine.create({ data, include: machineInclude });
    }

    updateMachine(id: number, data: Prisma.IsgMachineUncheckedUpdateInput) {
        return prisma.isgMachine.update({ where: { id }, data, include: machineInclude });
    }

    /* --------------------------------- Bakım -------------------------------- */

    findMaintenance(id: number) {
        return prisma.isgMaintenance.findFirst({ where: { id, deletedAt: null } });
    }

    createMaintenance(data: Prisma.IsgMaintenanceUncheckedCreateInput) {
        return prisma.isgMaintenance.create({ data });
    }

    updateMaintenance(id: number, data: Prisma.IsgMaintenanceUncheckedUpdateInput) {
        return prisma.isgMaintenance.update({ where: { id }, data });
    }

    /* ------------------------------ Kalibrasyon ----------------------------- */

    findCalibration(id: number) {
        return prisma.isgCalibration.findFirst({ where: { id, deletedAt: null } });
    }

    createCalibration(data: Prisma.IsgCalibrationUncheckedCreateInput) {
        return prisma.isgCalibration.create({ data });
    }

    updateCalibration(id: number, data: Prisma.IsgCalibrationUncheckedUpdateInput) {
        return prisma.isgCalibration.update({ where: { id }, data });
    }

    /* --------------------------- Periyodik kontrol -------------------------- */

    findPeriodicControl(id: number) {
        return prisma.isgPeriodicControl.findFirst({ where: { id, deletedAt: null } });
    }

    createPeriodicControl(data: Prisma.IsgPeriodicControlUncheckedCreateInput) {
        return prisma.isgPeriodicControl.create({ data });
    }

    updatePeriodicControl(id: number, data: Prisma.IsgPeriodicControlUncheckedUpdateInput) {
        return prisma.isgPeriodicControl.update({ where: { id }, data });
    }

    /* -------------------------------- Sigorta ------------------------------- */

    findInsurance(id: number) {
        return prisma.isgInsurancePolicy.findFirst({ where: { id, deletedAt: null } });
    }

    createInsurance(data: Prisma.IsgInsurancePolicyUncheckedCreateInput) {
        return prisma.isgInsurancePolicy.create({ data });
    }

    updateInsurance(id: number, data: Prisma.IsgInsurancePolicyUncheckedUpdateInput) {
        return prisma.isgInsurancePolicy.update({ where: { id }, data });
    }
}
