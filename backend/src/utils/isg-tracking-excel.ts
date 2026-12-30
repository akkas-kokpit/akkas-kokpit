import ExcelJS from "exceljs";

import type {
    IsgCalibrationItem,
    IsgMachineItem,
    IsgMaintenanceType,
    IsgPeriodicControlItem,
    IsgTrainingItem,
} from "../types/isg-tracking.js";
import { dueStatus, todayString, type IsgDueStatus } from "./isg-tracking-dates.js";

/*
 * İSG Takip Excel çıktıları. Her sekme kendi dosyasını indirir:
 * trainings: Personel eğitimleri,
 * maintenance: Makineler (bilgiler, garanti, sigorta, bakım, periyodik kontrol,
 * kalibrasyon son durumu) + bütün kayıtlar.
 * Süresi geçen satırlar kırmızı, 30 gün içinde dolacaklar sarı.
 */

const COLORS = {
    header: "FF115E67",
    zebra: "FFF8FBFB",
    border: "FFD5DDE0",
    overdue: "FFFDE2E2",
    soon: "FFFEF3C7",
};

const BORDER: Partial<ExcelJS.Borders> = {
    top: { style: "thin", color: { argb: COLORS.border } },
    left: { style: "thin", color: { argb: COLORS.border } },
    bottom: { style: "thin", color: { argb: COLORS.border } },
    right: { style: "thin", color: { argb: COLORS.border } },
};

export const MAINTENANCE_TYPE_LABELS: Record<IsgMaintenanceType, string> = {
    MONTHLY: "Aylık bakım",
    ANNUAL: "Yıllık bakım",
    BREAKDOWN: "Arıza bakımı",
};

const DUE_LABELS: Record<IsgDueStatus, string> = {
    NONE: "",
    OK: "Geçerli",
    SOON: "Yaklaşıyor",
    OVERDUE: "Süresi geçti",
};

type Column = { header: string; key: string; width: number };

type Row = { values: Record<string, string | number | null>; status: IsgDueStatus };

function solid(argb: string): ExcelJS.Fill {
    return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

/** "2026-11-04" → "04.11.2026" */
function trDate(value: string | null): string {
    if (!value) return "";
    const [y, m, d] = value.split("-");
    return `${d}.${m}.${y}`;
}

/** Son kaydı sonraki tarihi olan bakım: planlı bakımı arıza kaydı gizlemesin */
export function nextMaintenanceDate(machine: IsgMachineItem): string | null {
    return machine.maintenances.find((item) => item.nextDate)?.nextDate ?? null;
}

/**
 * Kalibrasyon ve periyodik kontrolün durumu (son kayda göre):
 * kayıt yoksa ve gerekiyorsa "Yapılmadı", son sonuç uygun değilse "Uygun değil",
 * değilse sonraki tarihe göre.
 */
function checkStatus(
    last: IsgCalibrationItem | IsgPeriodicControlItem | undefined,
    required: boolean,
    today: string,
): { label: string; status: IsgDueStatus } {
    if (!last) return required ? { label: "Yapılmadı", status: "OVERDUE" } : { label: "", status: "NONE" };
    if (last.result === "FAILED") return { label: "Uygun değil", status: "OVERDUE" };

    const status = dueStatus(last.nextDate, today);
    return { label: status === "NONE" ? "Yapıldı" : DUE_LABELS[status], status };
}

export function calibrationStatus(machine: IsgMachineItem, today: string) {
    return checkStatus(machine.calibrations[0], machine.requiresCalibration, today);
}

export function periodicControlStatus(machine: IsgMachineItem, today: string) {
    return checkStatus(machine.periodicControls[0], machine.requiresPeriodicControl, today);
}

/** En kötü durum (satır rengi için) */
function worst(...statuses: IsgDueStatus[]): IsgDueStatus {
    if (statuses.includes("OVERDUE")) return "OVERDUE";
    if (statuses.includes("SOON")) return "SOON";
    return statuses.includes("OK") ? "OK" : "NONE";
}

function addSheet(workbook: ExcelJS.Workbook, name: string, columns: Column[], rows: Row[]): void {
    const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.columns = columns;

    const header = sheet.getRow(1);
    header.height = 22;
    header.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = solid(COLORS.header);
        cell.alignment = { vertical: "middle", wrapText: true };
        cell.border = BORDER;
    });

    rows.forEach((row, index) => {
        const added = sheet.addRow(row.values);
        const fill =
            row.status === "OVERDUE"
                ? COLORS.overdue
                : row.status === "SOON"
                    ? COLORS.soon
                    : index % 2 === 1
                        ? COLORS.zebra
                        : null;
        added.eachCell({ includeEmpty: true }, (cell) => {
            cell.border = BORDER;
            cell.alignment = { vertical: "top", wrapText: true };
            if (fill) cell.fill = solid(fill);
        });
    });

    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
}

function trainingRows(items: IsgTrainingItem[], today: string): Row[] {
    return items.map((item) => {
        const status = dueStatus(item.validUntil, today);
        return {
            status,
            values: {
                person: item.person.fullName,
                training: item.trainingType.name,
                trainingDate: trDate(item.trainingDate),
                validUntil: item.validUntil ? trDate(item.validUntil) : "Süresiz",
                status: DUE_LABELS[status],
                provider: item.provider ?? "",
                certificate: item.certificate ? "Var" : "Yok",
                note: item.note ?? "",
            },
        };
    });
}

/** Makine başına bilgiler ve son durum; pasifler en sonda, renksiz */
function machineRows(items: IsgMachineItem[], today: string): Row[] {
    const sorted = [...items].sort((a, b) => Number(b.isActive) - Number(a.isActive));
    return sorted.map((machine) => {
        const warranty = dueStatus(machine.warrantyEndDate, today);
        const policy = machine.insurancePolicies[0] ?? null;
        const insurance = dueStatus(policy?.endDate ?? null, today);
        const lastMaintenance = machine.maintenances[0] ?? null;
        const next = nextMaintenanceDate(machine);
        const maintenance = dueStatus(next, today);
        const periodic = periodicControlStatus(machine, today);
        const calibration = calibrationStatus(machine, today);

        return {
            status: machine.isActive
                ? worst(warranty, insurance, maintenance, periodic.status, calibration.status)
                : "NONE",
            values: {
                name: machine.name,
                brandModel: [machine.brand, machine.model].filter(Boolean).join(" "),
                serialNumber: machine.serialNumber ?? "",
                location: machine.location ?? "",
                supplier: machine.supplier ?? "",
                purchaseDate: trDate(machine.purchaseDate),
                warrantyEndDate: trDate(machine.warrantyEndDate),
                warrantyStatus: DUE_LABELS[warranty],
                insurer: policy ? [policy.insurer, policy.policyNo].filter(Boolean).join(" / ") : "",
                insuranceEnd: trDate(policy?.endDate ?? null),
                insuranceStatus: DUE_LABELS[insurance],
                lastMaintenance: lastMaintenance
                    ? `${trDate(lastMaintenance.maintenanceDate)} (${MAINTENANCE_TYPE_LABELS[lastMaintenance.type]})`
                    : "",
                nextMaintenance: trDate(next),
                maintenanceStatus: DUE_LABELS[maintenance],
                nextPeriodic: trDate(machine.periodicControls[0]?.nextDate ?? null),
                periodicStatus: periodic.label,
                nextCalibration: trDate(machine.calibrations[0]?.nextDate ?? null),
                calibrationStatus: calibration.label,
                contract: machine.contract ? "Var" : "Yok",
                state: machine.isActive ? "Aktif" : "Pasif",
            },
        };
    });
}

/** Bütün bakım, periyodik kontrol, kalibrasyon ve sigorta kayıtları; makine adı ve tarihe göre */
function historyRows(items: IsgMachineItem[]): Row[] {
    const rows: Array<Row & { machine: string; date: string }> = [];
    const push = (machine: string, date: string, values: Row["values"]) =>
        rows.push({ machine, date, status: "NONE", values: { machine, date: trDate(date), ...values } });

    for (const machine of items) {
        for (const m of machine.maintenances) {
            push(machine.name, m.maintenanceDate, {
                kind: MAINTENANCE_TYPE_LABELS[m.type],
                nextDate: trDate(m.nextDate),
                result: "",
                performedBy: m.performedBy ?? "",
                documentNo: "",
                file: m.file ? "Var" : "Yok",
                note: m.note ?? "",
            });
        }
        for (const p of machine.periodicControls) {
            push(machine.name, p.controlDate, {
                kind: "Periyodik kontrol",
                nextDate: trDate(p.nextDate),
                result: p.result === "PASSED" ? "Uygun" : "Uygun değil",
                performedBy: p.performedBy ?? "",
                documentNo: p.reportNo ?? "",
                file: p.file ? "Var" : "Yok",
                note: p.note ?? "",
            });
        }
        for (const c of machine.calibrations) {
            push(machine.name, c.calibrationDate, {
                kind: "Kalibrasyon",
                nextDate: trDate(c.nextDate),
                result: c.result === "PASSED" ? "Uygun" : "Uygun değil",
                performedBy: c.performedBy ?? "",
                documentNo: c.certificateNo ?? "",
                file: c.file ? "Var" : "Yok",
                note: c.note ?? "",
            });
        }
        for (const i of machine.insurancePolicies) {
            push(machine.name, i.startDate, {
                kind: "Sigorta poliçesi",
                nextDate: trDate(i.endDate),
                result: "",
                performedBy: i.insurer,
                documentNo: i.policyNo ?? "",
                file: i.file ? "Var" : "Yok",
                note: i.note ?? "",
            });
        }
    }
    // Makine adına göre artan, aynı makinede yeniden eskiye
    return rows.sort((a, b) => a.machine.localeCompare(b.machine, "tr") || b.date.localeCompare(a.date));
}

type WorkbookInput =
    | { sheet: "trainings"; trainings: IsgTrainingItem[] }
    | { sheet: "maintenance"; machines: IsgMachineItem[] };

export async function buildIsgTrackingWorkbook(input: WorkbookInput): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Akkaş Kokpit";
    workbook.created = new Date();
    const today = todayString();

    if (input.sheet === "trainings") {
        addSheet(
            workbook,
            "Personel Eğitimleri",
            [
                { header: "Personel", key: "person", width: 26 },
                { header: "Eğitim", key: "training", width: 32 },
                { header: "Eğitim tarihi", key: "trainingDate", width: 14 },
                { header: "Geçerlilik bitişi", key: "validUntil", width: 16 },
                { header: "Durum", key: "status", width: 14 },
                { header: "Eğitimi veren", key: "provider", width: 26 },
                { header: "Sertifika", key: "certificate", width: 11 },
                { header: "Not", key: "note", width: 40 },
            ],
            trainingRows(input.trainings, today),
        );
    } else {
        addSheet(
            workbook,
            "Makineler",
            [
                { header: "Makine", key: "name", width: 26 },
                { header: "Marka / model", key: "brandModel", width: 22 },
                { header: "Seri no", key: "serialNumber", width: 16 },
                { header: "Konum", key: "location", width: 18 },
                { header: "Tedarikçi", key: "supplier", width: 22 },
                { header: "Satın alma", key: "purchaseDate", width: 12 },
                { header: "Garanti bitişi", key: "warrantyEndDate", width: 13 },
                { header: "Garanti durumu", key: "warrantyStatus", width: 13 },
                { header: "Sigorta şirketi / poliçe", key: "insurer", width: 24 },
                { header: "Sigorta bitişi", key: "insuranceEnd", width: 13 },
                { header: "Sigorta durumu", key: "insuranceStatus", width: 13 },
                { header: "Son bakım", key: "lastMaintenance", width: 24 },
                { header: "Sonraki bakım", key: "nextMaintenance", width: 13 },
                { header: "Bakım durumu", key: "maintenanceStatus", width: 13 },
                { header: "Sonraki periyodik kontrol", key: "nextPeriodic", width: 15 },
                { header: "Periyodik kontrol durumu", key: "periodicStatus", width: 15 },
                { header: "Sonraki kalibrasyon", key: "nextCalibration", width: 14 },
                { header: "Kalibrasyon durumu", key: "calibrationStatus", width: 14 },
                { header: "Sözleşme", key: "contract", width: 10 },
                { header: "Durum", key: "state", width: 9 },
            ],
            machineRows(input.machines, today),
        );
        addSheet(
            workbook,
            "Bütün Kayıtlar",
            [
                { header: "Makine", key: "machine", width: 26 },
                { header: "İşlem", key: "kind", width: 20 },
                { header: "Tarih", key: "date", width: 12 },
                { header: "Sonraki / bitiş", key: "nextDate", width: 14 },
                { header: "Sonuç", key: "result", width: 12 },
                { header: "Yapan / sigorta şirketi", key: "performedBy", width: 26 },
                { header: "Rapor / sertifika / poliçe no", key: "documentNo", width: 20 },
                { header: "Belge", key: "file", width: 8 },
                { header: "Not", key: "note", width: 40 },
            ],
            historyRows(input.machines),
        );
    }

    return Buffer.from(await workbook.xlsx.writeBuffer());
}
