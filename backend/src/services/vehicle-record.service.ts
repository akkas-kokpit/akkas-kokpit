import { AppError } from "../errors/app-error.js";
import { VehicleRecordRepository } from "../repositories/vehicle-record.repository.js";

export type VehicleAlertKind = "POLICY" | "TAX" | "INSPECTION";
export type VehicleAlert = {
  id: string;
  kind: VehicleAlertKind;
  vehicleId: number;
  plate: string;
  brandModel: string;
  registrationOwner: string | null;
  title: string;
  detail: string;
  /** YYYY-MM-DD */
  dueDate: string;
  /** Negatifse süresi geçmiş */
  daysLeft: number;
};

const DAY_MS = 86_400_000;
/** Türkiye saatine göre bugünün tarihi (gece yarısı UTC) */
function todayInTurkey(): Date {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  return new Date(`${day}T00:00:00.000Z`);
}
const toDay = (date: Date) => date.toISOString().slice(0, 10);
const formatMoney = (value: { toString(): string } | null) =>
  value == null ? "" : Number(value.toString()).toLocaleString("tr-TR", { style: "currency", currency: "TRY" });
export class VehicleRecordService {
  constructor(readonly repository:VehicleRecordRepository) {}
  async requireVehicle(id:number) {
    const vehicle = await this.repository.findVehicle(id);
    if(!vehicle) throw new AppError("Araç bulunamadı.",{statusCode:404,code:"VEHICLE_NOT_FOUND"});
    return vehicle;
  }
  async run<T>(action:()=>Promise<T>):Promise<T> {
    try { return await action(); }
    catch(error) {
      if(typeof error === "object" && error !== null && "code" in error) {
        if(error.code === "P2025") throw new AppError("Bu araca ait kayıt bulunamadı. Lastik işlemi için önce lastik bilgilerini kaydedin.",{statusCode:404,code:"VEHICLE_RECORD_NOT_FOUND"});
        if(error.code === "P2003") throw new AppError("İlişkili kayıt nedeniyle işlem tamamlanamadı.",{statusCode:409,code:"VEHICLE_RECORD_RELATION"});
      }
      throw error;
    }
  }
  checkDates(start:Date,end:Date) {
    if(end < start) throw new AppError("Bitiş tarihi başlangıçtan önce olamaz.",{statusCode:422,code:"INVALID_DATE_RANGE"});
  }
  checkTax(data:{isPaid?:boolean;paymentDate?:Date|null}) {
    if(Boolean(data.isPaid) !== Boolean(data.paymentDate)) throw new AppError("Ödenen vergi için ödeme tarihi girin; ödenmemiş vergiye ödeme tarihi girmeyin.",{statusCode:422,code:"INVALID_PAYMENT_DATE"});
  }

  /**
   * Bildirimler: `days` gün içinde biten ya da süresi geçmiş poliçe, vergi ve muayeneler.
   * Ödenmiş vergiler ve yerine daha yenisi girilmiş poliçe/muayeneler dahil edilmez.
   * Frontend'deki sayfa içi zil ile aynı kurallar (vehicle-alerts-bell.tsx).
   */
  async alerts(days: number): Promise<VehicleAlert[]> {
    const today = todayInTurkey();
    const until = new Date(today.getTime() + days * DAY_MS);
    const [policies, taxes, inspections] = await this.repository.findAlertCandidates(until);

    const vehicleIds = [...new Set([...policies, ...inspections].map(row => row.vehicleId))];
    const [allPolicies, allInspections] = vehicleIds.length > 0
      ? await this.repository.findRenewalDates(vehicleIds)
      : [[], []] as const;

    const daysLeft = (date: Date) => Math.round((date.getTime() - today.getTime()) / DAY_MS);
    const vehicleInfo = (v: { id: number; plate: string; brandModel: string; registrationOwner: string | null }) =>
      ({ vehicleId: v.id, plate: v.plate, brandModel: v.brandModel, registrationOwner: v.registrationOwner });

    const alerts: VehicleAlert[] = [];

    for (const p of policies) {
      const renewed = allPolicies.some(o => o.id !== p.id && o.vehicleId === p.vehicleId && o.type === p.type && o.startDate > p.startDate && o.endDate > p.endDate);
      if (renewed) continue;
      alerts.push({
        id: `${p.vehicleId}:policies:${p.id}`, kind: "POLICY", ...vehicleInfo(p.vehicle),
        title: `${p.type} poliçesi bitiyor`, detail: [p.insuranceCompany, p.policyNumber].join(" · "),
        dueDate: toDay(p.endDate), daysLeft: daysLeft(p.endDate),
      });
    }

    for (const t of taxes) {
      alerts.push({
        id: `${t.vehicleId}:taxes:${t.id}`, kind: "TAX", ...vehicleInfo(t.vehicle),
        title: `${t.taxType} ödemesi · ${t.period}`, detail: formatMoney(t.amount),
        dueDate: toDay(t.dueDate), daysLeft: daysLeft(t.dueDate),
      });
    }

    for (const i of inspections) {
      const renewed = allInspections.some(o => o.id !== i.id && o.vehicleId === i.vehicleId && o.date > i.date && o.validUntil > i.validUntil);
      if (renewed) continue;
      alerts.push({
        id: `${i.vehicleId}:inspections:${i.id}`, kind: "INSPECTION", ...vehicleInfo(i.vehicle),
        title: "Muayene geçerliliği bitiyor", detail: i.institution,
        dueDate: toDay(i.validUntil), daysLeft: daysLeft(i.validUntil),
      });
    }

    return alerts.sort((a, b) => a.daysLeft - b.daysLeft || a.plate.localeCompare(b.plate, "tr"));
  }
}
