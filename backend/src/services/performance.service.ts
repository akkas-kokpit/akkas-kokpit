import { prisma } from "../config/env.js";
import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import type {
  KpiPeriodStatus,
  KpiPeriodType,
  PerformanceReviewType,
} from "../generated/prisma/client.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { collectPermissions, PERMISSION_SOURCES } from "../utils/effective-permissions.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";
import {
  MAX_PERIOD_DAYS,
  PERIOD_TYPE_LABELS,
  dayCount,
  monthFactor,
  nameFor,
  parseDay,
  rangeFor,
} from "./performance-period.js";
import { getIstanbulDate } from "./pdks.service.js";
import { AUTO_SOURCES, autoValuesFor, type AutoValues } from "./performance-auto.service.js";
import { punctualityFor } from "./performance-punctuality.service.js";
import { workScoresFor, type WorkScore } from "./performance-work.service.js";

/**
 * Performans değerlendirmesi (aylık karne).
 *
 * Karne dört bileşenden oluşur, hepsi 0-100 puana çevrilir:
 * - KPI / iş hedefleri: kesinleşmiş KpiEvaluation varsa o; yoksa sistem
 *   kayıtlarından günlük rapor, müşteri ziyareti ve teklif (kişinin erişimi
 *   olan bölümlerden; bkz. performance-work.service.ts)
 * - Yönetici: kişinin ekip yöneticisinin aylık değerlendirmesi
 * - Departmanlar arası: başka ekiplerden istenen değerlendirmeler
 * - Öz değerlendirme: kişinin kendisi (varsayılan ağırlığı 0; karşılaştırma için)
 * - Dakiklik: ÇSYS girişlerinden geç kalınan günler (otomatik,
 *   bkz. performance-punctuality.service.ts)
 *
 * Yönetici ve öz değerlendirme formu ortak KPI'lardır: her kriter 0-100
 * puanlanır, kriter ağırlıklarıyla (toplam %100) tek puana çevrilir.
 * Departmanlar arası form 1-5 puanlıdır; 100'e çevirirken puan × 20 alınır.
 * Genel puan, ayarlardaki ağırlıklarla hesaplanır. Verisi olmayan bileşen
 * hesaba katılmaz, kalanların ağırlıkları oranlanır (eksik veri 0 sayılmaz).
 *
 * Kurallar:
 * - KPI'ya tabi personel: "Performansım" (my-performance:view) ya da
 *   "Performans Yönetimi" (kpi:view; ekip yöneticisinde otomatik) izni olanlar.
 *   İzni olmayan kişiye form açılmaz, karnesi çıkmaz (ÇSYS'deki gibi).
 * - Departman = ekip (Team). Kişinin yöneticisi, üyesi olduğu ekibin yöneticisidir.
 * - Ekip yöneticisi olan kişi yönetici ve öz değerlendirmede ortak KPI'lar
 *   yerine yönetici KPI'larıyla (forLeader) puanlanır (criteriaSet = LEADER).
 * - Dönem AÇIK iken formlar doldurulur. Kişi kendi karnesini dönem
 *   kapanınca (KAPANDI / KİLİTLİ) görür.
 * - Departmanlar arası değerlendirme kişinin kendi ekibinden birine verilemez.
 * - Departmanlar arası puan ve yorumlar, en az "peerMinCount" değerlendirme
 *   gelmişse gösterilir ve hep isimsizdir (kimden istendiği görünür, kimin ne
 *   yazdığı görünmez).
 * - Düşük puanda (100'lükte 60 altı, 5'lide 1-2) açıklama zorunludur.
 */

export type PerformanceActor = { id: number; permissions: Permission[] };

const MAX_PEER_REVIEWERS = 10;

/** Formun ölçeği: yönetici ve öz değerlendirme 100'lük, departmanlar arası 5'li */
export const scaleOf = (type: PerformanceReviewType) =>
  type === "PEER" ? 5 : 100;

/** Formdaki tek puanı 0-100'e çevirir */
export const normalize = (value: number, scale: number) =>
  scale === 100 ? value : value * 20;

/** Ölçeğe göre "düşük puan" (açıklama zorunlu) */
export const isLowScore = (value: number, scale: number) =>
  scale === 100 ? value < 60 : value <= 2;
const TREND_PERIODS = 6;

export const fail = (statusCode: number, code: string, message: string) =>
  new AppError(message, { statusCode, code });

export const notFound = (message: string) =>
  fail(HTTP_STATUS.NOT_FOUND, "PERFORMANCE_NOT_FOUND", message);

export const forbidden = (message = "Bu işlem için yetkiniz bulunmuyor.") =>
  fail(HTTP_STATUS.FORBIDDEN, "PERFORMANCE_FORBIDDEN", message);

export const round1 = (value: number) => Math.round(value * 10) / 10;

export const average = (values: number[]): number | null =>
  values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : null;

/** 1-5 ortalamasını 0-100 puana çevirir */
export const toHundred = (value: number | null) =>
  value === null ? null : round1(value * 20);

export const fullName = (user: { firstName: string; lastName: string }) =>
  `${user.firstName} ${user.lastName}`.trim();

export type Person = {
  id: number;
  name: string;
  jobTitle: string | null;
  department: string | null;
};

type TeamInfo = { id: number; name: string; managerId: number };

/** Ekip yapısı: departman, yönetici ve aynı ekipte olma kontrolleri */
export class OrgChart {
  private readonly memberTeams = new Map<number, TeamInfo[]>();
  private readonly managedTeams = new Map<number, TeamInfo[]>();
  private readonly members = new Map<number, number[]>();

  constructor(
    readonly teams: (TeamInfo & { memberIds: number[] })[],
  ) {
    for (const team of teams) {
      const info = { id: team.id, name: team.name, managerId: team.managerId };
      this.members.set(team.id, team.memberIds);
      const managed = this.managedTeams.get(team.managerId) ?? [];
      managed.push(info);
      this.managedTeams.set(team.managerId, managed);
      for (const userId of team.memberIds) {
        const list = this.memberTeams.get(userId) ?? [];
        list.push(info);
        this.memberTeams.set(userId, list);
      }
    }
  }

  /** Üyesi olduğu ilk ekip; hiçbir ekibe üye değilse yönettiği ilk ekip */
  departmentOf(userId: number): string | null {
    return (
      this.memberTeams.get(userId)?.[0]?.name ??
      this.managedTeams.get(userId)?.[0]?.name ??
      null
    );
  }

  /** Kişinin değerlendirmesini yapacak yöneticiler (üyesi olduğu ekiplerin yöneticileri) */
  managersOf(userId: number): number[] {
    return [
      ...new Set(
        (this.memberTeams.get(userId) ?? [])
          .map((team) => team.managerId)
          .filter((id) => id !== userId),
      ),
    ];
  }

  /** Yöneticinin ekiplerindeki üyeler */
  teamMembersOf(managerId: number): Set<number> {
    const result = new Set<number>();
    for (const team of this.managedTeams.get(managerId) ?? []) {
      for (const id of this.members.get(team.id) ?? []) {
        if (id !== managerId) result.add(id);
      }
    }
    return result;
  }

  isManagerOf(managerId: number, userId: number): boolean {
    return this.teamMembersOf(managerId).has(userId);
  }

  isManager(userId: number): boolean {
    return (this.managedTeams.get(userId)?.length ?? 0) > 0;
  }

  /** Kişinin üyesi olduğu ya da yönettiği ekipler */
  teamIdsOf(userId: number): Set<number> {
    return new Set([
      ...(this.memberTeams.get(userId) ?? []).map((team) => team.id),
      ...(this.managedTeams.get(userId) ?? []).map((team) => team.id),
    ]);
  }

  /** Kişinin yönettiği ekipler */
  managedTeamIds(userId: number): Set<number> {
    return new Set((this.managedTeams.get(userId) ?? []).map((team) => team.id));
  }

  /** İki kişi aynı ekipte mi? (üye-üye ya da yönetici-üye) */
  sameDepartment(a: number, b: number): boolean {
    const left = this.teamIdsOf(a);
    for (const id of this.teamIdsOf(b)) if (left.has(id)) return true;
    return false;
  }
}

type ComponentProgress = { total: number; submitted: number };

export type Scorecard = {
  userId: number;
  name: string;
  jobTitle: string | null;
  department: string | null;
  kpiScore: number | null;
  kpiFinalized: boolean;
  /** İş hedefleri ayrıntısı (rapor / ziyaret / teklif); KPI değerlendirmesi varsa o kullanılır */
  work: WorkScore | null;
  /** Kişisel KPI puanı; tanımlıysa İş hedefleri bileşeni budur */
  personalKpi: { score: number | null; measured: number; total: number } | null;
  /**
   * Ortak KPI / yönetici KPI puanı. Yönetici formu gönderildiyse onun puanı
   * (sistem puanları ön dolu gelir), gönderilmediyse sistemden ölçülebilen
   * kriterlerin ağırlıklı ortalaması.
   */
  managerScore: number | null;
  managerSource: "MANAGER" | "SYSTEM" | null;
  peerScore: number | null;
  /** Gelen departmanlar arası değerlendirme sayısı */
  peerCount: number;
  selfScore: number | null;
  /** Dakiklik: 100 − geç gün × kesinti; ÇSYS'ye tabi değilse null */
  punctualityScore: number | null;
  lateDays: number;
  lateMinutes: number;
  overall: number | null;
  progress: {
    manager: ComponentProgress;
    peer: ComponentProgress;
    self: ComponentProgress;
  };
};

type Settings = Awaited<ReturnType<PerformanceService["getSettings"]>>;

export type ReviewAnswerInput = {
  competencyId: number;
  score: number;
  comment?: string | null;
};

export type SaveReviewInput = {
  answers: ReviewAnswerInput[];
  strengths?: string | null;
  improvements?: string | null;
  comment?: string | null;
  submit?: boolean;
};

export type SettingsInput = {
  kpiWeight: number;
  managerWeight: number;
  peerWeight: number;
  selfWeight: number;
  punctualityWeight: number;
  latePenaltyPerDay: number;
  visitTargetMonthly: number;
  offerTargetMonthly: number;
  trialMode: boolean;
  targetScore: number;
  selfReviewEnabled: boolean;
  peerMinCount: number;
  periodType?: KpiPeriodType;
};

export type CreatePeriodInput =
  | { type: KpiPeriodType; startDate: string; endDate?: string; name?: string }
  | { year: number; month: number };

export type CompetencyInput = {
  name: string;
  description?: string | null;
  forManager: boolean;
  forPeer: boolean;
  forSelf: boolean;
  forDepartment?: boolean;
  forLeader?: boolean;
  weight?: number;
  /** Otomatik kaynak (AUTO_SOURCES anahtarı); null: yönetici puanlar */
  systemHint?: string | null;
  sortOrder?: number;
  isActive?: boolean;
};

export const has = (actor: PerformanceActor, permission: Permission) =>
  actor.permissions.includes(permission);

export const cleanText = (value: string | null | undefined) => {
  const text = value?.trim();
  return text ? text : null;
};

export class PerformanceService {
  // ------------------------------------------------------------------
  // Ortak veriler
  // ------------------------------------------------------------------

  async getSettings() {
    return prisma.performanceSetting.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1 },
    });
  }

  async loadOrg(): Promise<OrgChart> {
    const teams = await prisma.team.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        managerId: true,
        members: { select: { userId: true } },
      },
    });
    return new OrgChart(
      teams.map((team) => ({
        id: team.id,
        name: team.name,
        managerId: team.managerId,
        memberIds: team.members.map((member) => member.userId),
      })),
    );
  }

  /**
   * Değerlendirmeye girebilecek kişiler: aktif, çalışıyor, Admin değil ve
   * KPI izni (Performansım ya da Performans Yönetimi) verilmiş
   */
  async loadPeople(org: OrgChart): Promise<Map<number, Person>> {
    const found = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { not: "ADMIN" },
        NOT: { profile: { is: { employmentStatus: "LEFT" } } },
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        ...PERMISSION_SOURCES,
        // İzin hesabı workType ister; unvan da ekranda gösterilir
        profile: {
          select: { workType: true, jobTitle: { select: { nameTr: true } } },
        },
      },
    });
    const users = found.filter((user) => {
      const permissions = collectPermissions(user) as string[];
      return (
        permissions.includes("my-performance:view") ||
        permissions.includes("kpi:view")
      );
    });
    return new Map(
      users.map((user) => [
        user.id,
        {
          id: user.id,
          name: fullName(user),
          jobTitle: user.profile?.jobTitle?.nameTr ?? null,
          department: org.departmentOf(user.id),
        },
      ]),
    );
  }

  async findPeriod(periodId: number) {
    const period = await prisma.kpiPeriod.findUnique({
      where: { id: periodId },
      select: {
        id: true,
        name: true,
        startDate: true,
        endDate: true,
        status: true,
        type: true,
      },
    });
    if (!period) throw notFound("Değerlendirme dönemi bulunamadı.");
    return period;
  }

  assertOpen(status: KpiPeriodStatus) {
    if (status !== "OPEN") {
      throw fail(
        HTTP_STATUS.CONFLICT,
        "PERFORMANCE_PERIOD_NOT_OPEN",
        "Bu dönem kapandı; değerlendirme yapılamaz.",
      );
    }
  }

  serializePeriod(period: {
    id: number;
    name: string;
    startDate: Date;
    endDate: Date;
    status: KpiPeriodStatus;
    type?: KpiPeriodType;
  }) {
    const type = period.type ?? "MONTHLY";
    return {
      id: period.id,
      name: period.name,
      type,
      typeLabel: PERIOD_TYPE_LABELS[type],
      startDate: period.startDate.toISOString().slice(0, 10),
      endDate: period.endDate.toISOString().slice(0, 10),
      /** Aylık hedeflerin çarpanı (3 aylık = 3, haftalık ≈ 0,23) */
      monthFactor: monthFactor(period),
      status: period.status,
    };
  }

  // ------------------------------------------------------------------
  // Karne hesabı
  // ------------------------------------------------------------------

  private overallOf(
    settings: Settings,
    parts: {
      kpi: number | null;
      manager: number | null;
      peer: number | null;
      self: number | null;
      punctuality: number | null;
    },
  ): number | null {
    const weighted = (
      [
        [parts.kpi, settings.kpiWeight],
        [parts.manager, settings.managerWeight],
        [parts.peer, settings.peerWeight],
        [parts.self, settings.selfWeight],
        [parts.punctuality, settings.punctualityWeight],
      ] as [number | null, number][]
    ).filter(
      (item): item is [number, number] => item[0] !== null && item[1] > 0,
    );
    const totalWeight = weighted.reduce((sum, [, weight]) => sum + weight, 0);
    if (!totalWeight) return null;
    return round1(
      weighted.reduce((sum, [score, weight]) => sum + score * weight, 0) /
        totalWeight,
    );
  }

  /** Kişilerin karne kriterleri (yöneticiler LEADER, diğerleri EMPLOYEE) */
  private async criteriaSets() {
    const list = await prisma.performanceCompetency.findMany({
      where: { isActive: true, OR: [{ forManager: true }, { forLeader: true }] },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        description: true,
        weight: true,
        systemHint: true,
        forManager: true,
        forLeader: true,
      },
    });
    return {
      EMPLOYEE: list.filter((item) => item.forManager && !item.forLeader),
      LEADER: list.filter((item) => item.forLeader),
    };
  }

  /**
   * Kişilerin otomatik kaynak puanları. Karne bileşenleri (iş hedefleri,
   * dakiklik, departmanlar arası, kişisel KPI) önceden hesaplanmış olarak verilir.
   */
  async autoValues(
    period: { id: number; startDate: Date; endDate: Date },
    ids: number[],
    org: OrgChart,
    settings: Settings,
    known: {
      work: Map<number, WorkScore>;
      punctuality: Map<number, { score: number | null; lateDays: number } | undefined>;
      peer: Map<number, number | null>;
      personalKpi: Map<number, number | null>;
    },
  ) {
    const leaders = new Map<number, { teamIds: number[]; memberIds: number[] }>();
    for (const id of ids) {
      if (!org.isManager(id)) continue;
      leaders.set(id, {
        teamIds: [...org.managedTeamIds(id)],
        memberIds: [...org.teamMembersOf(id)],
      });
    }
    const work = new Map(known.work);
    const missing = [
      ...new Set([...leaders.values()].flatMap((leader) => leader.memberIds)),
    ].filter((id) => !work.has(id));
    if (missing.length) {
      for (const [id, score] of await workScoresFor(period, missing, settings)) {
        work.set(id, score);
      }
    }
    return autoValuesFor(ids, {
      period,
      peerMinCount: settings.peerMinCount,
      work,
      punctuality: known.punctuality,
      peer: known.peer,
      personalKpi: known.personalKpi,
      leaders,
    });
  }

  /** Kriterlerin sistem puanlarından ağırlıklı puan (ölçülemeyenler düşülür) */
  private systemCriteriaScore(
    criteria: { weight: number; systemHint: string | null }[],
    values: AutoValues | undefined,
  ) {
    let sum = 0;
    let weight = 0;
    for (const item of criteria) {
      const value = item.systemHint ? values?.[item.systemHint]?.value : null;
      if (typeof value !== "number" || item.weight <= 0) continue;
      sum += value * item.weight;
      weight += item.weight;
    }
    return weight ? round1(sum / weight) : null;
  }

  private async buildScorecards(
    periodId: number,
    people: Person[],
    settings: Settings,
  ): Promise<Scorecard[]> {
    return (await this.scoreDetails(periodId, people, settings)).cards;
  }

  /** Karneler ve kişilerin otomatik kaynak puanları */
  private async scoreDetails(
    periodId: number,
    people: Person[],
    settings: Settings,
  ): Promise<{ cards: Scorecard[]; auto: Map<number, AutoValues> }> {
    const ids = people.map((person) => person.id);
    if (!ids.length) return { cards: [], auto: new Map() };

    const period = await prisma.kpiPeriod.findUniqueOrThrow({
      where: { id: periodId },
      select: { id: true, startDate: true, endDate: true, status: true },
    });
    const [reviews, evaluations, punctuality, work, personal, org, criteria] = await Promise.all([
      prisma.performanceReview.findMany({
        where: { periodId, employeeId: { in: ids } },
        select: {
          employeeId: true,
          type: true,
          status: true,
          averageScore: true,
          scoreScale: true,
        },
      }),
      prisma.kpiEvaluation.findMany({
        where: { periodId, userId: { in: ids } },
        select: {
          userId: true,
          totalScore: true,
          finalScore: true,
          status: true,
        },
      }),
      punctualityFor(period, ids, settings.latePenaltyPerDay),
      workScoresFor(period, ids, settings),
      import("./personal-kpi.service.js").then(({ personalKpiService }) =>
        personalKpiService.scores(period, ids),
      ),
      this.loadOrg(),
      this.criteriaSets(),
    ]);

    const kpiByUser = new Map(evaluations.map((item) => [item.userId, item]));

    const parts = new Map(
      people.map((person) => {
        const mine = reviews.filter((review) => review.employeeId === person.id);
        const part = (type: PerformanceReviewType) => {
          const list = mine.filter((review) => review.type === type);
          const scores = list
            .filter(
              (review) =>
                review.status === "SUBMITTED" && review.averageScore !== null,
            )
            .map((review) =>
              normalize(Number(review.averageScore), review.scoreScale),
            );
          const avg = average(scores);
          return {
            progress: { total: list.length, submitted: scores.length },
            score: avg === null ? null : round1(avg),
          };
        };
        const peer = part("PEER");
        return [
          person.id,
          {
            manager: part("MANAGER"),
            peer,
            self: part("SELF"),
            peerScore: peer.progress.submitted >= settings.peerMinCount ? peer.score : null,
          },
        ];
      }),
    );

    const auto = await this.autoValues(period, ids, org, settings, {
      work,
      punctuality,
      peer: new Map(ids.map((id) => [id, parts.get(id)!.peerScore])),
      personalKpi: new Map(ids.map((id) => [id, personal.get(id)?.score ?? null])),
    });

    const cards = people.map((person): Scorecard => {
      const { manager, peer, self, peerScore } = parts.get(person.id)!;

      const evaluation = kpiByUser.get(person.id);
      const kpiRaw = evaluation?.finalScore ?? evaluation?.totalScore ?? null;
      const personWork = work.get(person.id) ?? null;
      const personalKpi = personal.get(person.id) ?? null;
      // Öncelik: eski KPI değerlendirmesi > kişisel KPI'lar > iş hedefleri
      const kpiScore =
        kpiRaw !== null
          ? round1(Number(kpiRaw))
          : (personalKpi?.score ?? personWork?.score ?? null);

      const late = punctuality.get(person.id);

      // Yönetici formu gönderildiyse onun puanı, yoksa sistem puanları
      const systemScore = this.systemCriteriaScore(
        org.isManager(person.id) ? criteria.LEADER : criteria.EMPLOYEE,
        auto.get(person.id),
      );
      const managerScore = manager.score ?? systemScore;
      const managerSource =
        manager.score !== null ? "MANAGER" : systemScore !== null ? "SYSTEM" : null;

      return {
        userId: person.id,
        name: person.name,
        jobTitle: person.jobTitle,
        department: person.department,
        kpiScore,
        kpiFinalized: evaluation?.status === "FINALIZED",
        // İş hedefleri ayrıntısı yalnızca puan ondan geliyorsa (kişisel KPI yoksa)
        work: kpiRaw === null && !personalKpi ? personWork : null,
        personalKpi: kpiRaw === null ? personalKpi : null,
        managerScore,
        managerSource,
        peerScore,
        peerCount: peer.progress.submitted,
        selfScore: self.score,
        punctualityScore: late?.score ?? null,
        lateDays: late?.lateDays ?? 0,
        lateMinutes: late?.lateMinutes ?? 0,
        overall: this.overallOf(settings, {
          kpi: kpiScore,
          manager: managerScore,
          peer: peerScore,
          self: self.score,
          punctuality: late?.score ?? null,
        }),
        progress: {
          manager: manager.progress,
          peer: peer.progress,
          self: self.progress,
        },
      };
    });
    return { cards, auto };
  }

  /** Kişinin son dönemlerdeki genel puanı (yalnızca sonuçları açılmış dönemler) */
  private async trendOf(
    person: Person,
    settings: Settings,
    includeOpen: boolean,
  ) {
    const periods = await prisma.kpiPeriod.findMany({
      where: includeOpen ? {} : { status: { not: "OPEN" } },
      orderBy: { startDate: "desc" },
      take: TREND_PERIODS,
      select: { id: true, name: true, startDate: true },
    });
    const points = [];
    for (const period of periods.reverse()) {
      const [card] = await this.buildScorecards(period.id, [person], settings);
      points.push({
        periodId: period.id,
        name: period.name,
        startDate: period.startDate.toISOString().slice(0, 10),
        overall: card?.overall ?? null,
        managerScore: card?.managerScore ?? null,
        peerScore: card?.peerScore ?? null,
        kpiScore: card?.kpiScore ?? null,
        punctualityScore: card?.punctualityScore ?? null,
      });
    }
    return points;
  }

  /** Kişinin karnesini görebileceği kişiler */
  private visibleEmployees(
    actor: PerformanceActor,
    org: OrgChart,
    people: Map<number, Person>,
  ): { scope: "ALL" | "TEAM" | "NONE"; ids: Set<number> } {
    if (has(actor, "kpi:view-all")) {
      return { scope: "ALL", ids: new Set(people.keys()) };
    }
    const team = [...org.teamMembersOf(actor.id)].filter((id) =>
      people.has(id),
    );
    return team.length
      ? { scope: "TEAM", ids: new Set(team) }
      : { scope: "NONE", ids: new Set() };
  }

  // ------------------------------------------------------------------
  // Dönemler
  // ------------------------------------------------------------------

  async listPeriods() {
    const periods = await prisma.kpiPeriod.findMany({
      orderBy: { startDate: "desc" },
      select: {
        id: true,
        name: true,
        startDate: true,
        endDate: true,
        status: true,
        type: true,
      },
    });
    return periods.map((period) => this.serializePeriod(period));
  }

  /**
   * Yeni dönem. Tip + dönemin içindeki herhangi bir gün verilir; tarih aralığı
   * tipe göre hesaplanır (haftalık: Pazartesi–Pazar, 3 aylık: takvim çeyreği…).
   * Özel tipte bitiş de verilir. Dönemler çakışamaz: aynı gün iki dönemde
   * sayılırsa iş hedefleri ve geç kalma iki kez puanlanırdı.
   */
  async createPeriod(input: CreatePeriodInput) {
    const type: KpiPeriodType = "type" in input ? input.type : "MONTHLY";
    const anchor =
      "type" in input
        ? parseDay(input.startDate)
        : new Date(Date.UTC(input.year, input.month - 1, 1));
    if (!anchor) {
      throw fail(HTTP_STATUS.UNPROCESSABLE_ENTITY, "PERFORMANCE_PERIOD_DATE", "Geçersiz tarih.");
    }

    let startDate: Date;
    let endDate: Date;
    if (type === "CUSTOM") {
      const end = "type" in input && input.endDate ? parseDay(input.endDate) : null;
      if (!end) {
        throw fail(
          HTTP_STATUS.UNPROCESSABLE_ENTITY,
          "PERFORMANCE_PERIOD_DATE",
          "Özel dönem için bitiş tarihi seçin.",
        );
      }
      if (end < anchor) {
        throw fail(
          HTTP_STATUS.UNPROCESSABLE_ENTITY,
          "PERFORMANCE_PERIOD_DATE",
          "Bitiş tarihi başlangıçtan önce olamaz.",
        );
      }
      if (dayCount(anchor, end) > MAX_PERIOD_DAYS) {
        throw fail(
          HTTP_STATUS.UNPROCESSABLE_ENTITY,
          "PERFORMANCE_PERIOD_DATE",
          `Dönem en fazla ${MAX_PERIOD_DAYS} gün olabilir.`,
        );
      }
      startDate = anchor;
      endDate = end;
    } else {
      ({ startDate, endDate } = rangeFor(type, anchor));
    }

    const overlap = await prisma.kpiPeriod.findFirst({
      where: { startDate: { lte: endDate }, endDate: { gte: startDate } },
      select: { name: true },
    });
    if (overlap) {
      throw fail(
        HTTP_STATUS.CONFLICT,
        "PERFORMANCE_PERIOD_EXISTS",
        `Bu tarihler “${overlap.name}” dönemiyle çakışıyor. Dönemler üst üste binemez.`,
      );
    }

    const customName = "type" in input ? input.name?.trim() : undefined;
    try {
      const period = await prisma.kpiPeriod.create({
        data: {
          name: customName || nameFor(type, startDate, endDate),
          type,
          startDate,
          endDate,
          status: "OPEN",
        },
      });
      return this.serializePeriod(period);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw fail(
          HTTP_STATUS.CONFLICT,
          "PERFORMANCE_PERIOD_EXISTS",
          "Bu tarihler için dönem zaten açılmış.",
        );
      }
      throw error;
    }
  }

  /**
   * AÇIK → KAPANDI (sonuçlar kişilere açılır), KAPANDI → AÇIK (yeniden aç),
   * KAPANDI → KİLİTLİ (kalıcı). Kilitli dönem değişmez.
   */
  async changePeriodStatus(periodId: number, status: KpiPeriodStatus) {
    const period = await this.findPeriod(periodId);
    const allowed: Record<KpiPeriodStatus, KpiPeriodStatus[]> = {
      OPEN: ["CLOSED"],
      CLOSED: ["OPEN", "LOCKED"],
      LOCKED: [],
    };
    if (!allowed[period.status].includes(status)) {
      throw fail(
        HTTP_STATUS.CONFLICT,
        "PERFORMANCE_PERIOD_TRANSITION",
        period.status === "LOCKED"
          ? "Kilitli dönem değiştirilemez."
          : "Dönem bu duruma geçirilemez.",
      );
    }
    const updated = await prisma.kpiPeriod.update({
      where: { id: periodId },
      data: {
        status,
        lockedAt: status === "LOCKED" ? new Date() : undefined,
      },
    });
    return this.serializePeriod(updated);
  }

  /**
   * Dönemi başlatır: her ekip üyesine yöneticisinden bir değerlendirme ve
   * (ayar açıksa) herkese öz değerlendirme formu açar. Tekrar çalıştırmak
   * güvenlidir: var olanlara dokunmaz, yeni katılanları ekler.
   */
  async generateReviews(actor: PerformanceActor, periodId: number) {
    const period = await this.findPeriod(periodId);
    this.assertOpen(period.status);
    const [org, settings] = await Promise.all([
      this.loadOrg(),
      this.getSettings(),
    ]);
    const people = await this.loadPeople(org);

    const managerRows: {
      employeeId: number;
      reviewerId: number;
    }[] = [];
    for (const person of people.values()) {
      for (const managerId of org.managersOf(person.id)) {
        if (people.has(managerId)) {
          managerRows.push({ employeeId: person.id, reviewerId: managerId });
        }
      }
    }

    const base = (employeeId: number, reviewerId: number) => ({
      periodId,
      employeeId,
      reviewerId,
      requestedById: actor.id,
      employeeTeam: org.departmentOf(employeeId),
      reviewerTeam: org.departmentOf(reviewerId),
    });

    const managerResult = await prisma.performanceReview.createMany({
      data: managerRows.map((row) => ({
        ...base(row.employeeId, row.reviewerId),
        type: "MANAGER" as const,
        scoreScale: scaleOf("MANAGER"),
        criteriaSet: org.isManager(row.employeeId) ? "LEADER" : "EMPLOYEE",
      })),
      skipDuplicates: true,
    });

    const selfResult = settings.selfReviewEnabled
      ? await prisma.performanceReview.createMany({
          data: [...people.keys()].map((id) => ({
            ...base(id, id),
            type: "SELF" as const,
            scoreScale: scaleOf("SELF"),
            criteriaSet: org.isManager(id) ? "LEADER" : "EMPLOYEE",
          })),
          skipDuplicates: true,
        })
      : { count: 0 };

    const withoutManager = [...people.values()]
      .filter((person) => !org.managersOf(person.id).length)
      .map((person) => person.name);

    return {
      managerReviewsCreated: managerResult.count,
      selfReviewsCreated: selfResult.count,
      withoutManager,
    };
  }

  // ------------------------------------------------------------------
  // Ana ekran
  // ------------------------------------------------------------------

  async dashboard(actor: PerformanceActor, requestedPeriodId?: number) {
    const periods = await this.listPeriods();
    const [org, settings] = await Promise.all([
      this.loadOrg(),
      this.getSettings(),
    ]);
    const people = await this.loadPeople(org);

    const flags = {
      canManage: has(actor, "kpi:manage"),
      canLock: has(actor, "kpi:lock"),
      canViewAll: has(actor, "kpi:view-all"),
      isManager: org.isManager(actor.id),
    };

    const today = getIstanbulDate(new Date());
    const period =
      (requestedPeriodId
        ? periods.find((item) => item.id === requestedPeriodId)
        : undefined) ??
      // Önce bugünü içeren açık dönem, yoksa en yeni açık dönem
      periods.find(
        (item) => item.status === "OPEN" && item.startDate <= today && item.endDate >= today,
      ) ??
      periods.find((item) => item.status === "OPEN") ??
      periods[0];

    if (!period) {
      return {
        periods,
        period: null,
        settings,
        flags,
        tasks: [],
        me: null,
        team: null,
      };
    }

    // Bana atanan formlar
    const taskRows = await prisma.performanceReview.findMany({
      where: { periodId: period.id, reviewerId: actor.id },
      orderBy: [{ status: "asc" }, { type: "asc" }, { id: "asc" }],
      select: {
        id: true,
        type: true,
        status: true,
        submittedAt: true,
        employee: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    const tasks = taskRows.map((row) => ({
      id: row.id,
      type: row.type,
      status: row.status,
      submittedAt: row.submittedAt,
      employee: {
        id: row.employee.id,
        name: fullName(row.employee),
        department: org.departmentOf(row.employee.id),
      },
    }));

    // Benim karnem: dönem kapanınca açılır
    const mePerson = people.get(actor.id);
    let me = null;
    if (mePerson) {
      const [card] = await this.buildScorecards(period.id, [mePerson], settings);
      const released = period.status !== "OPEN";
      me = {
        userId: mePerson.id,
        released,
        progress: card.progress,
        // Geç kalma objektif veridir: dönem sürerken de kişiye gösterilir
        // İş hedefleri de sistem kayıtlarıdır: dönem sürerken görünür
        work: card.work,
        punctuality: {
          score: card.punctualityScore,
          lateDays: card.lateDays,
          lateMinutes: card.lateMinutes,
        },
        scorecard: released ? card : null,
        trend: await this.trendOf(mePerson, settings, false),
      };
    }

    // Ekip / kurum
    const visible = this.visibleEmployees(actor, org, people);
    let team = null;
    if (visible.scope !== "NONE") {
      const list = [...visible.ids]
        .map((id) => people.get(id))
        .filter((person): person is Person => Boolean(person));
      const cards = await this.buildScorecards(period.id, list, settings);

      const byDepartment = new Map<string, Scorecard[]>();
      for (const card of cards) {
        const key = card.department ?? "Departmansız";
        byDepartment.set(key, [...(byDepartment.get(key) ?? []), card]);
      }
      const departments = [...byDepartment.entries()]
        .map(([name, rows]) => {
          const scored = rows
            .map((row) => row.overall)
            .filter((value): value is number => value !== null);
          return {
            name,
            people: rows.length,
            scored: scored.length,
            overall: scored.length ? round1(average(scored)!) : null,
            managerScore: this.avgOf(rows.map((row) => row.managerScore)),
            peerScore: this.avgOf(rows.map((row) => row.peerScore)),
            kpiScore: this.avgOf(rows.map((row) => row.kpiScore)),
            punctualityScore: this.avgOf(rows.map((row) => row.punctualityScore)),
            lateDays: rows.reduce((sum, row) => sum + row.lateDays, 0),
          };
        })
        .sort((a, b) => (b.overall ?? -1) - (a.overall ?? -1));

      const sum = (pick: (card: Scorecard) => ComponentProgress) =>
        cards.reduce(
          (acc, card) => ({
            total: acc.total + pick(card).total,
            submitted: acc.submitted + pick(card).submitted,
          }),
          { total: 0, submitted: 0 },
        );
      const scored = cards.filter((card) => card.overall !== null);

      team = {
        scope: visible.scope,
        rows: cards.sort(
          (a, b) =>
            (b.overall ?? -1) - (a.overall ?? -1) ||
            a.name.localeCompare(b.name, "tr"),
        ),
        departments,
        stats: {
          people: cards.length,
          scored: scored.length,
          average: scored.length
            ? round1(average(scored.map((card) => card.overall!))!)
            : null,
          reachedTarget: scored.filter(
            (card) => card.overall! >= settings.targetScore,
          ).length,
          manager: sum((card) => card.progress.manager),
          peer: sum((card) => card.progress.peer),
          self: sum((card) => card.progress.self),
        },
      };
    }

    return { periods, period, settings, flags, tasks, me, team };
  }

  private avgOf(values: (number | null)[]) {
    const list = values.filter((value): value is number => value !== null);
    return list.length ? round1(average(list)!) : null;
  }

  // ------------------------------------------------------------------
  // Kişi karnesi (ayrıntı)
  // ------------------------------------------------------------------

  async employeeDetail(
    actor: PerformanceActor,
    periodId: number,
    employeeId: number,
  ) {
    const period = await this.findPeriod(periodId);
    const [org, settings] = await Promise.all([
      this.loadOrg(),
      this.getSettings(),
    ]);
    const people = await this.loadPeople(org);
    const person = people.get(employeeId);
    if (!person) throw notFound("Personel bulunamadı.");

    const isSelf = actor.id === employeeId;
    const isManager = org.isManagerOf(actor.id, employeeId);
    const canViewAll = has(actor, "kpi:view-all");
    if (!isSelf && !isManager && !canViewAll) throw forbidden();
    if (isSelf && !isManager && !canViewAll && period.status === "OPEN") {
      throw fail(
        HTTP_STATUS.FORBIDDEN,
        "PERFORMANCE_NOT_RELEASED",
        "Sonuçlarınız dönem kapanınca açılır.",
      );
    }
    const canManageRequests =
      period.status === "OPEN" && (has(actor, "kpi:manage") || isManager);

    const [{ cards, auto }, criteria] = await Promise.all([
      this.scoreDetails(period.id, [person], settings),
      this.criteriaSets(),
    ]);
    const [card] = cards;
    const system = auto.get(employeeId) ?? {};
    const ownCriteria = org.isManager(employeeId) ? criteria.LEADER : criteria.EMPLOYEE;

    const reviews = await prisma.performanceReview.findMany({
      where: { periodId, employeeId },
      orderBy: [{ type: "asc" }, { id: "asc" }],
      select: {
        id: true,
        type: true,
        status: true,
        averageScore: true,
        scoreScale: true,
        strengths: true,
        improvements: true,
        comment: true,
        submittedAt: true,
        reviewerTeam: true,
        reviewer: { select: { id: true, firstName: true, lastName: true } },
        answers: {
          select: {
            competencyId: true,
            competencyName: true,
            score: true,
            comment: true,
          },
        },
      },
    });

    const peerVisible =
      reviews.filter(
        (review) => review.type === "PEER" && review.status === "SUBMITTED",
      ).length >= settings.peerMinCount;
    const submitted = reviews.filter(
      (review) =>
        review.status === "SUBMITTED" &&
        (review.type !== "PEER" || peerVisible),
    );

    // Yetkinlik bazında yönetici / departmanlar arası / öz ortalamaları
    const competencies = new Map<
      number,
      {
        competencyId: number;
        name: string;
        MANAGER: number[];
        PEER: number[];
        SELF: number[];
      }
    >();
    // Kişinin kriterleri her zaman listelenir (sistem puanı formdan önce de görünsün)
    for (const item of ownCriteria) {
      competencies.set(item.id, {
        competencyId: item.id,
        name: item.name,
        MANAGER: [],
        PEER: [],
        SELF: [],
      });
    }
    for (const review of submitted) {
      for (const answer of review.answers) {
        const item = competencies.get(answer.competencyId) ?? {
          competencyId: answer.competencyId,
          name: answer.competencyName,
          MANAGER: [],
          PEER: [],
          SELF: [],
        };
        item[review.type].push(normalize(answer.score, review.scoreScale));
        competencies.set(answer.competencyId, item);
      }
    }
    // Puanlar 0-100. Ağırlık: kriterin şu anki ağırlığı (ortak KPI'lar)
    const weights = new Map(
      (
        await prisma.performanceCompetency.findMany({
          where: { id: { in: [...competencies.keys()] } },
          select: { id: true, weight: true, sortOrder: true, forLeader: true, systemHint: true },
        })
      ).map((item) => [item.id, item]),
    );
    const avg1 = (list: number[]) => {
      const value = average(list);
      return value === null ? null : round1(value);
    };
    const competencyRows = [...competencies.values()]
      .map((item) => ({
        competencyId: item.competencyId,
        name: item.name,
        weight: weights.get(item.competencyId)?.weight ?? 0,
        leader: weights.get(item.competencyId)?.forLeader ?? false,
        sortOrder: weights.get(item.competencyId)?.sortOrder ?? 0,
        manager: avg1(item.MANAGER),
        peer: avg1(item.PEER),
        self: avg1(item.SELF),
        source: weights.get(item.competencyId)?.systemHint ?? null,
        system: (() => {
          const hint = weights.get(item.competencyId)?.systemHint;
          return hint && system[hint] ? system[hint] : null;
        })(),
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    // Yorumlar: yönetici ve öz isimli, departmanlar arası isimsiz
    const feedback = submitted
      .filter(
        (review) => review.strengths || review.improvements || review.comment ||
          review.answers.some((answer) => answer.comment),
      )
      .map((review) => ({
        type: review.type,
        // Departman adı da yazılmaz: tek kişilik departmanda kimliği ele verir
        author:
          review.type === "PEER"
            ? "Başka departmandan bir çalışma arkadaşı"
            : fullName(review.reviewer),
        strengths: review.strengths,
        improvements: review.improvements,
        comment: review.comment,
        answerComments: review.answers
          .filter((answer) => answer.comment)
          .map((answer) => ({
            competency: answer.competencyName,
            score: normalize(answer.score, review.scoreScale),
            comment: answer.comment,
          })),
        submittedAt: review.submittedAt,
      }));
    // Önce yönetici, sonra departmanlar arası, en son öz değerlendirme.
    // İsimsizlik: departmanlar arası yorumlar gönderim sırasıyla eşleşmesin diye karıştırılır.
    const order: Record<PerformanceReviewType, number> = {
      MANAGER: 0,
      PEER: 1,
      SELF: 2,
    };
    const shuffleKey = new Map(feedback.map((item) => [item, Math.random()]));
    feedback.sort(
      (a, b) =>
        order[a.type] - order[b.type] ||
        shuffleKey.get(a)! - shuffleKey.get(b)!,
    );
    for (const item of feedback) {
      if (item.type === "PEER") item.submittedAt = null;
    }

    // Kimden istendi (durumuyla). Kişinin kendisi departmanlar arası
    // değerlendirenleri görmez.
    const requests = isSelf && !isManager && !canViewAll
      ? []
      : reviews.map((review) => ({
          id: review.id,
          type: review.type,
          status: review.status,
          reviewer: {
            id: review.reviewer.id,
            name: fullName(review.reviewer),
            department: org.departmentOf(review.reviewer.id),
          },
          submittedAt: review.submittedAt,
        }));

    const late = (
      await punctualityFor(period, [employeeId], settings.latePenaltyPerDay)
    ).get(employeeId);

    const kpiEvaluation = await prisma.kpiEvaluation.findUnique({
      where: { userId_periodId: { userId: employeeId, periodId } },
      select: {
        status: true,
        items: {
          orderBy: { id: "asc" },
          select: {
            criterionCode: true,
            criterionName: true,
            targetValue: true,
            actualValue: true,
            weight: true,
            score: true,
            isApplicable: true,
          },
        },
      },
    });

    return {
      period: this.serializePeriod(period),
      settings,
      person,
      scorecard: card,
      peerVisible,
      competencies: competencyRows,
      feedback,
      requests,
      canManageRequests,
      punctuality: late
        ? {
            score: late.score,
            checkedDays: late.checkedDays,
            lateDays: late.lateDays,
            lateMinutes: late.lateMinutes,
            days: late.days,
          }
        : null,
      kpi: kpiEvaluation
        ? {
            status: kpiEvaluation.status,
            items: kpiEvaluation.items.map((item) => ({
              code: item.criterionCode,
              name: item.criterionName,
              target: Number(item.targetValue),
              actual: item.actualValue === null ? null : Number(item.actualValue),
              weight: Number(item.weight),
              score: item.score === null ? null : Number(item.score),
              isApplicable: item.isApplicable,
            })),
          }
        : null,
      trend: await this.trendOf(person, settings, !isSelf || isManager || canViewAll),
    };
  }

  // ------------------------------------------------------------------
  // Departmanlar arası değerlendirme istekleri
  // ------------------------------------------------------------------

  async requestPeerReviews(
    actor: PerformanceActor,
    periodId: number,
    employeeId: number,
    reviewerIds: number[],
  ) {
    const period = await this.findPeriod(periodId);
    this.assertOpen(period.status);
    const org = await this.loadOrg();
    const people = await this.loadPeople(org);

    if (!people.has(employeeId)) throw notFound("Personel bulunamadı.");
    if (!has(actor, "kpi:manage") && !org.isManagerOf(actor.id, employeeId)) {
      throw forbidden(
        "Departmanlar arası değerlendirmeyi kişinin yöneticisi ya da İK isteyebilir.",
      );
    }

    const ids = [...new Set(reviewerIds)];
    const existing = await prisma.performanceReview.count({
      where: { periodId, employeeId, type: "PEER" },
    });
    if (existing + ids.length > MAX_PEER_REVIEWERS) {
      throw fail(
        HTTP_STATUS.UNPROCESSABLE_ENTITY,
        "PERFORMANCE_TOO_MANY_PEERS",
        `Bir kişi için en fazla ${MAX_PEER_REVIEWERS} departmanlar arası değerlendirme istenebilir.`,
      );
    }

    const problems: string[] = [];
    for (const id of ids) {
      const reviewer = people.get(id);
      if (!reviewer) problems.push(`#${id}: aktif personel değil`);
      else if (id === employeeId)
        problems.push(`${reviewer.name}: kişi kendini bu formla değerlendiremez`);
      else if (org.sameDepartment(id, employeeId))
        problems.push(`${reviewer.name}: aynı departmanda`);
    }
    if (problems.length) {
      throw new AppError("Bazı kişilerden değerlendirme istenemez.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "PERFORMANCE_INVALID_PEERS",
        errors: problems.map((message) => ({ field: "reviewerIds", message })),
      });
    }

    const result = await prisma.performanceReview.createMany({
      data: ids.map((reviewerId) => ({
        periodId,
        employeeId,
        reviewerId,
        type: "PEER" as const,
        scoreScale: scaleOf("PEER"),
        requestedById: actor.id,
        employeeTeam: org.departmentOf(employeeId),
        reviewerTeam: org.departmentOf(reviewerId),
      })),
      skipDuplicates: true,
    });
    return { created: result.count };
  }

  /** Gönderilmemiş formu geri çeker */
  async deleteReview(actor: PerformanceActor, reviewId: number) {
    const review = await prisma.performanceReview.findUnique({
      where: { id: reviewId },
      select: {
        id: true,
        type: true,
        status: true,
        employeeId: true,
        period: { select: { status: true } },
      },
    });
    if (!review) throw notFound("Değerlendirme bulunamadı.");
    this.assertOpen(review.period.status);
    if (review.status !== "PENDING") {
      throw fail(
        HTTP_STATUS.CONFLICT,
        "PERFORMANCE_REVIEW_SUBMITTED",
        "Gönderilmiş değerlendirme geri alınamaz.",
      );
    }
    const isManager =
      review.type === "PEER" &&
      (await this.loadOrg()).isManagerOf(actor.id, review.employeeId);
    if (!has(actor, "kpi:manage") && !isManager) throw forbidden();

    await prisma.performanceReview.delete({ where: { id: reviewId } });
  }

  // ------------------------------------------------------------------
  // Form doldurma
  // ------------------------------------------------------------------

  private competencyFilter(type: PerformanceReviewType, criteriaSet = "EMPLOYEE") {
    if (type === "PEER") return { forPeer: true };
    if (criteriaSet === "LEADER") return { forLeader: true };
    return type === "MANAGER" ? { forManager: true } : { forSelf: true };
  }

  private async loadOwnReview(actor: PerformanceActor, reviewId: number) {
    const review = await prisma.performanceReview.findUnique({
      where: { id: reviewId },
      select: {
        id: true,
        type: true,
        status: true,
        reviewerId: true,
        scoreScale: true,
        criteriaSet: true,
        employeeTeam: true,
        strengths: true,
        improvements: true,
        comment: true,
        averageScore: true,
        submittedAt: true,
        period: {
          select: {
            id: true,
            name: true,
            startDate: true,
            endDate: true,
            status: true,
            type: true,
          },
        },
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            profile: { select: { jobTitle: { select: { nameTr: true } } } },
          },
        },
        answers: {
          select: { competencyId: true, score: true, autoScore: true, comment: true },
        },
      },
    });
    if (!review || review.reviewerId !== actor.id) {
      throw notFound("Değerlendirme formu bulunamadı.");
    }
    return review;
  }

  private async competenciesFor(
    type: PerformanceReviewType,
    answeredIds: number[],
    criteriaSet = "EMPLOYEE",
  ) {
    return prisma.performanceCompetency.findMany({
      where: {
        OR: [
          { isActive: true, ...this.competencyFilter(type, criteriaSet) },
          { id: { in: answeredIds } },
        ],
      },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        description: true,
        weight: true,
        systemHint: true,
      },
    });
  }

  /**
   * Formda gösterilecek sistem puanları (kriterin otomatik kaynağına göre).
   * Karnedeki hesapla aynıdır.
   */
  private async suggestionsFor(periodId: number, employeeId: number): Promise<AutoValues> {
    const org = await this.loadOrg();
    const [people, settings] = await Promise.all([this.loadPeople(org), this.getSettings()]);
    const person = people.get(employeeId);
    if (!person) return {};
    const { auto } = await this.scoreDetails(periodId, [person], settings);
    return auto.get(employeeId) ?? {};
  }

  async getReview(actor: PerformanceActor, reviewId: number) {
    const review = await this.loadOwnReview(actor, reviewId);
    const competencies = await this.competenciesFor(
      review.type,
      review.answers.map((answer) => answer.competencyId),
      review.criteriaSet,
    );
    const suggestions =
      review.type !== "PEER"
        ? await this.suggestionsFor(review.period.id, review.employee.id)
        : {};
    return {
      id: review.id,
      type: review.type,
      scoreScale: review.scoreScale,
      criteriaSet: review.criteriaSet,
      suggestions,
      status: review.status,
      editable: review.status === "PENDING" && review.period.status === "OPEN",
      period: this.serializePeriod(review.period),
      employee: {
        id: review.employee.id,
        name: fullName(review.employee),
        jobTitle: review.employee.profile?.jobTitle?.nameTr ?? null,
        department: review.employeeTeam,
      },
      competencies,
      answers: review.answers.map((answer) => ({
        ...answer,
        autoScore: answer.autoScore === null ? null : Number(answer.autoScore),
      })),
      strengths: review.strengths,
      improvements: review.improvements,
      comment: review.comment,
      averageScore:
        review.averageScore === null ? null : Number(review.averageScore),
      submittedAt: review.submittedAt,
    };
  }

  async saveReview(
    actor: PerformanceActor,
    reviewId: number,
    input: SaveReviewInput,
  ) {
    const review = await this.loadOwnReview(actor, reviewId);
    this.assertOpen(review.period.status);
    if (review.status !== "PENDING") {
      throw fail(
        HTTP_STATUS.CONFLICT,
        "PERFORMANCE_REVIEW_SUBMITTED",
        "Bu değerlendirme gönderildi; değiştirilemez.",
      );
    }

    const competencies = await this.competenciesFor(
      review.type,
      review.answers.map((answer) => answer.competencyId),
      review.criteriaSet,
    );
    const byId = new Map(competencies.map((item) => [item.id, item]));

    const scale = review.scoreScale;
    // Sistem puanları: yönetici formunda ön dolu gelir; değiştirilirse gerekçe zorunlu
    const suggestions =
      review.type !== "PEER" ? await this.suggestionsFor(review.period.id, review.employee.id) : {};
    const autoOf = (competencyId: number) => {
      const hint = byId.get(competencyId)?.systemHint;
      const value = hint ? suggestions[hint]?.value : null;
      return typeof value === "number" ? value : null;
    };
    const answers = new Map<number, ReviewAnswerInput>();
    for (const answer of input.answers) {
      if (!byId.has(answer.competencyId)) {
        throw fail(
          HTTP_STATUS.UNPROCESSABLE_ENTITY,
          "PERFORMANCE_INVALID_COMPETENCY",
          "Formda olmayan bir yetkinlik gönderildi.",
        );
      }
      const min = scale === 100 ? 0 : 1;
      if (answer.score < min || answer.score > scale) {
        throw fail(
          HTTP_STATUS.UNPROCESSABLE_ENTITY,
          "PERFORMANCE_INVALID_SCORE",
          `Puan ${min}-${scale} arasında olmalı.`,
        );
      }
      answers.set(answer.competencyId, answer);
    }

    if (input.submit) {
      const problems: { field: string; message: string }[] = [];
      for (const competency of competencies) {
        const answer = answers.get(competency.id);
        if (!answer) {
          problems.push({
            field: `answers.${competency.id}`,
            message: `"${competency.name}" puanlanmadı.`,
          });
          continue;
        }
        const auto = autoOf(competency.id);
        // Sistem puanı olduğu gibi kabul edildiyse açıklamayı sistem verir
        const acceptedSystem = auto !== null && answer.score === Math.round(auto);
        if (cleanText(answer.comment)) continue;
        if (isLowScore(answer.score, scale) && !acceptedSystem) {
          problems.push({
            field: `answers.${competency.id}`,
            message: `"${competency.name}" için düşük puanın nedenini yazın.`,
          });
        } else if (review.type === "MANAGER" && auto !== null && !acceptedSystem) {
          problems.push({
            field: `answers.${competency.id}`,
            message: `"${competency.name}" için sistem puanı ${Math.round(auto)}; değiştirdiyseniz gerekçesini yazın.`,
          });
        }
      }
      if (problems.length) {
        throw new AppError("Form eksik.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "PERFORMANCE_REVIEW_INCOMPLETE",
          errors: problems,
        });
      }
    }

    const list = [...answers.values()];
    // 100'lük formda kriter ağırlıklarıyla, 5'li formda düz ortalama
    const weightOf = (id: number) =>
      scale === 100 ? byId.get(id)!.weight : 1;
    const totalWeight = list.reduce(
      (sum, answer) => sum + weightOf(answer.competencyId),
      0,
    );
    const weighted = totalWeight
      ? list.reduce(
          (sum, answer) => sum + answer.score * weightOf(answer.competencyId),
          0,
        ) / totalWeight
      : average(list.map((answer) => answer.score));
    const averageScore =
      input.submit && weighted !== null ? Math.round(weighted * 100) / 100 : null;

    await prisma.$transaction(async (tx) => {
      // Aynı anda iki sekmeden gönderime karşı: yalnızca hâlâ bekleyen form güncellenir
      const updated = await tx.performanceReview.updateMany({
        where: { id: reviewId, status: "PENDING" },
        data: {
          strengths: cleanText(input.strengths),
          improvements: cleanText(input.improvements),
          comment: cleanText(input.comment),
          ...(input.submit
            ? { status: "SUBMITTED", submittedAt: new Date(), averageScore }
            : {}),
        },
      });
      if (updated.count !== 1) {
        throw fail(
          HTTP_STATUS.CONFLICT,
          "PERFORMANCE_REVIEW_SUBMITTED",
          "Bu değerlendirme gönderildi; değiştirilemez.",
        );
      }
      await tx.performanceReviewAnswer.deleteMany({ where: { reviewId } });
      if (list.length) {
        await tx.performanceReviewAnswer.createMany({
          data: list.map((answer) => ({
            reviewId,
            competencyId: answer.competencyId,
            competencyName: byId.get(answer.competencyId)!.name,
            score: answer.score,
            autoScore: autoOf(answer.competencyId),
            comment: cleanText(answer.comment),
          })),
        });
      }
    });

    return this.getReview(actor, reviewId);
  }

  // ------------------------------------------------------------------
  // Kişi seçimi, ayarlar, yetkinlikler
  // ------------------------------------------------------------------

  async listPeople() {
    const org = await this.loadOrg();
    const people = await this.loadPeople(org);
    return [...people.values()];
  }

  async getConfiguration() {
    const [settings, competencies] = await Promise.all([
      this.getSettings(),
      prisma.performanceCompetency.findMany({
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          description: true,
          forManager: true,
          forPeer: true,
          forSelf: true,
          forDepartment: true,
          forLeader: true,
          weight: true,
          systemHint: true,
          sortOrder: true,
          isActive: true,
        },
      }),
    ]);
    return {
      settings,
      competencies,
      autoSources: Object.entries(AUTO_SOURCES).map(([key, item]) => ({ key, ...item })),
    };
  }

  async updateSettings(input: SettingsInput) {
    const total =
      input.kpiWeight +
      input.managerWeight +
      input.peerWeight +
      input.selfWeight +
      input.punctualityWeight;
    if (total !== 100) {
      throw fail(
        HTTP_STATUS.UNPROCESSABLE_ENTITY,
        "PERFORMANCE_WEIGHTS",
        `Ağırlıkların toplamı 100 olmalı (şu an ${total}).`,
      );
    }
    return prisma.performanceSetting.upsert({
      where: { id: 1 },
      update: input,
      create: { id: 1, ...input },
    });
  }

  private assertCompetencyTarget(input: Partial<CompetencyInput>) {
    if (
      input.forManager === false &&
      input.forPeer === false &&
      input.forSelf === false &&
      input.forDepartment === false &&
      input.forLeader !== true
    ) {
      throw fail(
        HTTP_STATUS.UNPROCESSABLE_ENTITY,
        "PERFORMANCE_COMPETENCY_TARGET",
        "Yetkinlik en az bir formda sorulmalı.",
      );
    }
  }

  async createCompetency(input: CompetencyInput) {
    this.assertCompetencyTarget({
      ...input,
      forDepartment: input.forDepartment ?? false,
    });
    const last = await prisma.performanceCompetency.aggregate({
      _max: { sortOrder: true },
    });
    return prisma.performanceCompetency.create({
      data: {
        name: input.name.trim(),
        description: cleanText(input.description),
        forManager: input.forManager,
        forPeer: input.forPeer,
        forSelf: input.forSelf,
        forDepartment: input.forDepartment ?? false,
        forLeader: input.forLeader ?? false,
        weight: input.weight ?? 0,
        systemHint: input.systemHint ?? null,
        sortOrder: input.sortOrder ?? (last._max.sortOrder ?? 0) + 10,
        isActive: input.isActive ?? true,
      },
    });
  }

  async updateCompetency(id: number, input: Partial<CompetencyInput>) {
    const current = await prisma.performanceCompetency.findUnique({
      where: { id },
    });
    if (!current) throw notFound("Yetkinlik bulunamadı.");
    this.assertCompetencyTarget({
      forManager: input.forManager ?? current.forManager,
      forPeer: input.forPeer ?? current.forPeer,
      forSelf: input.forSelf ?? current.forSelf,
      forDepartment: input.forDepartment ?? current.forDepartment,
      forLeader: input.forLeader ?? current.forLeader,
    });
    return prisma.performanceCompetency.update({
      where: { id },
      data: {
        ...input,
        name: input.name?.trim(),
        description:
          input.description === undefined
            ? undefined
            : cleanText(input.description),
      },
    });
  }
}

export const performanceService = new PerformanceService();
