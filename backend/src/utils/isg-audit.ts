import { prisma } from "../config/env.js";
import { auditChange, auditDate, auditJoin } from "./audit.js";
import { displayFirmName } from "./isg-short-name.js";

/**
 * Akkaş İSG (Firmalar, Ziyaret Takvimi, Plan Takibi) işlem kayıtları.
 * KVKK: serbest notların içeriği yazılmaz, yalnız değiştiği yazılır.
 */

const STATUS = { PLANNED: "Planlandı", DONE: "Gidildi", MISSED: "Gidilmedi" } as const;
const KIND: Record<string, string> = {
  VISIT: "Ziyaret",
  OFFICE: "Ofis",
  HOME_OFFICE: "Home ofis",
  TRAINING: "Eğitim",
  LEAVE: "İzin / Tatil",
  OTHER: "Diğer",
};

/** "2026-12" → "12.2026" */
export const auditMonth = (month: string) => month.split("-").reverse().join(".");

export async function peopleNames(ids: (number | null | undefined)[]): Promise<Map<number, string>> {
  const wanted = [...new Set(ids.filter((id): id is number => !!id))];
  const users = wanted.length
    ? await prisma.user.findMany({
        where: { id: { in: wanted } },
        select: { id: true, firstName: true, lastName: true },
      })
    : [];
  return new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`.trim()]));
}

/** Takvimdeki kısa adıyla; full: resmi unvanıyla (ekleme, silme, eşleştirme) */
export async function firmNames(ids: (number | null | undefined)[], full = false): Promise<Map<number, string>> {
  const wanted = [...new Set(ids.filter((id): id is number => !!id))];
  const firms = wanted.length
    ? await prisma.isgFirm.findMany({
        where: { id: { in: wanted } },
        select: { id: true, name: true, shortName: true },
      })
    : [];
  return new Map(firms.map((firm) => [firm.id, full ? firm.name : displayFirmName(firm)]));
}

const nameOf = (names: Map<number, string>, id: number) => names.get(id) ?? `#${id}`;

export async function firmName(id: number): Promise<string> {
  return nameOf(await firmNames([id]), id);
}

export async function personName(id: number): Promise<string> {
  return nameOf(await peopleNames([id]), id);
}

/* ---------- Firma ---------- */

export function firmSnapshot(id: number) {
  return prisma.isgFirm.findUnique({ where: { id } });
}
type FirmSnapshot = Awaited<ReturnType<typeof firmSnapshot>>;

export async function firmUpdateDetails(before: FirmSnapshot, after: FirmSnapshot): Promise<string | null> {
  if (!before || !after) return null;
  const people = await peopleNames([before.expertId, after.expertId]);
  const person = (id: number | null) => (id ? nameOf(people, id) : "Atanmamış");
  const status = (value: string) => (value === "ENDED" ? "Hizmet bitti" : "Aktif");
  const changes = auditJoin(
    [
      auditChange("Ad", before.name, after.name),
      auditChange("Ortak kısa ad", before.shortName, after.shortName),
      auditChange("Atalı uzman", person(before.expertId), person(after.expertId)),
      auditChange("İlçe", before.district, after.district),
      auditChange("İşyeri hekimi", before.physicianName, after.physicianName),
      auditChange("Aylık ziyaret", before.monthlyVisits, after.monthlyVisits),
      auditChange("Durum", status(before.status), status(after.status)),
      before.customerId !== after.customerId && "Kokpit firma bağlantısı değişti",
      before.note !== after.note && "Not değişti",
    ],
    ", ",
  );
  return changes ? `Firma güncellendi: ${displayFirmName(after)} — ${changes}` : null;
}

type FirmChange = {
  firmId: number;
  field: "expert" | "visitor" | "physician";
  from: number | string | null;
  to: number | string | null;
};
const FIELD = { expert: "Atalı uzman", visitor: "Giden uzman", physician: "İşyeri hekimi" } as const;

/** "Atalı uzman — DEMO METAL (Ayşe YILMAZ → Mehmet KAYA)"; restore: geri alınanlar ters yazılır */
export async function firmChangesDetails(changes: FirmChange[], restore = false): Promise<string | null> {
  if (!changes.length) return null;
  const asId = (value: number | string | null) => (typeof value === "number" ? value : null);
  const [firms, people] = await Promise.all([
    firmNames(changes.map((change) => change.firmId)),
    peopleNames(changes.flatMap((change) => [asId(change.from), asId(change.to)])),
  ]);
  const show = (value: number | string | null) =>
    value === null ? "Boş" : typeof value === "number" ? nameOf(people, value) : value;
  const groups = (["expert", "visitor", "physician"] as const).map((field) => {
    const rows = changes.filter((change) => change.field === field);
    if (!rows.length) return "";
    const list = rows.map(({ firmId, from, to }) => {
      const [old, next] = restore ? [to, from] : [from, to];
      return `${nameOf(firms, firmId)} (${show(old)} → ${show(next)})`;
    });
    return `${FIELD[field]} — ${list.join(", ")}`;
  });
  return `${restore ? "Değişiklik geri alındı: " : ""}${auditJoin(groups)}`;
}

/* ---------- Takvim ---------- */

export function entrySnapshot(id: number) {
  return prisma.isgCalendarEntry.findUnique({ where: { id } });
}
type EntrySnapshot = Awaited<ReturnType<typeof entrySnapshot>>;

type EntryLike = { expertId: number; date: Date | string; kind: string; firmId: number | null };

export async function entryTitle(entry: EntryLike): Promise<string> {
  const what = entry.firmId ? await firmName(entry.firmId) : (KIND[entry.kind] ?? entry.kind);
  return `${await personName(entry.expertId)} takvimi, ${auditDate(entry.date)}, ${what}`;
}

export async function entryUpdateDetails(before: EntrySnapshot, after: EntrySnapshot): Promise<string | null> {
  if (!before || !after) return null;
  const changes = auditJoin(
    [
      auditChange("Tarih", auditDate(before.date), auditDate(after.date)),
      auditChange("Durum", STATUS[before.status], STATUS[after.status]),
      auditChange("Kiminle", before.withPhysician ? "Hekimle" : "Bireysel", after.withPhysician ? "Hekimle" : "Bireysel"),
      auditChange("Hekim", before.physicianName, after.physicianName),
      before.note !== after.note && "Not değişti",
    ],
    ", ",
  );
  // Yalnız gün içindeki sırası değiştiyse yazılmaz
  return changes ? `Takvim kaydı güncellendi: ${await entryTitle(before)} — ${changes}` : null;
}

export function dayNoteSnapshot(expertId: number, date: string) {
  return prisma.isgDayNote.findUnique({
    where: { expertId_date: { expertId, date: new Date(`${date}T00:00:00.000Z`) } },
    select: { text: true, companion: true },
  });
}

/** Taşınacak kayıtların adı taşımadan önce okunur (hedefte olanlar silinir) */
export async function movingNames(expertId: number, date: string, entryIds?: number[]): Promise<string[]> {
  const entries = await prisma.isgCalendarEntry.findMany({
    where: {
      expertId,
      date: new Date(`${date}T00:00:00.000Z`),
      ...(entryIds?.length ? { id: { in: entryIds } } : {}),
    },
    select: { kind: true, firmId: true },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  });
  const names = await firmNames(entries.map((entry) => entry.firmId));
  return entries.map((entry) => (entry.firmId ? nameOf(names, entry.firmId) : (KIND[entry.kind] ?? entry.kind)));
}

/* ---------- Kontrol tabloları ---------- */

export const CHECK_TABLE: Record<string, string> = {
  MUKERRER: "Mükerrer yazılanlar",
  OP_OLAN_BURADA_OLMAYAN: "Op. olan burada olmayan",
  OP_BULUNAMAYAN: "Op. bulunamayan",
  OP_FARKLI_UZMANDA: "Op. farklı uzmanda olan",
  GIDEN_VE_ATALI: "Giden ve atalı uzman",
  IPTAL: "İptal",
};

export function checkNoteSnapshot(id: number) {
  return prisma.isgCheckNote.findUnique({ where: { id } });
}

/** Satır firmaysa firmanın adı yazılır; serbest metnin kendisi yazılmaz */
export async function checkNoteTitle(note: {
  expertId: number;
  month: string;
  category: string;
  firmId: number | null;
}): Promise<string> {
  const row = note.firmId ? await firmName(note.firmId) : "elle yazılan satır";
  return `${await personName(note.expertId)} takvimi, ${auditMonth(note.month)}, ${CHECK_TABLE[note.category] ?? note.category}: ${row}`;
}

/* ---------- Eşleştirme ---------- */

/** Birleşen kayıtlardan biri silindiği için adlar işlemden önce okunur */
export async function matchNames(id: number) {
  const match = await prisma.isgFirmMatch.findUnique({
    where: { id },
    select: { privateFirmId: true, officialFirmId: true },
  });
  return match ? { firmId: match.privateFirmId, ...(await pairNames(match.privateFirmId, match.officialFirmId)) } : null;
}

export async function pairNames(privateFirmId: number, officialFirmId: number) {
  const names = await firmNames([privateFirmId, officialFirmId], true);
  return { own: nameOf(names, privateFirmId), official: nameOf(names, officialFirmId) };
}
