import { apiFetch } from "@/lib/api";
import type { Entry, Kind } from "@/app/(dashboard)/_components/screens/vehicle-records-screen";

type Row = Record<string, unknown> & { id: number };
const endpoints: Record<Kind, string> = { "Poliçeler": "policies", "Vergiler": "taxes", "Bakım-Onarım": "maintenances", "Muayene": "inspections", "HGS-OGS": "toll-tags", "Yakıt/UTTS": "fuel", "Lastikler": "tires" };
// Form alanı -> API alanı. Tarihler ISO'dan takvim tarihine çevrilir.
const maps: Record<Kind, Record<string, string>> = {
  "Poliçeler": { type: "type", company: "insuranceCompany", number: "policyNumber", start: "startDate", due: "endDate", amount: "premium", accounting: "sentToAccounting" },
  "Vergiler": { taxType: "taxType", type: "period", due: "dueDate", amount: "amount", paid: "isPaid", date: "paymentDate" },
  "Bakım-Onarım": { date: "date", km: "mileage", type: "type", notes: "operations" },
  "Muayene": { date: "date", due: "validUntil", company: "institution", type: "result" },
  "HGS-OGS": { type: "type", company: "institution" },
  "Yakıt/UTTS": { type: "fuelType", ring: "hasRing", card: "hasCard", utts: "hasUtts", company: "installationPoint", invoice: "hasUttsInvoice" },
  "Lastikler": { size: "size", storage: "storageLocation", person: "responsiblePerson" },
};
const changeMap = { date: "date", type: "operation", notes: "notes" };
const booleans = new Set(["accounting", "paid", "ring", "card", "utts", "invoice"]);
const numbers = new Set(["km", "nextKm", "quantity"]);
const nullable = new Set(["amount", "phone", "due", "nextKm", "company", "storage", "person", "notes", "number", "date"]);
function decode(row: Row, map: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(map).map(([key, name]) => {
    const value = row[name];
    return [key, value == null ? "" : typeof value === "boolean" ? value ? "on" : "" : /Date$|^date$|^validUntil$/.test(name) ? String(value).slice(0, 10) : String(value)];
  }));
}
function encode(values: Record<string, string>, map: Record<string, string>) {
  return Object.fromEntries(Object.entries(map).map(([key, name]) => {
    const value = values[key] ?? "";
    return [name, booleans.has(key) ? !!value : numbers.has(key) ? value ? Number(value) : null : !value && nullable.has(key) ? null : value];
  }));
}
const base = (id: number) => `/vehicle-records/${id}`;

/** Kayıt eklenince/silinince üst menüdeki zilin yenilenmesi için yayılan olay */
export const VEHICLE_RECORDS_CHANGED = "vehicle-records:changed";
function notifyRecordsChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(VEHICLE_RECORDS_CHANGED));
}

/** GET /vehicle-records/alerts yanıtındaki bir bildirim */
export type VehicleAlertDto = {
  id: string;
  kind: "POLICY" | "TAX" | "INSPECTION";
  vehicleId: number;
  plate: string;
  brandModel: string;
  registrationOwner: string | null;
  title: string;
  detail: string;
  dueDate: string;
  daysLeft: number;
};

/** Bütün aktif araçların bildirimleri, tek istekte */
export async function fetchVehicleAlerts(days = 15) {
  const data = await apiFetch<{ alerts: VehicleAlertDto[] }>(`/vehicle-records/alerts?days=${days}`);
  return data.alerts;
}
export async function loadVehicleRecords(vehicleId: number) {
  const [identity, ...results] = await Promise.all([
    apiFetch<{ vehicle: { registrationOwner: string | null } }>(base(vehicleId)),
    ...Object.values(endpoints).map(path => apiFetch<{ records?: Row[]; record?: Row | null }>(`${base(vehicleId)}/${path}`)),
  ]);
  const entries: Entry[] = [];
  Object.keys(endpoints).forEach((name, index) => {
    const kind = name as Kind;
    const result = results[index] as { records?: Row[]; record?: Row | null };
    const rows = result.records ?? (result.record ? [result.record] : []);
    for (const row of rows) {
      const values = decode(row, maps[kind]);
      if (kind === "Lastikler") {
        const changes = (row.changes ?? []) as Row[];
        if (!changes.length) entries.push({ id: `${vehicleId}:tires:profile`, vehicleId, kind, values });
        for (const change of changes) entries.push({ id: `${vehicleId}:tires:${change.id}`, vehicleId, kind, values: { ...values, ...decode(change, changeMap) } });
      } else entries.push({ id: `${vehicleId}:${endpoints[kind]}:${row.id}`, vehicleId, kind, values });
    }
  });
  return { vehicleId, registrationOwner: (identity as { vehicle: { registrationOwner: string | null } }).vehicle.registrationOwner ?? "", entries };
}
/**
 * Yaklaşanlar sayfası: bütün araçların poliçe, vergi ve muayene kayıtları ve
 * ruhsat sahibi firmaları tek istekte. (Takvimde yalnızca bu üç türün tarihi var.)
 * Kayıt kimlikleri loadVehicleRecords ile aynı biçimde üretilir.
 */
export async function loadUpcomingRecords() {
  const data = await apiFetch<{ vehicles: { id: number; registrationOwner: string | null }[]; policies: Row[]; taxes: Row[]; inspections: Row[] }>("/vehicle-records/upcoming");
  const groups: [Kind, Row[]][] = [["Poliçeler", data.policies], ["Vergiler", data.taxes], ["Muayene", data.inspections]];
  const entries: Entry[] = [];
  for (const [kind, rows] of groups) {
    for (const row of rows) {
      const vehicleId = Number(row.vehicleId);
      entries.push({ id: `${vehicleId}:${endpoints[kind]}:${row.id}`, vehicleId, kind, values: decode(row, maps[kind]) });
    }
  }
  const firms = Object.fromEntries(data.vehicles.map(v => [v.id, v.registrationOwner ?? ""])) as Record<number, string>;
  return { entries, firms };
}
export async function updateRegistrationOwner(id: number, firm: string) {
  await apiFetch(base(id), { method: "PATCH", body: JSON.stringify({ registrationOwner: firm || null }) });
}
export async function persistRecord(id: number, kind: Kind, values: Record<string, string>, entry: Entry | null) {
  const path = `${base(id)}/${endpoints[kind]}`;
  if (kind === "Vergiler" && !!values.paid !== !!values.date) throw new Error("Ödenmiş vergi için ödeme tarihi girin; ödenmemiş vergide ödeme tarihini boş bırakın.");
  if (kind === "Lastikler") {
    if (!values.date && entry && !entry.id.endsWith(":profile")) throw new Error("Değişim tarihi zorunludur.");
    await apiFetch(path, { method: "PUT", body: JSON.stringify(encode(values, maps[kind])) });
    if (values.date) {
      const changing = entry && !entry.id.endsWith(":profile");
      try { await apiFetch(`${path}/changes${changing ? `/${entry.id.split(":").at(-1)}` : ""}`, { method: changing ? "PUT" : "POST", body: JSON.stringify(encode(values, changeMap)) }); }
      catch (error) { throw new Error(`Lastik profil bilgisi kaydedildi; değişim kaydı kaydedilemedi. ${error instanceof Error ? error.message : "Tekrar deneyin."}`); }
    }
    return;
  }
  const singleton = kind === "Yakıt/UTTS";
  await apiFetch(`${path}${entry && !singleton ? `/${entry.id.split(":").at(-1)}` : ""}`, { method: entry || singleton ? "PUT" : "POST", body: JSON.stringify(encode(values, maps[kind])) });
  notifyRecordsChanged();
}
export async function removeRecord(entry: Entry) {
  if (entry.kind === "Yakıt/UTTS" || entry.id.endsWith(":profile")) throw new Error("Bu profil düzenlenebilir; silme uç noktası bulunmuyor.");
  await apiFetch(`${base(entry.vehicleId)}/${endpoints[entry.kind]}${entry.kind === "Lastikler" ? "/changes" : ""}/${entry.id.split(":").at(-1)}`, { method: "DELETE" });
  notifyRecordsChanged();
}

