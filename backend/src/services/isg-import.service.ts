import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import type { Prisma } from "../generated/prisma/client.js";
import { normalizeSearch } from "../utils/customer-search.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  compactKey,
  readIsgCalendarExcel,
  type ExcelCalendar,
  type ExcelCheckCategory,
  type ExcelDay,
} from "../utils/isg-calendar-excel.js";
import { firmTokens, isTypoOf, similarFirmTokens } from "../utils/isg-firm-match.js";
import { autoShortName, displayFirmName } from "../utils/isg-short-name.js";
import { fromDateOnly, toDateOnly } from "../utils/istanbul-date.js";
import { IsgPlanService } from "./isg-plan.service.js";
import { firmMatchKey, type IsgActor, type IsgService } from "./isg.service.js";

/**
 * Uzmanın Excel'de hazırladığı aylık ziyaret programını takvime aktarır.
 *
 * - Önce önizleme: Excel'deki her firma adı Kokpit'teki firmayla eşleştirilir;
 *   emin olunmayanlar kullanıcıya sorulur, onaylanmadan hiçbir şey yazılmaz.
 * - Yalnız eksikler eklenir: takvimde olan kayıt, bölge ve hekim bilgisi değişmez.
 *   Aynı dosya yeniden yüklenirse kayıtlar çiftlenmez.
 * - Ziyaretler "Planlandı" gelir; gidildi bilgisi Excel'de yoktur.
 * - Dosya saklanmaz, okunup bellekten atılır.
 */

/** Excel'deki bir ad için karar */
export type IsgImportChoice =
  | { key: string; action: "firm"; firmId: number }
  | { key: string; action: "new"; name?: string }
  | { key: string; action: "same"; as: string }
  | { key: string; action: "skip" };

type FirmOption = {
  id: number;
  displayName: string;
  name: string;
  expertName: string | null;
  own: boolean;
};

type NameState =
  | "MATCHED" // Kesin eşleşti
  | "CHECK" // Bir öneri seçildi, bakılmalı
  | "CHOOSE" // Kullanıcı seçmeli
  | "NEW"; // Listede yok, yeni firma

type NameRow = {
  key: string;
  name: string;
  dates: string[];
  state: NameState;
  /** Excel'deki renkli işaretler */
  marks: ExcelCheckCategory[];
  /** Neden sorulduğu (hizmeti bitmiş firma gibi) */
  reason: string | null;
  choice: IsgImportChoice | null;
  options: FirmOption[];
  /** Dosyadaki, aynı firmanın başka yazımı olabilecek adlar */
  sameAs: { key: string; name: string }[];
  canCreate: boolean;
  /** Bu adı taşıyan ama listeden kesin seçilemeyen firma (hizmeti bitmiş, aynı adlı ikinci firma) */
  sameNameId: number | null;
};

/** İçe aktarmayı geri almak için: yalnız bu yüklemede yazılanlar */
export type IsgImportUndo = {
  entryIds: number[];
  checkNoteIds: number[];
  createdFirmIds: number[];
  /** Eski yüklemelerde uzmana atanan firmalar; yeni yükleme atama yapmaz */
  claimedFirmIds: number[];
  /** Bu yüklemede uzmanın listesine eklenenler */
  listedFirmIds?: number[];
  noteDates: string[];
  /** Kısa adı bu yüklemede Excel'den yazılan firmalar */
  /** Eski yüklemeler: Excel'deki ad firmanın ortak kısa adına yazılırdı */
  shortNames?: { firmId: number; shortName: string }[];
  /** Uzmanın takvimine Excel'den alınan kısa adlar */
  nicknames?: { firmId: number; shortName: string }[];
};

const invalid = (message: string, code = "ISG_IMPORT_INVALID") =>
  new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });

const MAX_OPTIONS = 6;
/** Önceki yüklemede elle bağlanmış firma */
const ALREADY_PLANNED = "Takvimde bu günde bu firma var";
const SHORT_NAME_MAX = 60;

function monthLabel(month: string): string {
  return toDateOnly(`${month}-01`).toLocaleDateString("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" });
}

type LoadedFirm = {
  id: number;
  name: string;
  shortName: string | null;
  matchKey: string;
  expertId: number | null;
  /** Uzmanın listesinde ya da ona atalı: eşleşmede öne geçer */
  own: boolean;
  isPrivate: boolean;
  createdById: number | null;
  status: "ACTIVE" | "ENDED";
  expertName: string | null;
  displayName: string;
  /** Birebir karşılaştırılan adlar (boşluksuz) */
  keys: Set<string>;
  tokenSets: string[][];
};

export class IsgImportService {
  constructor(private readonly isg: IsgService) {}

  /* ---------- Önizleme ---------- */

  async preview(actor: IsgActor, input: { expertId?: number; month: string; buffer: Buffer }) {
    const expertId = await this.isg.resolveExpert(actor, input.expertId);
    const { calendar, days, outside } = await this.read(input.buffer, input.month);
    const names = await this.matchNames(actor, expertId, calendar, days);
    const warnings = [...calendar.warnings];

    const expert = await prisma.user.findUniqueOrThrow({
      where: { id: expertId },
      select: { firstName: true, lastName: true },
    });
    const title = ` ${normalizeSearch(calendar.title)} `;
    const expertWords = normalizeSearch(`${expert.firstName} ${expert.lastName}`).split(" ");
    const otherExpert = !expertWords.some((word) => word.length > 2 && title.includes(` ${word} `));

    let duplicates = 0;
    for (const day of days) {
      const seen = new Set<string>();
      for (const item of day.items) {
        if (item.kind !== "VISIT") continue;
        const key = compactKey(item.name);
        if (seen.has(key)) {
          duplicates += 1;
          warnings.push(`${item.name} ${dayLabel(day.date)} gününe iki kez yazılmış, bir kez eklenecek.`);
        }
        seen.add(key);
      }
    }
    for (const day of outside) {
      warnings.push(`${dayLabel(day.date)} ${monthLabel(input.month)} dışında, aktarılmayacak.`);
    }

    const existing = await prisma.isgCalendarEntry.count({
      where: { expertId, date: monthFilter(input.month) },
    });
    const items = days.flatMap((day) => day.items);
    return {
      title: calendar.title,
      month: input.month,
      expertName: `${expert.firstName} ${expert.lastName}`.trim(),
      /** Dosyanın başlığında seçili uzmanın adı yok: yanlış uzmana yükleniyor olabilir */
      otherExpert,
      visits: items.filter((item) => item.kind === "VISIT").length - duplicates,
      dayWorks: items.filter((item) => item.kind !== "VISIT").length,
      checks: plannedChecks(calendar, days).length,
      existing,
      names,
      warnings,
    };
  }

  private async read(buffer: Buffer, month: string) {
    let calendar: ExcelCalendar | null;
    try {
      calendar = await readIsgCalendarExcel(buffer, month);
    } catch {
      throw invalid("Dosya açılamadı. Bozuk ya da şifreli olabilir; Excel'de açıp yeniden .xlsx olarak kaydedin.");
    }
    if (!calendar || !calendar.days.some((day) => day.items.length)) {
      throw invalid("Dosyada ziyaret programı bulunamadı. Günlerin üstünde tarih yazan aylık program olmalı.");
    }
    const counts = new Map<string, number>();
    for (const day of calendar.days) {
      const key = day.date.slice(0, 7);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const [fileMonth] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (fileMonth !== month) {
      throw invalid(
        `Bu dosya ${monthLabel(fileMonth)} programı, takvimde ${monthLabel(month)} açık. Takvimi ${monthLabel(fileMonth)} ayına getirip yeniden yükleyin.`,
        "ISG_IMPORT_MONTH",
      );
    }
    return {
      calendar,
      days: calendar.days.filter((day) => day.date.startsWith(month)),
      outside: calendar.days.filter((day) => !day.date.startsWith(month) && day.items.length),
    };
  }

  /* ---------- Firma eşleştirme ---------- */

  private async matchNames(
    actor: IsgActor,
    expertId: number,
    calendar: ExcelCalendar,
    days: ExcelDay[],
  ): Promise<NameRow[]> {
    const manager = this.isg.canViewAll(actor);
    const rows = await prisma.isgFirm.findMany({
      select: {
        id: true,
        name: true,
        shortName: true,
        matchKey: true,
        expertId: true,
        isPrivate: true,
        createdById: true,
        status: true,
        expert: { select: { firstName: true, lastName: true } },
        listedBy: { where: { expertId }, select: { firmId: true } },
        nicknames: { where: { expertId }, select: { shortName: true } },
      },
    });
    const firms: LoadedFirm[] = rows.map(({ expert, listedBy, nicknames, ...firm }) => {
      const nickname = nicknames[0]?.shortName;
      const displayName = nickname ?? displayFirmName(firm);
      // Takvimdeki iki kelimelik ad eşleştirmede kullanılmaz: "REMTA MAKİNA" iki firmaya uyabilir
      const names = [
        ...new Set([firm.name, firm.shortName?.trim() || firm.name, nickname ?? firm.name, autoShortName(firm.name)]),
      ];
      return {
        ...firm,
        own: listedBy.length > 0 || firm.expertId === expertId,
        displayName,
        expertName: expert ? `${expert.firstName} ${expert.lastName}`.trim() : null,
        keys: new Set(names.map(compactKey)),
        tokenSets: names.map(firmTokens),
      };
    });

    const written = new Map<string, { name: string; dates: string[]; marks: ExcelCheckCategory[] }>();
    for (const day of days) {
      for (const item of day.items) {
        if (item.kind !== "VISIT") continue;
        const key = compactKey(item.name);
        const row = written.get(key) ?? { name: item.name, dates: [], marks: [] };
        if (item.mark && !row.marks.includes(item.mark)) row.marks.push(item.mark);
        if (!row.dates.includes(day.date)) row.dates.push(day.date);
        written.set(key, row);
      }
    }

    const result = [...written.entries()].map(([key, row]) =>
      this.matchName(key, row, firms, expertId, manager),
    );

    // Listede hiç bulunamayanlar: dosyadaki başka bir adın hatalı yazımı olabilir
    // ("EKOPCAK" → "EKOPACK"). Doğru yazım olarak Kokpit'te eşleşen, sonra uzmanın
    // kendi firma listesinde geçen, sonra daha sık yazılan ad alınır.
    const listed = new Map(calendar.firmList.map((name) => [compactKey(name), name]));
    const rank = (row: NameRow) =>
      (row.options.length ? 1000 : 0) + (listed.has(row.key) ? 100 : 0) + Math.min(row.dates.length, 31);
    for (const row of result) {
      if (row.state !== "NEW") continue;
      const similar = result.filter((other) => other !== row && isTypoOf(row.key, other.key));
      row.sameAs = similar.map((other) => ({ key: other.key, name: other.name }));
      const better = similar
        .filter((other) => rank(other) > rank(row) || (rank(other) === rank(row) && other.key < row.key))
        .sort((a, b) => rank(b) - rank(a))[0];
      if (better) {
        row.state = "CHECK";
        row.reason = "Aynı firmanın farklı yazımı olabilir";
        row.choice = { key: row.key, action: "same", as: better.key };
        continue;
      }
      const corrected = listed.has(row.key)
        ? undefined
        : [...listed.entries()].find(([key]) => isTypoOf(row.key, key))?.[1];
      if (corrected) {
        row.reason = `Firma listesinde "${corrected}" yazıyor`;
        row.choice = { key: row.key, action: "new", name: corrected };
      }
    }
    await this.recallChoices(expertId, days, result, firms);
    return result.sort((a, b) => a.name.localeCompare(b.name, "tr", { numeric: true }));
  }

  /**
   * Aynı dosya yeniden yükleniyorsa: ilk yüklemede elle başka firmaya bağlanan ad
   * ikinci kez yeni firma olarak açılmasın. Adın yazıldığı bütün günlerde takvimde
   * duran ve dosyadaki başka bir adla açıklanamayan firma, adı benziyorsa seçilir,
   * benzemiyorsa kullanıcıya sorulur.
   */
  private async recallChoices(expertId: number, days: ExcelDay[], rows: NameRow[], firms: LoadedFirm[]) {
    if (!days.length) return;
    const visits = await prisma.isgCalendarEntry.findMany({
      where: { expertId, kind: "VISIT", firmId: { not: null }, date: monthFilter(days[0].date.slice(0, 7)) },
      select: { date: true, firmId: true },
    });
    if (!visits.length) return;
    const datesOf = new Map<number, Set<string>>();
    for (const visit of visits) {
      const dates = datesOf.get(visit.firmId!) ?? new Set<string>();
      dates.add(fromDateOnly(visit.date));
      datesOf.set(visit.firmId!, dates);
    }
    const covers = (firmId: number, row: NameRow) => row.dates.every((date) => datesOf.get(firmId)?.has(date));
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const chosenFirm = (row: NameRow): number | null => {
      let choice = row.choice;
      for (let step = 0; choice?.action === "same" && step < 5; step += 1) choice = byKey.get(choice.as)?.choice ?? null;
      return choice?.action === "firm" ? choice.firmId : null;
    };

    const explained = new Set<number>();
    const open: NameRow[] = [];
    for (const row of rows) {
      const firmId = chosenFirm(row);
      if (firmId !== null && covers(firmId, row)) explained.add(firmId);
      else open.push(row);
    }
    const firmById = new Map(firms.map((firm) => [firm.id, firm]));
    for (const row of open) {
      const found = [...datesOf.keys()]
        .filter((id) => !explained.has(id) && covers(id, row))
        .flatMap((id) => firmById.get(id) ?? [])
        .filter((firm) => firm.status === "ACTIVE");
      if (!found.length) continue;
      const tokens = firmTokens(row.name);
      const similar = found.filter(
        (firm) =>
          row.options.some((option) => option.id === firm.id) ||
          firm.tokenSets.some((other) => similarFirmTokens(tokens, other)),
      );
      const picked = similar.length === 1 ? similar[0] : null;
      row.state = picked ? "CHECK" : "CHOOSE";
      row.reason = picked
        ? ALREADY_PLANNED
        : "Takvimde bu günde kayıt var; daha önce yüklediyseniz aynı firmayı seçin";
      row.choice = picked ? { key: row.key, action: "firm", firmId: picked.id } : null;
      const ids = new Set(found.map((firm) => firm.id));
      row.options = [
        ...found.map((firm) => ({
          id: firm.id,
          displayName: firm.displayName,
          name: firm.name,
          expertName: firm.expertName,
          own: firm.own,
        })),
        ...row.options.filter((option) => !ids.has(option.id)),
      ].slice(0, Math.max(MAX_OPTIONS, found.length));
    }
  }

  private matchName(
    key: string,
    written: { name: string; dates: string[]; marks: ExcelCheckCategory[] },
    firms: LoadedFirm[],
    expertId: number,
    manager: boolean,
  ): NameRow {
    const tier = (firm: LoadedFirm) => (firm.own ? 0 : firm.expertId === null ? 1 : 2);
    // Başka uzmanın kendi eklediği firma uzmana gösterilmez
    const visible = (firm: LoadedFirm) => manager || !firm.isPrivate || firm.own || firm.createdById === expertId;
    const option = (firm: LoadedFirm): FirmOption => ({
      id: firm.id,
      displayName: firm.displayName,
      name: firm.name,
      expertName: firm.expertName,
      own: firm.own,
    });
    const base = { key, name: written.name, dates: written.dates, marks: written.marks, sameAs: [], reason: null };

    const matchKey = firmMatchKey(written.name);
    const taken = firms.find((firm) => firm.matchKey === matchKey);
    const canCreate = !taken;

    const exact = firms.filter((firm) => firm.keys.has(key) && visible(firm));
    const active = exact.filter((firm) => firm.status === "ACTIVE").sort((a, b) => tier(a) - tier(b));
    if (active.length) {
      const best = active.filter((firm) => tier(firm) === tier(active[0]));
      const single = best.length === 1;
      return {
        ...base,
        state: single ? (active.length === 1 || tier(best[0]) === 0 ? "MATCHED" : "CHECK") : "CHOOSE",
        reason: active.length > 1 && !(single && tier(best[0]) === 0) ? "Bu adla birden çok firma var" : null,
        choice: single ? { key, action: "firm", firmId: best[0].id } : null,
        options: active.slice(0, MAX_OPTIONS).map(option),
        canCreate,
        sameNameId: taken?.id ?? null,
      };
    }

    const tokens = firmTokens(written.name);
    const similar = firms
      .filter((firm) => firm.status === "ACTIVE" && visible(firm))
      .filter((firm) =>
        firm.tokenSets.some(
          (other) => similarFirmTokens(tokens, other) || isTypoOf(key, other.slice(0, tokens.length).join("")),
        ),
      )
      .sort((a, b) => tier(a) - tier(b) || a.name.length - b.name.length);
    const options = similar.slice(0, MAX_OPTIONS).map(option);

    if (exact.length || (taken && !similar.length)) {
      return {
        ...base,
        state: "CHOOSE",
        reason: exact.length
          ? "Bu firmanın hizmeti bitmiş görünüyor"
          : "Bu firma başka bir uzmanın kendi listesinde; İSG yöneticisi aktarabilir",
        choice: null,
        options,
        canCreate: false,
        sameNameId: (exact[0] ?? (taken && visible(taken) ? taken : undefined))?.id ?? null,
      };
    }
    if (!similar.length) {
      return { ...base, state: "NEW", choice: { key, action: "new" }, options: [], canCreate, sameNameId: null };
    }

    // Tek benzer firma ya da uzmanın kendi listesinde tek benzer: önerilir, kullanıcı bakar.
    // Unvan yazılan adla başlamıyorsa ("SİMİTÇİOĞLU GIDA" ~ "SİMİTÇİ DÜNYASI GIDA")
    // öneri seçili gelmez, yalnız seçenek olarak görünür.
    const strong = (firm: LoadedFirm) =>
      firm.tokenSets.some((other) => {
        const start = other.slice(0, tokens.length).join("");
        return start === tokens.join("") || (key.length >= 5 && other.join("").startsWith(key)) || isTypoOf(key, start);
      });
    const own = similar.filter((firm) => tier(firm) === 0);
    const only = similar.length === 1 ? similar[0] : own.length === 1 ? own[0] : null;
    const suggested = only && strong(only) ? only : null;
    return {
      ...base,
      state: suggested ? "CHECK" : "CHOOSE",
      reason: suggested ? "Ad benziyor" : similar.length === 1 ? "Benzer bir firma var" : "Birden çok benzer firma var",
      choice: suggested ? { key, action: "firm", firmId: suggested.id } : null,
      options,
      canCreate,
      sameNameId: taken?.id ?? null,
    };
  }

  /* ---------- Aktarma ---------- */

  async run(
    actor: IsgActor,
    input: { expertId?: number; month: string; buffer: Buffer; choices: IsgImportChoice[]; list?: boolean; quick?: boolean },
  ) {
    const expertId = await this.isg.resolveExpert(actor, input.expertId);
    const manager = this.isg.canViewAll(actor);
    const { calendar, days } = await this.read(input.buffer, input.month);
    const names = await this.matchNames(actor, expertId, calendar, days);
    const rowByKey = new Map(names.map((row) => [row.key, row]));

    const choices = new Map<string, IsgImportChoice>();
    for (const row of names) {
      const choice = input.quick ? quickChoice(row) : row.choice;
      if (choice) choices.set(row.key, choice);
    }
    for (const choice of input.choices) if (rowByKey.has(choice.key)) choices.set(choice.key, choice);

    const undecided = names.filter((row) => !choices.has(row.key));
    if (undecided.length) {
      throw invalid(
        `${undecided.length} firma için seçim yapılmamış: ${undecided.slice(0, 5).map((row) => row.name).join(", ")}`,
        "ISG_IMPORT_UNDECIDED",
      );
    }

    /** "Aynı firma" zincirini son karara kadar izler */
    const finalChoice = (key: string): Exclude<IsgImportChoice, { action: "same" }> => {
      const seen = new Set<string>();
      let choice = choices.get(key);
      while (choice?.action === "same") {
        if (seen.has(choice.key)) throw invalid(`"${rowByKey.get(key)?.name}" için seçim kendine dönüyor.`);
        seen.add(choice.key);
        choice = choices.get(choice.as);
      }
      if (!choice) throw invalid(`"${rowByKey.get(key)?.name}" için seçilen ad dosyada yok.`);
      return choice;
    };

    const result = await prisma.$transaction(
      async (tx) => {
        // Aynı uzman için iki yükleme aynı anda çalışmasın (çift kayıt olmasın)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(7315, ${expertId}::int)`;

        const firmIds = new Map<string, number | null>();
        const newFirms = new Map<string, { name: string; keys: string[] }>();
        const chosenIds = new Set<number>();
        for (const row of names) {
          const choice = finalChoice(row.key);
          if (choice.action === "skip") firmIds.set(row.key, null);
          else if (choice.action === "firm") {
            firmIds.set(row.key, choice.firmId);
            chosenIds.add(choice.firmId);
          } else {
            const name = (choice.name ?? rowByKey.get(choice.key)!.name).trim().replace(/\s+/g, " ");
            const matchKey = firmMatchKey(name);
            if (matchKey.length < 2) throw invalid(`"${row.name}" için firma adı yazın.`);
            const item = newFirms.get(matchKey) ?? { name, keys: [] };
            item.keys.push(row.key);
            newFirms.set(matchKey, item);
          }
        }

        // Seçilen firmalar
        const chosen = await tx.isgFirm.findMany({
          where: {
            id: { in: [...chosenIds] },
            ...(input.quick ? {} : { status: "ACTIVE" as const }),
            ...(manager
              ? {}
              : {
                  OR: [
                    { isPrivate: false },
                    { expertId },
                    { createdById: expertId },
                    { listedBy: { some: { expertId } } },
                  ],
                }),
          },
          select: {
            id: true,
            name: true,
            shortName: true,
            physicianName: true,
            nicknames: { where: { expertId }, select: { shortName: true } },
          },
        });
        if (chosen.length !== chosenIds.size) {
          throw invalid("Seçilen firmalardan biri artık listede yok. Dosyayı yeniden yükleyin.");
        }
        const physicianOf = new Map(chosen.map((firm) => [firm.id, firm.physicianName]));

        // Yeni firmalar: takvime elle yazılan firmayla aynı kural
        const createdFirmIds: number[] = [];
        if (newFirms.size) {
          const clash = await tx.isgFirm.findFirst({
            where: { matchKey: { in: [...newFirms.keys()] } },
            select: { name: true },
          });
          if (clash) throw invalid(`"${clash.name}" listede zaten var; yeni firma yerine listeden seçin.`);
          const created = await tx.isgFirm.createManyAndReturn({
            data: [...newFirms.entries()].map(([matchKey, firm]) => ({
              // Eşleştirmeden yüklemede ad, uzmanın kendi listesine yazılır; ortak liste kalabalıklaşmaz
              name: firm.name,
              matchKey,
              isPrivate: !manager || !!input.quick,
              // Ekleyen uzmandır (yönetici onun adına yüklese de); bu atama değildir
              createdById: !manager || input.quick ? expertId : actor.id,
            })),
            select: { id: true, matchKey: true },
          });
          for (const firm of created) {
            createdFirmIds.push(firm.id);
            for (const key of newFirms.get(firm.matchKey)!.keys) firmIds.set(key, firm.id);
          }
        }

        // Yükleme atama yapmaz. İstenirse gidilen firmalar uzmanın listesine eklenir;
        // dosyada "farklı uzmanda" işaretli olanlar listeye de girmez
        const elsewhere = new Set(
          names.filter((row) => row.marks.includes("OP_FARKLI_UZMANDA")).map((row) => firmIds.get(row.key)),
        );
        const toList = [
          ...(input.list ? chosen.filter((firm) => !elsewhere.has(firm.id)) : []).map((firm) => firm.id),
          // Yeni açılan firma uzmanın Excel'inden geldi, gittiği firmadır
          ...createdFirmIds,
        ];
        const listedFirmIds = (
          await tx.isgListedFirm.createManyAndReturn({
            data: toList.map((firmId) => ({ expertId, firmId })),
            skipDuplicates: true,
            select: { firmId: true },
          })
        ).map((row) => row.firmId);

        // Takvimde uzmanın Excel'de yazdığı ad görünsün ("ÖZDEKOR", "ÖZDEKOR YAPI İNŞ."
        // değil). Ad yalnız bu uzmanın takvimine yazılır; önceden verdiği ad değişmez.
        const nicknames: { firmId: number; shortName: string }[] = [];
        for (const firm of chosen) {
          if (firm.nicknames.length) continue;
          // Aynı firma birkaç türlü yazılmışsa en çok geçen, hatalı olmayan yazım
          const written = names
            .filter((row) => firmIds.get(row.key) === firm.id && !isMisspelled(row.name, firm.name))
            .sort((a, b) => b.dates.length - a.dates.length)[0];
          const shortName = written && writtenShortName(written.name, firm.name);
          if (!shortName || shortName === displayFirmName(firm)) continue;
          nicknames.push({ firmId: firm.id, shortName });
        }
        await tx.isgFirmNickname.createMany({ data: nicknames.map((row) => ({ ...row, expertId })) });

        // Kayıtlar: takvimde olan yeniden yazılmaz
        const current = await tx.isgCalendarEntry.findMany({
          where: { expertId, date: monthFilter(input.month) },
          select: { date: true, kind: true, firmId: true, note: true, sortOrder: true },
        });
        const workKey = (date: string, kind: string, note: string | null) =>
          `${date}|${kind}|${kind === "OTHER" ? (note ?? "") : ""}`;
        const taken = new Set(
          current.map((entry) =>
            entry.kind === "VISIT"
              ? `${fromDateOnly(entry.date)}|${entry.firmId}`
              : workKey(fromDateOnly(entry.date), entry.kind, entry.note),
          ),
        );
        const lastOrder = new Map<string, number>();
        for (const entry of current) {
          const date = fromDateOnly(entry.date);
          lastOrder.set(date, Math.max(lastOrder.get(date) ?? -1, entry.sortOrder));
        }

        const data: Prisma.IsgCalendarEntryCreateManyInput[] = [];
        const already = new Set<string>();
        let skipped = 0;
        for (const day of days) {
          const own = new Map<string, Prisma.IsgCalendarEntryCreateManyInput>();
          for (const item of day.items) {
            let key: string;
            let firmId: number | null = null;
            if (item.kind === "VISIT") {
              firmId = firmIds.get(compactKey(item.name)) ?? null;
              if (!firmId) {
                skipped += 1;
                continue;
              }
              key = `${day.date}|${firmId}`;
            } else key = workKey(day.date, item.kind, item.note);

            const twin = own.get(key);
            if (twin) {
              // Aynı güne iki kez yazılmış: biri hekimleyse kayıt hekimli kalır
              if (item.withPhysician && !twin.withPhysician) {
                twin.withPhysician = true;
                twin.physicianName = item.physicianName ?? physicianOf.get(firmId!) ?? null;
              }
              continue;
            }
            if (taken.has(key)) {
              already.add(key);
              continue;
            }
            const sortOrder = (lastOrder.get(day.date) ?? -1) + 1;
            lastOrder.set(day.date, sortOrder);
            own.set(key, {
              expertId,
              date: toDateOnly(day.date),
              kind: item.kind,
              firmId,
              withPhysician: item.withPhysician,
              physicianName: item.withPhysician ? (item.physicianName ?? physicianOf.get(firmId!) ?? null) : null,
              note: item.note?.slice(0, 300) ?? null,
              sortOrder,
              createdById: actor.id,
            });
          }
          data.push(...own.values());
        }
        const entries = await tx.isgCalendarEntry.createManyAndReturn({ data, select: { id: true, kind: true } });

        const noteDates = await this.writeDayNotes(tx, expertId, input.month, days);
        const checkNoteIds = await this.writeChecks(tx, actor, expertId, input.month, calendar, days, firmIds);

        return {
          visits: entries.filter((entry) => entry.kind === "VISIT").length,
          dayWorks: entries.filter((entry) => entry.kind !== "VISIT").length,
          existing: already.size,
          skipped,
          createdFirms: createdFirmIds.length,
          checks: checkNoteIds.length,
          shortNames: nicknames.length,
          undo: {
            entryIds: entries.map((entry) => entry.id),
            checkNoteIds,
            createdFirmIds,
            claimedFirmIds: [],
            listedFirmIds,
            noteDates,
            nicknames,
          } satisfies IsgImportUndo,
        };
      },
      { timeout: 30_000 },
    );

    if (result.undo.entryIds.length) await IsgPlanService.touch(expertId, [toDateOnly(`${input.month}-01`)]);
    // Uzmanın eklediği yeni firmalar Kokpit'ten gelenlere benziyorsa uzmana sorulur
    if ((!manager || input.quick) && result.undo.createdFirmIds.length) await this.isg.suggestMatches(result.undo.createdFirmIds);
    return result;
  }

  /** Bölge ve kiminle: takvimde yazılı olan değişmez, yalnız boş olan doldurulur */
  private async writeDayNotes(tx: Prisma.TransactionClient, expertId: number, month: string, days: ExcelDay[]) {
    const current = new Map(
      (await tx.isgDayNote.findMany({ where: { expertId, date: monthFilter(month) } })).map((note) => [
        fromDateOnly(note.date),
        note,
      ]),
    );
    const created: string[] = [];
    for (const day of days) {
      const text = day.region.slice(0, 120);
      const companion = day.companion?.slice(0, 60) ?? null;
      const note = current.get(day.date);
      const date = toDateOnly(day.date);
      if (!note) {
        if (!text && !companion) continue;
        await tx.isgDayNote.create({ data: { expertId, date, text, companion } });
        created.push(day.date);
      } else if ((!note.text && text) || (!note.companion && companion)) {
        await tx.isgDayNote.update({
          where: { expertId_date: { expertId, date } },
          data: { text: note.text || text, companion: note.companion || companion },
        });
      }
    }
    return created;
  }

  /**
   * Takvimin altındaki kontrol tabloları ve yalnız hücre rengiyle verilmiş
   * işaretler. Takvim firmayı bu satırlara göre renklendirir. Ayda birden çok
   * yazılan firmayı Kokpit kendisi mükerrer sayar; onun için satır yazılmaz.
   */
  private async writeChecks(
    tx: Prisma.TransactionClient,
    actor: IsgActor,
    expertId: number,
    month: string,
    calendar: ExcelCalendar,
    days: ExcelDay[],
    firmIds: Map<string, number | null>,
  ) {
    const visits = await tx.isgCalendarEntry.groupBy({
      by: ["firmId"],
      where: { expertId, date: monthFilter(month), kind: "VISIT", status: { not: "MISSED" } },
      _count: { _all: true },
    });
    const repeated = new Set(visits.filter((row) => row._count._all > 1).map((row) => row.firmId));
    const rows = await tx.isgCheckNote.findMany({
      where: { expertId, month },
      select: { id: true, category: true, text: true, firmId: true },
    });

    const data: Prisma.IsgCheckNoteCreateManyInput[] = [];
    for (const check of plannedChecks(calendar, days)) {
      const firmId = check.key ? (firmIds.get(check.key) ?? null) : null;
      if (check.category === "MUKERRER" && firmId && repeated.has(firmId)) continue;
      const same = (row: { category: string; text: string; firmId?: number | null }) =>
        row.category === check.category &&
        ((firmId !== null && row.firmId === firmId) || compactKey(row.text) === compactKey(check.text));
      const current = rows.find(same);
      if (current) {
        // Önceki yüklemede firmaya bağlanamamış satır: bağlanınca takvimde rengi görünür
        if (firmId && !current.firmId) await tx.isgCheckNote.update({ where: { id: current.id }, data: { firmId } });
        continue;
      }
      if (data.some(same)) continue;
      data.push({
        expertId,
        month,
        category: check.category,
        firmId,
        text: check.text,
        note: check.note,
        createdById: actor.id,
      });
    }
    if (!data.length) return [];
    return (await tx.isgCheckNote.createManyAndReturn({ data, select: { id: true } })).map((note) => note.id);
  }

  /* ---------- Geri alma ---------- */

  /** Yalnız bu kişinin yazdığı ve hâlâ "Planlandı" duran kayıtlar silinir */
  async undo(actor: IsgActor, input: { expertId?: number; month: string; undo: IsgImportUndo }) {
    const expertId = await this.isg.resolveExpert(actor, input.expertId);
    const { undo } = input;
    const manager = this.isg.canViewAll(actor);
    const mine = { expertId, createdById: actor.id };
    const deleted = await prisma.$transaction(async (tx) => {
      const removable = { ...mine, id: { in: undo.entryIds }, status: "PLANNED" as const };
      const visited = await tx.isgCalendarEntry.findMany({
        where: { ...removable, firmId: { not: null } },
        select: { firmId: true },
        distinct: ["firmId"],
      });
      const entries = await tx.isgCalendarEntry.deleteMany({ where: removable });
      await tx.isgCheckNote.deleteMany({ where: { ...mine, id: { in: undo.checkNoteIds }, month: input.month } });
      await tx.isgDayNote.deleteMany({
        where: {
          expertId,
          date: { in: undo.noteDates.filter((date) => date.startsWith(input.month)).map(toDateOnly) },
        },
      });
      await tx.isgFirm.deleteMany({
        where: {
          createdById: { in: [actor.id, expertId] },
          id: { in: undo.createdFirmIds },
          customerId: null,
          entries: { none: {} },
        },
      });
      // Toplu yüklemede iki uzmanın ortak firması ilkinin listesine açılır; ikisi de
      // geri alınınca orada boş kalmasın
      await tx.isgFirm.deleteMany({
        where: {
          id: { in: visited.map((entry) => entry.firmId!) },
          isPrivate: true,
          createdById: { not: expertId },
          expertId: null,
          customerId: null,
          entries: { none: {} },
          listedBy: { none: {} },
        },
      });
      // Kısa ad sonradan elle değiştirildiyse kalır
      for (const { firmId, shortName } of undo.nicknames ?? []) {
        await tx.isgFirmNickname.deleteMany({ where: { expertId, firmId, shortName } });
      }
      for (const { firmId, shortName } of undo.shortNames ?? []) {
        await tx.isgFirm.updateMany({
          where: { id: firmId, shortName, ...(manager ? {} : { expertId }) },
          data: { shortName: null },
        });
      }
      await tx.isgListedFirm.deleteMany({
        where: { expertId, firmId: { in: undo.listedFirmIds ?? [] }, firm: { entries: { none: { expertId } } } },
      });
      await tx.isgFirm.updateMany({
        where: { expertId, id: { in: undo.claimedFirmIds }, isPrivate: false, entries: { none: { expertId } } },
        data: { expertId: null },
      });
      return entries.count;
    });
    await IsgPlanService.touch(expertId, [toDateOnly(`${input.month}-01`)]);
    return { deleted };
  }
}

/**
 * Eşleştirmeden yükleme: soru sorulmaz. Yalnız kesin olan firma bağlanır; kalanlar
 * Excel'deki adıyla uzmanın kendi listesine girer, uzman sonra kendisi eşleştirir.
 */
function quickChoice(row: NameRow): IsgImportChoice {
  const { key, choice } = row;
  if (choice?.action === "firm") {
    const own = row.options.some((option) => option.id === choice.firmId && option.own);
    if (row.state === "MATCHED" || own || row.reason === ALREADY_PLANNED) return choice;
  }
  if (row.canCreate) return { key, action: "new" };
  // Aynı adda firma var (hizmeti bitmiş de olabilir): ikincisi açılmaz, ona bağlanır
  return row.sameNameId ? { key, action: "firm", firmId: row.sameNameId } : { key, action: "skip" };
}

/** "EKOPACAK" ~ "EKOPACK AMBALAJ A.Ş.": unvanın başının hatalı yazımı, kısa ad olmaz */
function isMisspelled(written: string, firmName: string): boolean {
  const key = compactKey(written);
  if (compactKey(firmName).startsWith(key)) return false;
  const start = firmTokens(firmName).slice(0, firmTokens(written).length).join("");
  return isTypoOf(key, start);
}

/** Excel'de yazılan ad; kelimeler bitişik yazılmışsa ("ÜMİTPASLANMAZ") unvandaki aralıklarıyla */
function writtenShortName(written: string, firmName: string): string {
  const text = written.trim().replace(/\s+/g, " ");
  const words = firmName.trim().split(/\s+/);
  const count = words.findIndex((_, index) => compactKey(words.slice(0, index + 1).join(" ")) === compactKey(text)) + 1;
  const spaced = count > text.split(" ").length ? words.slice(0, count).join(" ") : text;
  return spaced.slice(0, SHORT_NAME_MAX).trim();
}

type PlannedCheck = {
  category: ExcelCheckCategory;
  text: string;
  note: string | null;
  /** Takvimdeki karşılığı (compactKey); takvimde yoksa null */
  key: string | null;
};

/** Kontrol tablolarının satırları, ardından tabloda olmayıp yalnız renkle işaretlenmiş firmalar */
function plannedChecks(calendar: ExcelCalendar, days: ExcelDay[]): PlannedCheck[] {
  const visits = new Map<string, { name: string; marks: Set<ExcelCheckCategory> }>();
  for (const item of days.flatMap((day) => day.items)) {
    if (item.kind !== "VISIT") continue;
    const visit = visits.get(compactKey(item.name)) ?? { name: item.name, marks: new Set() };
    if (item.mark) visit.marks.add(item.mark);
    visits.set(compactKey(item.name), visit);
  }
  // "TEKNİK PLUS, Plus Plastik mi?" ve "VASİ (ÖZGE + MEHTAP)": firma adı ilk parçadır
  const keyOf = (text: string) => {
    const exact = [text, text.split(/[,(]/)[0]].map(compactKey).find((key) => visits.has(key));
    if (exact) return exact;
    const typos = [...visits.keys()].filter((key) => isTypoOf(key, compactKey(text)));
    return typos.length === 1 ? typos[0] : null;
  };

  const planned: PlannedCheck[] = calendar.checks.map((check) => ({ ...check, key: keyOf(check.text) }));
  for (const [key, visit] of visits) {
    for (const category of visit.marks) {
      if (planned.some((check) => check.category === category && check.key === key)) continue;
      planned.push({ category, text: visit.name, note: null, key });
    }
  }
  // Ayda birden çok yazılan firmayı Kokpit kendisi mükerrer gösterir
  const count = new Map<string, number>();
  for (const day of days) {
    for (const key of new Set(day.items.filter((item) => item.kind === "VISIT").map((item) => compactKey(item.name)))) {
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  }
  return planned.filter((check) => check.category !== "MUKERRER" || !check.key || (count.get(check.key) ?? 0) < 2);
}

function monthFilter(month: string) {
  const start = toDateOnly(`${month}-01`);
  return { gte: start, lt: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)) };
}

function dayLabel(date: string) {
  return toDateOnly(date).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });
}
