/**
 * E-Bildirge Hazırlama (DİA): seçilen ayın bordrolarından aylık prim ve
 * hizmet belgesi sigortalı listesi.
 *
 * - Satırlar bordrodan gelir: prim günü, prime esas kazanç (ücret + ikramiye),
 *   eksik gün ve nedeni, uzaktan çalışma günü, giriş/çıkış günü, çıkış nedeni,
 *   meslek kodu, primler ve 5510 hazine indirimi.
 * - "Personel Kartına Bak": belge türü personel kartındaki sigorta grubundan,
 *   kanun no ücret kartındaki hazine indiriminden alınır; işaretli değilse
 *   herkes parametredeki belge türü ve kanunla yazılır.
 * - Belge türü ve kanun listeleri DİA'daki gibi: constants/sgk-codes.ts.
 *   Kanun no yalnız etikettir; 5510 dışındaki teşvikler hesaplanmaz.
 * - Belge tipi: Asıl tam tutarlar; Ek, aynı ay için daha önce kaydedilenlere
 *   göre artan kısım; İptal, kaydedilmiş belgenin tamamı.
 * - Dosyaya kaydedilince TC kimlik numaraları çözülür ve her kişi için
 *   SensitiveAccessLog'a EXPORT yazılır; belgenin kendisi (TC'siz) saklanır.
 */

import { prisma } from "../../config/env.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { SGK_BELGE_TURLERI, SGK_KANUNLAR, type SgkSort } from "../../constants/sgk-codes.js";
import { decryptOptional } from "../../utils/crypto.js";
import { max, min, money, toFixed2, ZERO, type Money } from "./money.js";
import { badRequest, m, person, personSelect } from "./payroll.service.js";

export const SIGORTA_GRUPLARI: Record<string, string> = {
  SIGORTALI: "Sigortalı",
  EMEKLI: "Emekli (SGDP)",
  CIRAK: "Çırak",
  STAJYER: "Stajyer",
  YABANCI: "Yabancı",
  KISMI: "Kısmi süreli",
  ALL: "Tümü",
};

export const BELGE_TIPLERI = { ASIL: "Asıl", EK: "Ek", IPTAL: "İptal" } as const;
export type BelgeTipi = keyof typeof BELGE_TIPLERI;

export type SgkInput = {
  year: number;
  month: number;
  branch: string | null;
  belgeTipi: BelgeTipi;
  sigortaGrubu: string;
  belgeTuru: string;
  kanunNo: string;
  useCard: boolean;
  sort: SgkSort;
};

const AMOUNTS = ["pek", "bonus", "employeeSgk", "employeeUnemployment", "employerSgk", "employerUnemployment", "treasuryDiscount"] as const;
type AmountKey = (typeof AMOUNTS)[number];

type Line = {
  userId: number;
  days: number;
  missingDays: number;
  missingReason: string | null;
  remoteDays: number;
  entryDay: number | null;
  exitDay: number | null;
  exitReason: string | null;
  profession: string | null;
} & Record<AmountKey, Money>;

function belgeFromCard(group: string | undefined) {
  if (group === "EMEKLI") return "02";
  if (group === "CIRAK" || group === "STAJYER") return "07";
  return "01";
}

function dayIn(date: Date | null | undefined, year: number, month: number) {
  if (!date || date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month) return null;
  return date.getUTCDate();
}

/** Sıralama için bordrodan gelen, belgeye yazılmayan bilgiler */
type SortInfo = { group: string; salary: Money; gross: Money; net: Money };

/** Bordrolardan güncel satırlar (belge türü + kanun gruplarıyla) */
async function currentLines(input: SgkInput) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year: input.year, month: input.month } } });
  if (!period) {
    return { period: null, lines: [] as (Line & { belgeTuru: string; kanunNo: string })[], people: new Map(), sortInfo: new Map<number, SortInfo>() };
  }
  const [slips, sheets] = await Promise.all([
    prisma.payrollSlip.findMany({
      where: { periodId: period.id },
      include: {
        user: {
          select: {
            ...personSelect,
            payrollPersonnelCard: { select: { insuranceGroup: true, profession: true, exitReasonSgk: true } },
            payrollWageCard: { select: { treasuryDiscount: true } },
          },
        },
      },
    }),
    prisma.payrollTimesheet.findMany({ where: { periodId: period.id } }),
  ]);
  const sheetOf = new Map(sheets.map((sheet) => [sheet.userId, sheet]));
  const monthDays = new Date(Date.UTC(input.year, input.month, 0)).getUTCDate();
  const people = new Map<number, ReturnType<typeof person>>();
  const sortInfo = new Map<number, SortInfo>();
  const lines: (Line & { belgeTuru: string; kanunNo: string })[] = [];

  for (const slip of slips) {
    const { payrollPersonnelCard: card, payrollWageCard: wage, ...user } = slip.user;
    const p = person(user);
    if (input.branch && (p.branch ?? "MERKEZ") !== input.branch) continue;
    const group = card?.insuranceGroup ?? "SIGORTALI";
    if (input.sigortaGrubu !== "ALL" && group !== input.sigortaGrubu) continue;
    people.set(p.id, p);
    sortInfo.set(p.id, { group, salary: m(slip.monthlyGross), gross: m(slip.grossEarnings), net: m(slip.netPay) });

    const sheet = sheetOf.get(slip.userId);
    const pek = m(slip.sgkBase);
    const bonus = min(pek, max(ZERO, m(slip.grossAdjustments)));
    const employable = Math.min(30, monthDays - (sheet ? Number(sheet.outOfEmploymentDays) : 0));
    const missingDays = Math.max(0, employable - slip.premiumDays);
    const exitDay = dayIn(user.profile?.leaveDate, input.year, input.month);
    lines.push({
      userId: slip.userId,
      belgeTuru: input.useCard ? belgeFromCard(group) : input.belgeTuru,
      kanunNo: input.useCard ? (wage && wage.treasuryDiscount !== "NONE" ? "05510" : "00000") : input.kanunNo,
      days: slip.premiumDays,
      missingDays,
      missingReason: missingDays > 0 ? (sheet?.missingDayReason ?? "13") : null,
      remoteDays: sheet?.remoteWorkDays ?? 0,
      entryDay: dayIn(user.profile?.officialStartDate ?? user.profile?.actualStartDate, input.year, input.month),
      exitDay,
      exitReason: exitDay ? (card?.exitReasonSgk ?? null) : null,
      profession: card?.profession ?? null,
      pek: pek - bonus,
      bonus,
      employeeSgk: m(slip.employeeSgk),
      employeeUnemployment: m(slip.employeeUnemployment),
      employerSgk: m(slip.employerSgk),
      employerUnemployment: m(slip.employerUnemployment),
      treasuryDiscount: m(slip.treasuryDiscount),
    });
  }
  return { period, lines, people, sortInfo };
}

type StoredLine = Omit<Line, AmountKey> & Record<AmountKey, string>;

function store(line: Line): StoredLine {
  return { ...line, ...Object.fromEntries(AMOUNTS.map((key) => [key, toFixed2(line[key])])) } as unknown as StoredLine;
}

function load(line: StoredLine): Line {
  return { ...line, ...Object.fromEntries(AMOUNTS.map((key) => [key, money(line[key])])) } as unknown as Line;
}

/** Aynı ay/şube/belge türü/kanun için daha önce kaydedilenlerin net toplamı (Asıl + Ek − İptal) */
async function filedLines(input: SgkInput, belgeTuru: string, kanunNo: string) {
  const docs = await prisma.payrollSgkDocument.findMany({
    where: { year: input.year, month: input.month, branch: input.branch, belgeTuru, kanunNo },
    orderBy: { id: "asc" },
  });
  const filed = new Map<number, Line>();
  for (const doc of docs) {
    const sign = doc.documentType === "IPTAL" ? -1n : 1n;
    for (const raw of doc.rows as unknown as StoredLine[]) {
      const line = load(raw);
      const prev = filed.get(line.userId);
      if (!prev) {
        filed.set(line.userId, sign > 0n ? line : { ...line, days: -line.days, ...Object.fromEntries(AMOUNTS.map((k) => [k, -line[k]])) });
        continue;
      }
      const next: Line = { ...line, days: prev.days + Number(sign) * line.days } as Line;
      for (const key of AMOUNTS) next[key] = prev[key] + sign * line[key];
      filed.set(line.userId, next);
    }
  }
  for (const [userId, line] of filed) if (line.days <= 0 && line.pek + line.bonus <= ZERO) filed.delete(userId);
  return { filed, count: docs.length };
}

async function buildGroups(input: SgkInput) {
  const { lines, people, sortInfo } = await currentLines(input);
  const keys = [...new Set(lines.map((line) => `${line.belgeTuru}|${line.kanunNo}`))];
  if (input.belgeTipi !== "ASIL" && keys.length === 0 && !input.useCard) keys.push(`${input.belgeTuru}|${input.kanunNo}`);

  const groups: { belgeTuru: string; kanunNo: string; lines: Line[] }[] = [];
  for (const key of keys.sort()) {
    const [belgeTuru, kanunNo] = key.split("|");
    const current = lines.filter((line) => line.belgeTuru === belgeTuru && line.kanunNo === kanunNo);
    if (input.belgeTipi === "ASIL") {
      groups.push({ belgeTuru, kanunNo, lines: current });
      continue;
    }
    const { filed, count } = await filedLines(input, belgeTuru, kanunNo);
    if (count === 0) continue;
    if (input.belgeTipi === "IPTAL") {
      groups.push({ belgeTuru, kanunNo, lines: [...filed.values()] });
      continue;
    }
    // Ek: kaydedilenden fazla olan gün ve kazanç
    const extra: Line[] = [];
    for (const line of current) {
      const before = filed.get(line.userId);
      if (!before) {
        extra.push(line);
        continue;
      }
      const diff: Line = { ...line, days: Math.max(0, line.days - before.days) };
      for (const key of AMOUNTS) diff[key] = max(ZERO, line[key] - before[key]);
      if (diff.days > 0 || diff.pek + diff.bonus > ZERO) extra.push(diff);
    }
    groups.push({ belgeTuru, kanunNo, lines: extra });
  }
  if (input.belgeTipi !== "ASIL" && groups.length === 0) {
    badRequest(`${BELGE_TIPLERI[input.belgeTipi]} belge için önce bu ayın asıl belgesini dosyaya kaydedin.`, "PAYROLL_SGK_NO_ASIL");
  }
  return { groups: groups.filter((group) => group.lines.length > 0 || input.belgeTipi === "ASIL"), people, sortInfo };
}

function totalsOf(lines: Line[]) {
  const sum = (key: AmountKey) => lines.reduce((total, line) => total + line[key], ZERO);
  const employee = sum("employeeSgk") + sum("employeeUnemployment");
  const employer = sum("employerSgk") + sum("employerUnemployment");
  return {
    people: lines.length,
    days: lines.reduce((total, line) => total + line.days, 0),
    pek: sum("pek"),
    bonus: sum("bonus"),
    employee,
    employer,
    total: employee + employer,
    treasuryDiscount: sum("treasuryDiscount"),
    payable: employee + employer - sum("treasuryDiscount"),
  };
}

function serializeTotals(totals: ReturnType<typeof totalsOf>) {
  return {
    ...totals,
    pek: toFixed2(totals.pek),
    bonus: toFixed2(totals.bonus),
    employee: toFixed2(totals.employee),
    employer: toFixed2(totals.employer),
    total: toFixed2(totals.total),
    treasuryDiscount: toFixed2(totals.treasuryDiscount),
    payable: toFixed2(totals.payable),
  };
}

type People = Map<number, ReturnType<typeof person>>;

/** DİA'daki sıralama seçenekleri; eşitlikte sicil no. Sigorta no Kokpit'te TC kimlik no'dur. */
function sorter(sort: SgkSort, people: People, sortInfo: Map<number, SortInfo>, tc?: Map<number, string | null>) {
  const text = (a: string, b: string) => a.localeCompare(b, "tr");
  const num = (a: Money | number, b: Money | number) => (a < b ? -1 : a > b ? 1 : 0);
  const zero = { group: "", salary: ZERO, gross: ZERO, net: ZERO };
  return (a: Line, b: Line) => {
    const pa = people.get(a.userId);
    const pb = people.get(b.userId);
    const ia = sortInfo.get(a.userId) ?? zero;
    const ib = sortInfo.get(b.userId) ?? zero;
    let result = 0;
    if (sort === "name") result = text(`${pa?.firstName} ${pa?.lastName}`, `${pb?.firstName} ${pb?.lastName}`);
    else if (sort === "tc") result = tc ? text(tc.get(a.userId) ?? "", tc.get(b.userId) ?? "") : 0;
    else if (sort === "group") result = text(ia.group, ib.group);
    else if (sort === "start") result = text(pa?.startDate ?? "9999", pb?.startDate ?? "9999");
    else if (sort === "branch") result = text(pa?.branch ?? "MERKEZ", pb?.branch ?? "MERKEZ");
    else if (sort === "salary") result = num(ia.salary, ib.salary);
    else if (sort === "days") result = num(a.days, b.days);
    else if (sort === "gross") result = num(ia.gross, ib.gross);
    else if (sort === "net") result = num(ia.net, ib.net);
    return result || a.userId - b.userId;
  };
}

function serializeLine(line: Line, p: ReturnType<typeof person> | undefined, tcNo: string | null | undefined) {
  return {
    userId: line.userId,
    sicilNo: p?.sicilNo ?? String(line.userId).padStart(8, "0"),
    firstName: p?.firstName ?? "",
    lastName: p?.lastName ?? "",
    tcNo: tcNo ?? null,
    days: line.days,
    pek: toFixed2(line.pek),
    bonus: toFixed2(line.bonus),
    missingDays: line.missingDays,
    missingReason: line.missingReason,
    remoteDays: line.remoteDays,
    entryDay: line.entryDay,
    exitDay: line.exitDay,
    exitReason: line.exitReason,
    profession: line.profession,
    employeeSgk: toFixed2(line.employeeSgk + line.employeeUnemployment),
    employerSgk: toFixed2(line.employerSgk + line.employerUnemployment),
    treasuryDiscount: toFixed2(line.treasuryDiscount),
  };
}

export async function getSgkScreen(year: number, month: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year, month } } });
  const [slips, docs] = await Promise.all([
    period
      ? prisma.payrollSlip.findMany({ where: { periodId: period.id }, select: { user: { select: personSelect } } })
      : Promise.resolve([]),
    prisma.payrollSgkDocument.findMany({
      where: { year, month },
      include: { createdBy: { select: { firstName: true, lastName: true } } },
      orderBy: { id: "desc" },
    }),
  ]);
  const branches = [...new Set(slips.map((slip) => person(slip.user).branch ?? "MERKEZ"))].sort((a, b) => a.localeCompare(b, "tr"));
  return {
    periodStatus: period?.status ?? null,
    slipCount: slips.length,
    branches,
    belgeTurleri: SGK_BELGE_TURLERI,
    kanunlar: SGK_KANUNLAR,
    sigortaGruplari: SIGORTA_GRUPLARI,
    documents: docs.map((doc) => ({
      id: doc.id,
      branch: doc.branch,
      documentType: doc.documentType as BelgeTipi,
      belgeTuru: doc.belgeTuru,
      kanunNo: doc.kanunNo,
      totals: doc.totals,
      createdAt: doc.createdAt,
      createdBy: doc.createdBy ? `${doc.createdBy.firstName} ${doc.createdBy.lastName}` : null,
    })),
  };
}

/** Önizleme: TC'siz */
export async function previewSgk(input: SgkInput) {
  const { groups, people, sortInfo } = await buildGroups(input);
  return {
    groups: groups.map((group) => ({
      belgeTuru: group.belgeTuru,
      kanunNo: group.kanunNo,
      totals: serializeTotals(totalsOf(group.lines)),
      lines: [...group.lines].sort(sorter(input.sort, people, sortInfo)).map((line) => serializeLine(line, people.get(line.userId), undefined)),
    })),
  };
}

/** Dosyaya Kaydet: TC'li satırlar; belge kaydedilir, erişim loglanır */
export async function exportSgk(input: SgkInput, actorId: number) {
  const { groups, people, sortInfo } = await buildGroups(input);
  const lines = groups.flatMap((group) => group.lines);
  if (lines.length === 0) badRequest("Belgeye girecek sigortalı yok. Önce bu ayın bordrosunu hesaplayın.", "PAYROLL_SGK_EMPTY");

  const profiles = await prisma.personnelProfile.findMany({
    where: { userId: { in: [...new Set(lines.map((line) => line.userId))] } },
    select: { userId: true, tcNoEnc: true },
  });
  const tc = new Map(profiles.map((profile) => [profile.userId, decryptOptional(profile.tcNoEnc)]));

  await prisma.$transaction(async (tx) => {
    for (const group of groups) {
      await tx.payrollSgkDocument.create({
        data: {
          year: input.year,
          month: input.month,
          branch: input.branch,
          documentType: input.belgeTipi,
          belgeTuru: group.belgeTuru,
          kanunNo: group.kanunNo,
          rows: group.lines.map(store) as unknown as Prisma.InputJsonValue,
          totals: serializeTotals(totalsOf(group.lines)) as unknown as Prisma.InputJsonValue,
          createdById: actorId,
        },
      });
    }
    const withTc = [...new Set(lines.map((line) => line.userId))].filter((userId) => tc.get(userId));
    if (withTc.length) {
      await tx.sensitiveAccessLog.createMany({
        data: withTc.map((userId) => ({ viewerId: actorId, targetUserId: userId, field: "TC_NO" as const, action: "EXPORT" as const })),
      });
    }
  });

  const missingTc = [...new Set(lines.map((line) => line.userId))]
    .filter((userId) => !tc.get(userId))
    .map((userId) => {
      const p = people.get(userId);
      return p ? `${p.firstName} ${p.lastName}` : String(userId);
    });
  const mm = String(input.month).padStart(2, "0");
  return {
    fileName: `aphb-${input.year}-${mm}-${input.belgeTipi.toLowerCase()}${input.branch ? `-${input.branch.toLowerCase().replace(/\s+/g, "-")}` : ""}.xlsx`,
    missingTc,
    groups: groups.map((group) => ({
      belgeTuru: group.belgeTuru,
      kanunNo: group.kanunNo,
      totals: serializeTotals(totalsOf(group.lines)),
      lines: [...group.lines].sort(sorter(input.sort, people, sortInfo, tc)).map((line) => serializeLine(line, people.get(line.userId), tc.get(line.userId))),
    })),
  };
}
