/**
 * E-Bildirge Hazırlama (DİA): seçilen ayın bordrolarından aylık prim ve
 * hizmet belgesi sigortalı listesi.
 *
 * - Satırlar bordrodan gelir: prim günü, prime esas kazanç (ücret + ikramiye),
 *   eksik gün ve nedeni, uzaktan çalışma günü, giriş/çıkış günü, çıkış nedeni,
 *   meslek kodu, primler ve 5510 hazine indirimi.
 * - "Personel Kartına Bak": belge türü ve kanun no kişinin SGK bilgilerinden
 *   (E-Bildirge → Personel SGK Bilgileri; boşsa belge türü personel kartındaki sigorta
 *   grubundan, kanun ücret kartındaki hazine indiriminden) alınır; işaretli değilse
 *   herkes parametredeki değerlerle yazılır.
 * - İlk soyadı Kişi Kartı'ndaki kızlık soyadı, meslek kodu Personel SGK Bilgileri'ndeki
 *   İŞKUR kodudur. Eksik günü olup nedeni seçilmemiş kişi varsa belge kaydedilmez.
 * - Belge durumu: Dosyaya kaydedildi → SGK'ya verildi → Tahakkuk etti.
 * - Belge türü ve kanun listeleri DİA'daki gibi: constants/sgk-codes.ts.
 *   Kanun no yalnız etikettir; 5510 dışındaki teşvikler hesaplanmaz.
 * - Belge tipi: Asıl tam tutarlar; Ek, aynı ay için daha önce kaydedilenlere
 *   göre artan kısım; İptal, kaydedilmiş belgenin tamamı.
 * - Dosyaya kaydedilince TC kimlik numaraları çözülür ve her kişi için
 *   SensitiveAccessLog'a EXPORT yazılır; belgenin kendisi (TC'siz) saklanır.
 * - Belge SGK işyerine göre verilir (payroll-sgk-workplace.service): kişi kartta
 *   seçilen ya da firmasının tek işyerine düşer. Dosyaya kaydetmek için işyeri
 *   seçilmeli; işyeri bulunamayan kişiler önizlemede uyarı olarak listelenir.
 */

import { prisma } from "../../config/env.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { SGK_BELGE_TURLERI, SGK_KANUNLAR, type SgkSort } from "../../constants/sgk-codes.js";
import { decryptOptional } from "../../utils/crypto.js";
import { max, min, money, toFixed2, ZERO, type Money } from "./money.js";
import { badRequest, m, person, personSelect } from "./payroll.service.js";
import { listSgkWorkplaces, resolveSgkWorkplaces, sgkWorkplaceHeader, workplaceLabel } from "./payroll-sgk-workplace.service.js";

export const SIGORTA_GRUPLARI: Record<string, string> = {
  SIGORTALI: "Sigortalı",
  EMEKLI: "Emekli (SGDP)",
  CIRAK: "Çırak",
  STAJYER: "Stajyer",
  YABANCI: "Yabancı",
  KISMI: "Kısmi süreli",
  ALL: "Tümü",
};

const AY_ADLARI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

export const BELGE_TIPLERI = { ASIL: "Asıl", EK: "Ek", IPTAL: "İptal" } as const;
export type BelgeTipi = keyof typeof BELGE_TIPLERI;

export type SgkInput = {
  year: number;
  month: number;
  /** SGK işyeri; null = tüm işyerleri (yalnız önizleme) */
  workplaceId: number | null;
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
  /** Kızlık soyadı (eski belgelerde yok) */
  firstSurname?: string | null;
  days: number;
  missingDays: number;
  missingReason: string | null;
  remoteDays: number;
  entryDay: number | null;
  exitDay: number | null;
  exitReason: string | null;
  profession: string | null;
  /** MUHSGK (GİB) için bordrodaki gelir ve damga vergisi; yalnız asıl belgede (Ek/İptal'de ve eski kayıtlarda yok) */
  tax?: Tax;
} & Record<AmountKey, Money>;

type Tax = {
  base: Money;
  calculated: Money;
  minWageExemption: Money;
  payable: Money;
  minWageStampExemption: Money;
  stampPayable: Money;
  /** GVK 31 engellilik derecesi (0: yok, 1-3) */
  disabilityDegree: number;
};

function belgeFromCard(group: string | undefined, own: string | null | undefined) {
  if (own) return own;
  if (group === "EMEKLI") return "02";
  if (group === "CIRAK" || group === "STAJYER") return "07";
  return "01";
}

function dayIn(date: Date | null | undefined, year: number, month: number) {
  if (!date || date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month) return null;
  return date.getUTCDate();
}

/** Sıralama için bordrodan gelen, belgeye yazılmayan bilgiler */
type SortInfo = { group: string; workplace: string; salary: Money; gross: Money; net: Money };

/** Bordrolardan güncel satırlar (belge türü + kanun gruplarıyla) */
async function currentLines(input: SgkInput) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year: input.year, month: input.month } } });
  if (!period) {
    return {
      period: null,
      lines: [] as (Line & { belgeTuru: string; kanunNo: string })[],
      people: new Map(),
      sortInfo: new Map<number, SortInfo>(),
      unassigned: [] as string[],
    };
  }
  const [slips, sheets, workplaceRows] = await Promise.all([
    prisma.payrollSlip.findMany({
      where: { periodId: period.id },
      include: {
        user: {
          select: {
            ...personSelect,
            payrollPersonnelCard: { select: { insuranceGroup: true, exitReasonSgk: true } },
            payrollSgkPerson: { select: { belgeTuru: true, kanunNo: true, professionCode: true } },
            profile: { select: { ...personSelect.profile.select, maidenName: true } },
            payrollWageCard: { select: { treasuryDiscount: true, disabilityDegree: true } },
          },
        },
      },
    }),
    prisma.payrollTimesheet.findMany({ where: { periodId: period.id } }),
    prisma.payrollSgkWorkplace.findMany({ select: { id: true, name: true } }),
  ]);
  const workplaceName = new Map(workplaceRows.map((w) => [w.id, w.name]));
  const sheetOf = new Map(sheets.map((sheet) => [sheet.userId, sheet]));
  const workplaceOf = await resolveSgkWorkplaces(slips.map((slip) => slip.userId));
  /** SGK işyeri bulunamayan kişiler: hiçbir belgeye girmez */
  const unassigned: string[] = [];
  const monthDays = new Date(Date.UTC(input.year, input.month, 0)).getUTCDate();
  const people = new Map<number, ReturnType<typeof person>>();
  const sortInfo = new Map<number, SortInfo>();
  const lines: (Line & { belgeTuru: string; kanunNo: string })[] = [];

  for (const slip of slips) {
    const { payrollPersonnelCard: card, payrollWageCard: wage, payrollSgkPerson: sgk, ...user } = slip.user;
    const p = person(user);
    const group = card?.insuranceGroup ?? "SIGORTALI";
    if (input.sigortaGrubu !== "ALL" && group !== input.sigortaGrubu) continue;
    const workplaceId = workplaceOf.get(slip.userId) ?? null;
    if (workplaceId === null) {
      unassigned.push(`${p.firstName} ${p.lastName}`);
      continue;
    }
    if (input.workplaceId !== null && workplaceId !== input.workplaceId) continue;
    people.set(p.id, p);
    sortInfo.set(p.id, { group, workplace: workplaceName.get(workplaceId) ?? "", salary: m(slip.monthlyGross), gross: m(slip.grossEarnings), net: m(slip.netPay) });

    const sheet = sheetOf.get(slip.userId);
    const pek = m(slip.sgkBase);
    const bonus = min(pek, max(ZERO, m(slip.grossAdjustments)));
    const employable = Math.min(30, monthDays - (sheet ? Number(sheet.outOfEmploymentDays) : 0));
    const missingDays = Math.max(0, employable - slip.premiumDays);
    const exitDay = dayIn(user.profile?.leaveDate, input.year, input.month);
    lines.push({
      userId: slip.userId,
      belgeTuru: input.useCard ? belgeFromCard(group, sgk?.belgeTuru) : input.belgeTuru,
      kanunNo: input.useCard ? (sgk?.kanunNo ?? (wage && wage.treasuryDiscount !== "NONE" ? "05510" : "00000")) : input.kanunNo,
      firstSurname: user.profile?.maidenName ?? null,
      days: slip.premiumDays,
      missingDays,
      // Seçilmemişse boş kalır: belge kaydedilmeden önce puantajda seçilmeli
      missingReason: missingDays > 0 ? (sheet?.missingDayReason ?? null) : null,
      remoteDays: sheet?.remoteWorkDays ?? 0,
      entryDay: dayIn(user.profile?.officialStartDate ?? user.profile?.actualStartDate, input.year, input.month),
      exitDay,
      exitReason: exitDay ? (card?.exitReasonSgk ?? null) : null,
      profession: sgk?.professionCode ?? null,
      pek: pek - bonus,
      bonus,
      employeeSgk: m(slip.employeeSgk),
      employeeUnemployment: m(slip.employeeUnemployment),
      employerSgk: m(slip.employerSgk),
      employerUnemployment: m(slip.employerUnemployment),
      treasuryDiscount: m(slip.treasuryDiscount),
      tax: {
        base: m(slip.incomeTaxBase),
        calculated: m(slip.incomeTaxCalculated),
        minWageExemption: m(slip.minimumWageIncomeTaxExemption),
        payable: m(slip.incomeTaxPayable),
        minWageStampExemption: m(slip.minimumWageStampExemption),
        stampPayable: m(slip.stampTaxPayable),
        disabilityDegree: wage?.disabilityDegree ?? 0,
      },
    });
  }
  unassigned.sort((a, b) => a.localeCompare(b, "tr"));
  return { period, lines, people, sortInfo, unassigned };
}

type StoredLine = Omit<Line, AmountKey> & Record<AmountKey, string>;

function store({ tax: _tax, ...line }: Line): StoredLine {
  return { ...line, ...Object.fromEntries(AMOUNTS.map((key) => [key, toFixed2(line[key])])) } as unknown as StoredLine;
}

function load(line: StoredLine): Line {
  return { ...line, ...Object.fromEntries(AMOUNTS.map((key) => [key, money(line[key])])) } as unknown as Line;
}

/** Aynı ay/şube/belge türü/kanun için daha önce kaydedilenlerin net toplamı (Asıl + Ek − İptal) */
async function filedLines(input: SgkInput, belgeTuru: string, kanunNo: string) {
  const docs = await prisma.payrollSgkDocument.findMany({
    where: { year: input.year, month: input.month, workplaceId: input.workplaceId, belgeTuru, kanunNo },
    orderBy: { id: "asc" },
  });
  const filed = new Map<number, Line>();
  for (const doc of docs) {
    // Yeni asıl belge öncekinin yerine geçer (aynı belge Excel ve XML olarak iki kez kaydedilmiş olabilir)
    if (doc.documentType === "ASIL") filed.clear();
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
  const { lines, people, sortInfo, unassigned } = await currentLines(input);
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
      const diff: Line = { ...line, tax: undefined, days: Math.max(0, line.days - before.days) };
      for (const key of AMOUNTS) diff[key] = max(ZERO, line[key] - before[key]);
      if (diff.days > 0 || diff.pek + diff.bonus > ZERO) extra.push(diff);
    }
    groups.push({ belgeTuru, kanunNo, lines: extra });
  }
  if (input.belgeTipi !== "ASIL" && groups.length === 0) {
    badRequest(`${BELGE_TIPLERI[input.belgeTipi]} belge için önce bu ayın asıl belgesini dosyaya kaydedin.`, "PAYROLL_SGK_NO_ASIL");
  }
  return { groups: groups.filter((group) => group.lines.length > 0 || input.belgeTipi === "ASIL"), people, sortInfo, unassigned };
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

/** Belgeden önce düzeltilmesi gerekenler (blocking) ve kontrol edilmesi önerilenler */
function issuesOf(groups: { lines: Line[] }[], people: People) {
  const name = (userId: number) => {
    const p = people.get(userId);
    return p ? `${p.firstName} ${p.lastName}` : String(userId);
  };
  const lines = groups.flatMap((group) => group.lines);
  const names = (filter: (line: Line) => boolean) => [...new Set(lines.filter(filter).map((line) => name(line.userId)))];
  return {
    /** Eksik günü var, nedeni seçilmemiş: belge kaydedilmez */
    missingReason: names((line) => line.missingDays > 0 && !line.missingReason),
    /** Meslek kodu girilmemiş */
    profession: names((line) => !line.profession),
    /** Ay içinde çıkışı var, çıkış nedeni girilmemiş */
    exitReason: names((line) => Boolean(line.exitDay) && !line.exitReason),
  };
}

/** DİA'daki sıralama seçenekleri; eşitlikte sicil no. Sigorta no Kokpit'te TC kimlik no'dur. */
function sorter(sort: SgkSort, people: People, sortInfo: Map<number, SortInfo>, tc?: Map<number, string | null>) {
  const text = (a: string, b: string) => a.localeCompare(b, "tr");
  const num = (a: Money | number, b: Money | number) => (a < b ? -1 : a > b ? 1 : 0);
  const zero = { group: "", workplace: "", salary: ZERO, gross: ZERO, net: ZERO };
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
    // Şube = SGK işyeri (ekip değil)
    else if (sort === "branch") result = text(ia.workplace, ib.workplace);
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
    firstSurname: line.firstSurname ?? null,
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
    /** MUHSGK (GİB) vergi sütunları; yalnız asıl belgede, diğerlerinde null */
    tax: line.tax
      ? {
          base: toFixed2(line.tax.base),
          calculated: toFixed2(line.tax.calculated),
          minWageExemption: toFixed2(line.tax.minWageExemption),
          payable: toFixed2(line.tax.payable),
          minWageStampExemption: toFixed2(line.tax.minWageStampExemption),
          stampPayable: toFixed2(line.tax.stampPayable),
          disabilityDegree: line.tax.disabilityDegree,
        }
      : null,
  };
}

export async function getSgkScreen(year: number, month: number) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year, month } } });
  const [slipCount, docs, { workplaces, companies }] = await Promise.all([
    period ? prisma.payrollSlip.count({ where: { periodId: period.id } }) : Promise.resolve(0),
    prisma.payrollSgkDocument.findMany({
      where: { year, month },
      include: {
        createdBy: { select: { firstName: true, lastName: true } },
        statusBy: { select: { firstName: true, lastName: true } },
        workplace: { select: { name: true, company: { select: { name: true } } } },
      },
      orderBy: { id: "desc" },
    }),
    listSgkWorkplaces(),
  ]);
  return {
    periodStatus: period?.status ?? null,
    slipCount,
    workplaces,
    companies,
    belgeTurleri: SGK_BELGE_TURLERI,
    kanunlar: SGK_KANUNLAR,
    sigortaGruplari: SIGORTA_GRUPLARI,
    documents: docs.map((doc) => ({
      id: doc.id,
      workplaceId: doc.workplaceId,
      /** İşyeri adı; eski belgelerde şube adı */
      workplace: doc.workplace ? workplaceLabel({ company: doc.workplace.company?.name ?? null, name: doc.workplace.name }) : doc.branch,
      documentType: doc.documentType as BelgeTipi,
      belgeTuru: doc.belgeTuru,
      kanunNo: doc.kanunNo,
      totals: doc.totals,
      status: doc.status as DocumentStatus,
      submittedAt: doc.submittedAt ? doc.submittedAt.toISOString().slice(0, 10) : null,
      accrualDate: doc.accrualDate ? doc.accrualDate.toISOString().slice(0, 10) : null,
      statusNote: doc.statusNote,
      statusBy: doc.statusBy ? `${doc.statusBy.firstName} ${doc.statusBy.lastName}` : null,
      statusAt: doc.statusAt,
      createdAt: doc.createdAt,
      createdBy: doc.createdBy ? `${doc.createdBy.firstName} ${doc.createdBy.lastName}` : null,
    })),
  };
}

/** Önizleme: TC'siz */
export async function previewSgk(input: SgkInput) {
  const { groups, people, sortInfo, unassigned } = await buildGroups(input);
  return {
    workplace: input.workplaceId !== null ? await sgkWorkplaceHeader(input.workplaceId) : null,
    unassigned,
    issues: issuesOf(groups, people),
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
  if (input.workplaceId === null) {
    badRequest("Belge SGK işyerine göre verilir. Dosyaya kaydetmek için şube (SGK işyeri) seçin.", "PAYROLL_SGK_NO_WORKPLACE");
  }
  const workplace = await sgkWorkplaceHeader(input.workplaceId);
  if (!workplace.isActive) badRequest("Seçilen SGK işyeri pasif.", "PAYROLL_SGK_WORKPLACE_INACTIVE");
  const { groups, people, sortInfo } = await buildGroups(input);
  const lines = groups.flatMap((group) => group.lines);
  if (lines.length === 0) badRequest("Belgeye girecek sigortalı yok. Önce bu ayın bordrosunu hesaplayın.", "PAYROLL_SGK_EMPTY");
  const { missingReason } = issuesOf(groups, people);
  if (missingReason.length) {
    badRequest(
      `Eksik günü olup eksik gün nedeni seçilmemiş: ${missingReason.join(", ")}. Puantaj kartından nedeni seçip bordroyu yeniden hesaplayın.`,
      "PAYROLL_SGK_MISSING_REASON",
    );
  }

  const profiles = await prisma.personnelProfile.findMany({
    where: { userId: { in: [...new Set(lines.map((line) => line.userId))] } },
    select: { userId: true, tcNoEnc: true },
  });
  const tc = new Map(profiles.map((profile) => [profile.userId, decryptOptional(profile.tcNoEnc)]));
  // TC'siz satırı SGK / GİB kabul etmez: belge hiç kaydedilmez, eksikler adıyla söylenir
  const noTc = [...new Set(lines.filter((line) => !tc.get(line.userId)?.trim()).map((line) => line.userId))].map((id) => {
    const p = people.get(id);
    return p ? `${p.firstName} ${p.lastName}` : `#${id}`;
  });
  if (noTc.length) {
    badRequest(
      `TC kimlik numarası girilmemiş: ${noTc.join(", ")}. Kişi Kartı'nda TC'yi girip tekrar kaydedin.`,
      "PAYROLL_SGK_MISSING_TC",
    );
  }

  // Asıl belge yeniden kaydedilirse (ör. önce Excel, sonra XML) öncekinin yerine geçer.
  // SGK'ya verilmiş asıl belge değiştirilmez: düzeltme Ek ya da İptal belgesiyle yapılır.
  const previousAsil =
    input.belgeTipi === "ASIL"
      ? await prisma.payrollSgkDocument.findMany({
          where: {
            year: input.year,
            month: input.month,
            workplaceId: workplace.id,
            documentType: "ASIL",
            OR: groups.map((group) => ({ belgeTuru: group.belgeTuru, kanunNo: group.kanunNo })),
          },
          select: { id: true, status: true },
        })
      : [];
  if (previousAsil.some((doc) => doc.status !== "SAVED")) {
    badRequest(
      "Bu ayın asıl belgesi SGK'ya verildi olarak işaretli; yeniden asıl belge kaydedilmez. Düzeltmek için Ek ya da İptal belgesi hazırlayın.",
      "PAYROLL_SGK_ASIL_SUBMITTED",
    );
  }

  await prisma.$transaction(async (tx) => {
    if (previousAsil.length) await tx.payrollSgkDocument.deleteMany({ where: { id: { in: previousAsil.map((doc) => doc.id) } } });
    for (const group of groups) {
      await tx.payrollSgkDocument.create({
        data: {
          year: input.year,
          month: input.month,
          branch: workplace.name,
          workplaceId: workplace.id,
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
  // DİA ile aynı ad: Firma_Şube_Ay-Yıl (firmasız işyerinde DİA'daki gibi GENEL); uzantıyı ekran ekler
  const safe = (text: string) => text.replace(/[\\/:*?"<>|]+/g, "-").trim();
  return {
    fileName: `${safe(workplace.company ?? "GENEL")}_${safe(workplace.name)}_${AY_ADLARI[input.month - 1]}-${input.year}`,
    workplace,
    missingTc,
    groups: groups.map((group) => ({
      belgeTuru: group.belgeTuru,
      kanunNo: group.kanunNo,
      totals: serializeTotals(totalsOf(group.lines)),
      lines: [...group.lines].sort(sorter(input.sort, people, sortInfo, tc)).map((line) => serializeLine(line, people.get(line.userId), tc.get(line.userId))),
    })),
  };
}

// ---------------------------------------------------------------------------
// Belge durumu
// ---------------------------------------------------------------------------

export const DOCUMENT_STATUSES = {
  SAVED: "Dosyaya kaydedildi",
  SUBMITTED: "SGK'ya verildi",
  ACCRUED: "Tahakkuk etti",
} as const;
export type DocumentStatus = keyof typeof DOCUMENT_STATUSES;

export type DocumentStatusInput = {
  status: DocumentStatus;
  submittedAt: string | null;
  accrualDate: string | null;
  note: string | null;
};

const asDate = (value: string | null) => (value ? new Date(`${value}T00:00:00.000Z`) : null);

/** Belgenin SGK'daki durumu: verildiği ve tahakkuk ettiği gün */
export async function setDocumentStatus(id: number, input: DocumentStatusInput, actorId: number) {
  const doc = await prisma.payrollSgkDocument.findUnique({ where: { id }, select: { id: true } });
  if (!doc) badRequest("Belge bulunamadı.", "PAYROLL_SGK_DOC_NOT_FOUND");
  if (input.status !== "SAVED" && !input.submittedAt) badRequest("SGK'ya verildiği günü yazın.", "PAYROLL_SGK_DOC_DATE");
  if (input.status === "ACCRUED" && !input.accrualDate) badRequest("Tahakkuk gününü yazın.", "PAYROLL_SGK_DOC_DATE");
  if (input.submittedAt && input.accrualDate && input.accrualDate < input.submittedAt) {
    badRequest("Tahakkuk günü verildiği günden önce olamaz.", "PAYROLL_SGK_DOC_DATE");
  }
  await prisma.payrollSgkDocument.update({
    where: { id },
    data: {
      status: input.status,
      submittedAt: input.status === "SAVED" ? null : asDate(input.submittedAt),
      accrualDate: input.status === "ACCRUED" ? asDate(input.accrualDate) : null,
      statusNote: input.note,
      statusById: actorId,
      statusAt: new Date(),
    },
  });
  return { updated: 1 };
}

/** Yanlışlıkla kaydedilen belge silinebilir; SGK'ya verilmiş belge silinmez (iptal belgesi verilir) */
export async function deleteDocument(id: number) {
  const doc = await prisma.payrollSgkDocument.findUnique({ where: { id }, select: { status: true } });
  if (!doc) badRequest("Belge bulunamadı.", "PAYROLL_SGK_DOC_NOT_FOUND");
  if (doc.status !== "SAVED") {
    badRequest("SGK'ya verilmiş belge silinmez. Düzeltmek için İptal ya da Ek belge hazırlayın.", "PAYROLL_SGK_DOC_SUBMITTED");
  }
  await prisma.payrollSgkDocument.delete({ where: { id } });
  return { deleted: 1 };
}
