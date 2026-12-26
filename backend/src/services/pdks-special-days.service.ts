import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { findCsysUserIds } from "../utils/csys-users.js";
import { getIstanbulDate, SCHEDULED_BREAKS, specialDayBreaks } from "./pdks.service.js";
import { sendPushToUser } from "./push.service.js";

/**
 * ÇSYS > Özel Çalışma Günleri.
 *
 * Normalde tatil olan bir günde (çoğunlukla ayda 1–2 cumartesi) ya da farklı
 * saatte çalışılacak gün. Kayıt tüm şirket ya da seçilen ekipler için açılır.
 * O kişiler için gün iş günü sayılır: mesai saati, mola ve günlük hedef bu
 * kayıttan gelir, geç kalma bu saate göre hesaplanır, gelmeyen "gelmedi"
 * görünür. Kayıtta olmayanlar için gün eskisi gibi tatildir.
 * Hesaplama: utils/shift-history.ts (findShiftOn / loadShiftBook) ve
 * pdks.service.ts (resolveShift).
 */

export const SPECIAL_DAYS_PERMISSION = "pdks:special-days";

type BreakMode = "NONE" | "NORMAL" | "CUSTOM";

type SpecialDayInput = {
  date: string;
  startTime: string;
  endTime: string;
  breakMode: BreakMode;
  breakStart: string | null;
  breakEnd: string | null;
  allTeams: boolean;
  teamIds: number[];
  note: string | null;
};

const WEEKDAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

function badRequest(message: string): never {
  throw new AppError(message, { statusCode: 400, code: "PDKS_SPECIAL_DAY_INVALID" });
}

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const toMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

function parseInput(body: unknown): SpecialDayInput {
  const input = (body ?? {}) as Record<string, unknown>;

  const date = typeof input.date === "string" ? input.date : "";
  const parsed = new Date(`${date}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    badRequest("Geçerli bir tarih seçin.");
  }

  const startTime = typeof input.startTime === "string" ? input.startTime : "";
  const endTime = typeof input.endTime === "string" ? input.endTime : "";
  if (!TIME.test(startTime) || !TIME.test(endTime)) badRequest("Başlangıç ve bitiş saatini SS:DD biçiminde girin.");
  if (toMinutes(endTime) <= toMinutes(startTime)) badRequest("Bitiş saati başlangıçtan sonra olmalı.");
  if (toMinutes(endTime) > 21 * 60) badRequest("Bitiş saati en geç 21:00 olabilir (mesai günü 21:00'de kapanır).");

  const breakMode = input.breakMode;
  if (breakMode !== "NONE" && breakMode !== "NORMAL" && breakMode !== "CUSTOM") badRequest("Mola seçimi geçersiz.");

  let breakStart: string | null = null;
  let breakEnd: string | null = null;
  if (breakMode === "CUSTOM") {
    breakStart = typeof input.breakStart === "string" ? input.breakStart : "";
    breakEnd = typeof input.breakEnd === "string" ? input.breakEnd : "";
    if (!TIME.test(breakStart) || !TIME.test(breakEnd)) badRequest("Mola başlangıç ve bitiş saatini girin.");
    if (toMinutes(breakEnd) <= toMinutes(breakStart)) badRequest("Mola bitişi başlangıcından sonra olmalı.");
    if (toMinutes(breakStart) < toMinutes(startTime) || toMinutes(breakEnd) > toMinutes(endTime)) {
      badRequest("Mola, çalışma saatleri içinde olmalı.");
    }
  }

  const allTeams = input.allTeams === true;
  const teamIds = Array.isArray(input.teamIds)
    ? [...new Set(input.teamIds.filter((id): id is number => Number.isSafeInteger(id) && (id as number) > 0))]
    : [];
  if (!allTeams && teamIds.length === 0) badRequest("Tüm şirketi ya da en az bir ekibi seçin.");

  const noteRaw = typeof input.note === "string" ? input.note.trim() : "";
  if (noteRaw.length > 100) badRequest("Açıklama en fazla 100 karakter olabilir.");

  return {
    date,
    startTime,
    endTime,
    breakMode,
    breakStart,
    breakEnd,
    allTeams,
    teamIds: allTeams ? [] : teamIds,
    note: noteRaw || null,
  };
}

/** Aynı günde iki "tüm şirket" kaydı ya da aynı ekibe iki kayıt olamaz */
async function assertNoConflict(input: SpecialDayInput, ignoreId?: number) {
  const sameDay = await prisma.pdksSpecialDay.findMany({
    where: { date: input.date, ...(ignoreId ? { id: { not: ignoreId } } : {}) },
    select: { allTeams: true, teamIds: true },
  });
  if (input.allTeams && sameDay.some((row) => row.allTeams)) {
    throw new AppError("Bu tarihte tüm şirket için zaten bir çalışma günü var.", { statusCode: 409, code: "PDKS_SPECIAL_DAY_CONFLICT" });
  }
  if (!input.allTeams && sameDay.some((row) => !row.allTeams && row.teamIds.some((id) => input.teamIds.includes(id)))) {
    throw new AppError("Seçilen ekiplerden biri için bu tarihte zaten bir çalışma günü var.", { statusCode: 409, code: "PDKS_SPECIAL_DAY_CONFLICT" });
  }
  if (!input.allTeams) {
    const found = await prisma.team.count({ where: { id: { in: input.teamIds } } });
    if (found !== input.teamIds.length) badRequest("Seçilen ekiplerden biri bulunamadı.");
  }
}

function netMinutes(row: Pick<SpecialDayInput, "startTime" | "endTime" | "breakMode" | "breakStart" | "breakEnd">) {
  const start = toMinutes(row.startTime);
  const end = toMinutes(row.endTime);
  const breaks = specialDayBreaks(row);
  const breakMinutes = breaks.reduce((total, [from, to]) => total + Math.max(0, Math.min(end, to) - Math.max(start, from)), 0);
  return end - start - breakMinutes;
}

function breakText(row: Pick<SpecialDayInput, "breakMode" | "breakStart" | "breakEnd">) {
  if (row.breakMode === "NORMAL") return "normal molalar";
  if (row.breakMode === "CUSTOM") return `mola ${row.breakStart}–${row.breakEnd}`;
  return "molasız";
}

function dayTitle(date: string) {
  const day = new Date(`${date}T12:00:00Z`);
  const text = day.toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });
  return `${text} ${WEEKDAYS[day.getUTCDay()]}`;
}

/** Kayıttaki kişiler: seçilen ekiplerin üyeleri ve yöneticileri (tümü ise herkes); yalnız ÇSYS kullananlar */
async function affectedUserIds(row: { allTeams: boolean; teamIds: number[] }): Promise<number[]> {
  const csys = await findCsysUserIds();
  if (row.allTeams) return [...csys];
  const [members, teams] = await Promise.all([
    prisma.teamMember.findMany({ where: { teamId: { in: row.teamIds } }, select: { userId: true } }),
    prisma.team.findMany({ where: { id: { in: row.teamIds } }, select: { managerId: true } }),
  ]);
  const ids = new Set([...members.map((m) => m.userId), ...teams.map((t) => t.managerId)]);
  return [...ids].filter((id) => csys.has(id));
}

/** Uygulama bildirimi: yalnız bugün ve sonraki günler için; hata işlemi durdurmaz */
function notify(row: SpecialDayInput & { id: number }, kind: "created" | "updated" | "deleted", actorId: number) {
  if (row.date < getIstanbulDate(new Date())) return;
  void (async () => {
    const userIds = (await affectedUserIds(row)).filter((id) => id !== actorId);
    const title = kind === "deleted"
      ? "Çalışma günü iptal edildi"
      : kind === "updated" ? "Çalışma günü değişti" : "Çalışma günü";
    const body = kind === "deleted"
      ? `${dayTitle(row.date)} çalışma günü iptal edildi.`
      : `${dayTitle(row.date)} ${row.startTime}–${row.endTime} çalışma var (${breakText(row)}).${row.note ? ` ${row.note}` : ""}`;
    await Promise.all(userIds.map((userId) =>
      sendPushToUser(userId, { title, body, url: "/csys/mesai-takibim", tag: `pdks-special-day-${row.id}` })
        .catch((error) => console.error("[ÇSYS] Çalışma günü bildirimi gönderilemedi", { userId, error }))));
  })().catch((error) => console.error("[ÇSYS] Çalışma günü bildirimi hazırlanamadı", error));
}

function present(
  row: SpecialDayInput & { id: number; createdAt: Date },
  teamNames: Map<number, string>,
) {
  return {
    id: row.id,
    date: row.date,
    weekday: new Date(`${row.date}T12:00:00Z`).getUTCDay(),
    startTime: row.startTime,
    endTime: row.endTime,
    breakMode: row.breakMode,
    breakStart: row.breakStart,
    breakEnd: row.breakEnd,
    allTeams: row.allTeams,
    teamIds: row.teamIds,
    teams: row.teamIds.map((id) => teamNames.get(id) ?? "Silinmiş ekip"),
    note: row.note,
    netMinutes: netMinutes(row),
    createdAt: row.createdAt,
  };
}

const ROW_SELECT = {
  id: true,
  date: true,
  startTime: true,
  endTime: true,
  breakMode: true,
  breakStart: true,
  breakEnd: true,
  allTeams: true,
  teamIds: true,
  note: true,
  createdAt: true,
} as const;

/** Sayfa: tüm kayıtlar (yeniden eskiye) ve seçilebilecek ekipler */
export async function listSpecialDays() {
  const [rows, teams] = await Promise.all([
    prisma.pdksSpecialDay.findMany({ select: ROW_SELECT, orderBy: [{ date: "desc" }, { id: "asc" }] }),
    prisma.team.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const names = new Map(teams.map((team) => [team.id, team.name]));
  return {
    today: getIstanbulDate(new Date()),
    normalBreakMinutes: SCHEDULED_BREAKS.reduce((total, [from, to]) => total + to - from, 0),
    teams,
    items: rows.map((row) => present(row, names)),
  };
}

export async function createSpecialDay(body: unknown, actorId: number) {
  const input = parseInput(body);
  await assertNoConflict(input);
  const row = await prisma.pdksSpecialDay.create({ data: { ...input, createdById: actorId }, select: ROW_SELECT });
  notify(row, "created", actorId);
  const teams = await prisma.team.findMany({ where: { id: { in: row.teamIds } }, select: { id: true, name: true } });
  return present(row, new Map(teams.map((team) => [team.id, team.name])));
}

function parseId(value: unknown): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) badRequest("Kayıt bulunamadı.");
  return id;
}

async function findOrFail(id: number) {
  const row = await prisma.pdksSpecialDay.findUnique({ where: { id }, select: ROW_SELECT });
  if (!row) throw new AppError("Çalışma günü bulunamadı.", { statusCode: 404, code: "PDKS_SPECIAL_DAY_NOT_FOUND" });
  return row;
}

export async function updateSpecialDay(idValue: unknown, body: unknown, actorId: number) {
  const id = parseId(idValue);
  const before = await findOrFail(id);
  const input = parseInput(body);
  await assertNoConflict(input, id);
  const row = await prisma.pdksSpecialDay.update({ where: { id }, data: input, select: ROW_SELECT });
  // Tarih ya da ekipler değiştiyse eskiden kapsananlara iptal, yenilere yeni bildirim
  const scopeChanged = before.date !== row.date || before.allTeams !== row.allTeams ||
    before.teamIds.join(",") !== row.teamIds.join(",");
  if (scopeChanged) {
    notify(before, "deleted", actorId);
    notify(row, "created", actorId);
  } else {
    notify(row, "updated", actorId);
  }
  const teams = await prisma.team.findMany({ where: { id: { in: row.teamIds } }, select: { id: true, name: true } });
  return present(row, new Map(teams.map((team) => [team.id, team.name])));
}

export async function deleteSpecialDay(idValue: unknown, actorId: number) {
  const id = parseId(idValue);
  const row = await findOrFail(id);
  await prisma.pdksSpecialDay.delete({ where: { id } });
  notify(row, "deleted", actorId);
}

/** Mesai Takibim: kişinin bugün ve sonraki 30 gündeki çalışma günleri */
export async function upcomingSpecialDaysFor(userId: number) {
  const today = getIstanbulDate(new Date());
  const until = getIstanbulDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));
  const [rows, memberships, managed] = await Promise.all([
    prisma.pdksSpecialDay.findMany({
      where: { date: { gte: today, lte: until } },
      select: ROW_SELECT,
      orderBy: [{ date: "asc" }, { id: "asc" }],
    }),
    prisma.teamMember.findMany({ where: { userId }, select: { teamId: true } }),
    prisma.team.findMany({ where: { managerId: userId }, select: { id: true } }),
  ]);
  const myTeams = new Set([...memberships.map((m) => m.teamId), ...managed.map((t) => t.id)]);
  // Gün başına: önce ekibe özel kayıt, yoksa tüm şirket (hesaplamadaki gibi)
  const byDate = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const mine = row.allTeams || row.teamIds.some((id) => myTeams.has(id));
    if (!mine) continue;
    const current = byDate.get(row.date);
    if (!current || (current.allTeams && !row.allTeams)) byDate.set(row.date, row);
  }
  return [...byDate.values()].map((row) => ({
    id: row.id,
    date: row.date,
    weekday: new Date(`${row.date}T12:00:00Z`).getUTCDay(),
    startTime: row.startTime,
    endTime: row.endTime,
    breakText: breakText(row),
    note: row.note,
  }));
}
