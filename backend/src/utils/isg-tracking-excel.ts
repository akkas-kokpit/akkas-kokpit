import ExcelJS from "exceljs";

import type { IsgMachineItem, IsgMaintenanceType, IsgTrainingItem } from "../types/isg-tracking.js";
import { dueStatus, todayString, type IsgDueStatus } from "./isg-tracking-dates.js";

/*
 * İSG Takip Excel çıktıları. Her sekme kendi dosyasını indirir:
 * trainings: Personel eğitimleri, machines: Makineler (garanti),
 * maintenance: Bakım ve kalibrasyon (makine başına son durum + bütün kayıtlar).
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
    PERIODIC_CHECK: "Periyodik kontrol",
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

/** Makinenin kalibrasyon durumu (son kayda göre) */
export function calibrationStatus(
    machine: IsgMachineItem,
    today: string,
): { label: string; status: IsgDueStatus } {
    const last = machine.calibrations[0];
    if (!last) {
        return machine.requiresCalibration
            ? { label: "Yapılmadı", status: "OVERDUE" }
            : { label: "", status: "NONE" };
    }
    if (last.result === "FAILED") return { label: "Uygun değil", status: "OVERDUE" };

    const status = dueStatus(last.nextDate, today);
    return { label: status === "NONE" ? "Yapıldı" : DUE_LABELS[status], status };
}

/** İki durumdan kötü olanı (satır rengi için) */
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
        cell.alignment = { vertical: "middle" };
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

function machineRows(items: IsgMachineItem[], today: string): Row[] {
    return items.map((machine) => {
        const status = dueStatus(machine.warrantyEndDate, today);
        return {
            status: machine.isActive ? status : "NONE",
            values: {
                name: machine.name,
                brandModel: [machine.brand, machine.model].filter(Boolean).join(" "),
                serialNumber: machine.serialNumber ?? "",
                location: machine.location ?? "",
                supplier: machine.supplier ?? "",
                purchaseDate: trDate(machine.purchaseDate),
                warrantyMonths: machine.warrantyMonths,
                warrantyEndDate: trDate(machine.warrantyEndDate),
                warrantyStatus: DUE_LABELS[status],
                contract: machine.contract ? "Var" : "Yok",
                state: machine.isActive ? "Aktif" : "Pasif",
            },
        };
    });
}

/** Makine başına son durum (yalnızca aktif makineler) */
function maintenanceSummaryRows(items: IsgMachineItem[], today: string): Row[] {
    return items
        .filter((machine) => machine.isActive)
        .map((machine) => {
            const lastMaintenance = machine.maintenances[0] ?? null;
            const next = nextMaintenanceDate(machine);
            const maintenanceStatus = dueStatus(next, today);
            const calibration = calibrationStatus(machine, today);
            const lastCalibration = machine.calibrations[0] ?? null;
            return {
                status: worst(maintenanceStatus, calibration.status),
                values: {
                    name: machine.name,
                    serialNumber: machine.serialNumber ?? "",
                    lastMaintenance: lastMaintenance
                        ? `${trDate(lastMaintenance.maintenanceDate)} (${MAINTENANCE_TYPE_LABELS[lastMaintenance.type]})`
                        : "",
                    nextMaintenance: trDate(next),
                    maintenanceStatus: DUE_LABELS[maintenanceStatus],
                    lastCalibration: trDate(lastCalibration?.calibrationDate ?? null),
                    nextCalibration: trDate(lastCalibration?.nextDate ?? null),
                    calibrationStatus: calibration.label,
                },
            };
        });
}

/** Bütün bakım ve kalibrasyon kayıtları, makine adı ve tarihe göre */
function historyRows(items: IsgMachineItem[]): Row[] {
    const rows: Array<Row & { sortKey: string }> = [];
    for (const machine of items) {
        for (const m of machine.maintenances) {
            rows.push({
                sortKey: `${machine.name}|${m.maintenanceDate}`,
                status: "NONE",
                values: {
                    machine: machine.name,
                    kind: MAINTENANCE_TYPE_LABELS[m.type],
                    date: trDate(m.maintenanceDate),
                    nextDate: trDate(m.nextDate),
                    result: "",
                    performedBy: m.performedBy ?? "",
                    file: m.file ? "Var" : "Yok",
                    note: m.note ?? "",
                },
            });
        }
        for (const c of machine.calibrations) {
            rows.push({
                sortKey: `${machine.name}|${c.calibrationDate}`,
                status: "NONE",
                values: {
                    machine: machine.name,
                    kind: c.certificateNo ? `Kalibrasyon (${c.certificateNo})` : "Kalibrasyon",
                    date: trDate(c.calibrationDate),
                    nextDate: trDate(c.nextDate),
                    result: c.result === "PASSED" ? "Uygun" : "Uygun değil",
                    performedBy: c.performedBy ?? "",
                    file: c.file ? "Var" : "Yok",
                    note: c.note ?? "",
                },
            });
        }
    }
    // Makine adına göre artan, aynı makinede yeniden eskiye
    return rows.sort((a, b) => {
        const [am, ad] = a.sortKey.split("|") as [string, string];
        const [bm, bd] = b.sortKey.split("|") as [string, string];
        return am.localeCompare(bm, "tr") || bd.localeCompare(ad);
    });
}

type WorkbookInput =
    | { sheet: "trainings"; trainings: IsgTrainingItem[] }
    | { sheet: "machines" | "maintenance"; machines: IsgMachineItem[] };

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
    } else if (input.sheet === "machines") {
        addSheet(
            workbook,
            "Makineler",
            [
                { header: "Makine", key: "name", width: 28 },
                { header: "Marka / model", key: "brandModel", width: 26 },
                { header: "Seri no", key: "serialNumber", width: 18 },
                { header: "Konum", key: "location", width: 20 },
                { header: "Tedarikçi", key: "supplier", width: 24 },
                { header: "Satın alma tarihi", key: "purchaseDate", width: 16 },
                { header: "Garanti (ay)", key: "warrantyMonths", width: 12 },
                { header: "Garanti bitişi", key: "warrantyEndDate", width: 15 },
                { header: "Garanti durumu", key: "warrantyStatus", width: 15 },
                { header: "Sözleşme", key: "contract", width: 11 },
                { header: "Durum", key: "state", width: 10 },
            ],
            machineRows(input.machines, today),
        );
    } else {
        addSheet(
            workbook,
            "Son Durum",
            [
                { header: "Makine", key: "name", width: 28 },
                { header: "Seri no", key: "serialNumber", width: 18 },
                { header: "Son bakım", key: "lastMaintenance", width: 30 },
                { header: "Sonraki bakım", key: "nextMaintenance", width: 15 },
                { header: "Bakım durumu", key: "maintenanceStatus", width: 15 },
                { header: "Son kalibrasyon", key: "lastCalibration", width: 16 },
                { header: "Sonraki kalibrasyon", key: "nextCalibration", width: 19 },
                { header: "Kalibrasyon durumu", key: "calibrationStatus", width: 19 },
            ],
            maintenanceSummaryRows(input.machines, today),
        );
        addSheet(
            workbook,
            "Bütün Kayıtlar",
            [
                { header: "Makine", key: "machine", width: 28 },
                { header: "İşlem", key: "kind", width: 28 },
                { header: "Tarih", key: "date", width: 13 },
                { header: "Sonraki tarih", key: "nextDate", width: 14 },
                { header: "Sonuç", key: "result", width: 13 },
                { header: "Yapan", key: "performedBy", width: 24 },
                { header: "Belge", key: "file", width: 9 },
                { header: "Not", key: "note", width: 40 },
            ],
            historyRows(input.machines),
        );
    }

    return Buffer.from(await workbook.xlsx.writeBuffer());
}
