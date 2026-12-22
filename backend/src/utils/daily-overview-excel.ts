import ExcelJS from "exceljs";

import type { DailyOverview } from "../types/daily-overview.js";
import { fullName } from "./assignment-labels.js";
import { formatPhoneDisplay } from "./phone.js";

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  minute: "2-digit",
});

function addSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: { header: string; key: string; width: number }[],
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name, {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  sheet.columns = columns;

  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1F1F23" },
  };
  header.height = 22;

  return sheet;
}

export async function buildDailyOverviewWorkbook(
  overview: DailyOverview,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  workbook.created = new Date();

  const entries = addSheet(workbook, "Kayıtlar", [
    { header: "Kişi", key: "user", width: 24 },
    { header: "Telefon", key: "phone", width: 16 },
    { header: "Araç", key: "plate", width: 36 },
    { header: "Açıklama", key: "description", width: 70 },
    { header: "Giriş saati", key: "time", width: 12 },
  ]);

  for (const person of overview.people) {
    // Her satırda o kaydın ulaşımı (gün içinde araç değiştirmiş olabilir).
    // Şirket aracında ekranla aynı: kişinin en son atanan aracı.
    const unused = person.unusedVehicle
      ? ` (atanan ${person.unusedVehicle.plate} kullanılmadı)`
      : "";
    const transportText = (entry: (typeof person.entries)[number]) =>
      entry.transportMode === "COMPANY_VEHICLE"
        ? (person.vehicles[0]?.plate ?? entry.vehicle?.plate ?? "")
        : (entry.transportMode === "PERSONAL_VEHICLE"
          ? `Şahsi: ${entry.personalPlate ?? ""}`.trim()
          : "Toplu taşıma") + unused;

    for (const entry of person.entries) {
      const row = entries.addRow({
        user: fullName(person.user),
        phone: formatPhoneDisplay(person.user.phone),
        plate: transportText(entry),
        description: entry.description,
        time: timeFormatter.format(new Date(entry.createdAt)),
      });
      row.alignment = { wrapText: true, vertical: "top" };
    }
  }

  const missing = addSheet(workbook, "Kayıt girmeyenler", [
    { header: "Kişi", key: "user", width: 24 },
    { header: "Telefon", key: "phone", width: 16 },
    { header: "O günkü araç", key: "vehicles", width: 30 },
  ]);

  for (const item of overview.missing) {
    missing.addRow({
      user: fullName(item.user),
      phone: formatPhoneDisplay(item.user.phone),
      vehicles: item.vehicles.map((v) => v.plate).join(", "),
    });
  }

  const data = await workbook.xlsx.writeBuffer();
  return Buffer.from(data as ArrayBuffer);
}