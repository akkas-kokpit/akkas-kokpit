import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  average,
  cleanText,
  fail,
  has,
  notFound,
  performanceService,
  round1,
  toHundred,
  type PerformanceActor,
  type ReviewAnswerInput,
} from "./performance.service.js";

/**
 * Departman puanlama: çalışan, her ay kendi departmanı dışındaki
 * departmanları (ekipleri) birlikte çalışma deneyimine göre puanlar.
 *
 * - Kendi üyesi olduğu ya da yönettiği ekip puanlanamaz.
 * - Dönem AÇIK iken doldurulur; gönderilen puan değişmez.
 * - Sonuçlar isimsizdir ve ekibe en az "peerMinCount" puan gelmişse görünür.
 * - Sonuçları görenler: tüm personeli görenler (kpi:view-all) hepsini,
 *   ekip yöneticisi kendi ekiplerini her zaman, ekip üyeleri kendi ekibini
 *   dönem kapanınca.
 */

type RatingInput = {
  answers: ReviewAnswerInput[];
  comment?: string | null;
  submit?: boolean;
};

export class DepartmentRatingService {
  private async departmentCompetencies(answeredIds: number[] = []) {
    return prisma.performanceCompetency.findMany({
      where: {
        OR: [
          { isActive: true, forDepartment: true },
          { id: { in: answeredIds } },
        ],
      },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      select: { id: true, name: true, description: true },
    });
  }

  /** Puanlayabileceğim departmanlar ve durumları */
  async listForRater(actor: PerformanceActor, periodId: number) {
    const period = await performanceService.findPeriod(periodId);
    const org = await performanceService.loadOrg();
    const own = org.teamIdsOf(actor.id);
    const ratings = await prisma.departmentRating.findMany({
      where: { periodId, raterId: actor.id },
      select: { id: true, teamId: true, status: true, submittedAt: true },
    });
    const byTeam = new Map(ratings.map((rating) => [rating.teamId, rating]));

    return {
      period: performanceService.serializePeriod(period),
      ownDepartment: org.departmentOf(actor.id),
      departments: org.teams
        .filter((team) => !own.has(team.id))
        .map((team) => {
          const rating = byTeam.get(team.id);
          return {
            teamId: team.id,
            name: team.name,
            members: team.memberIds.length + 1,
            ratingId: rating?.id ?? null,
            status: rating?.status ?? null,
            submittedAt: rating?.submittedAt ?? null,
          };
        }),
    };
  }

  /** Formu açar (yoksa oluşturur) */
  async start(actor: PerformanceActor, periodId: number, teamId: number) {
    const period = await performanceService.findPeriod(periodId);
    performanceService.assertOpen(period.status);
    const org = await performanceService.loadOrg();
    const team = org.teams.find((item) => item.id === teamId);
    if (!team) throw notFound("Departman bulunamadı.");
    if (org.teamIdsOf(actor.id).has(teamId)) {
      throw fail(
        HTTP_STATUS.UNPROCESSABLE_ENTITY,
        "DEPARTMENT_RATING_OWN_TEAM",
        "Kendi departmanınızı puanlayamazsınız.",
      );
    }
    const rating = await prisma.departmentRating.upsert({
      where: {
        periodId_raterId_teamId: { periodId, raterId: actor.id, teamId },
      },
      update: {},
      create: {
        periodId,
        raterId: actor.id,
        teamId,
        teamName: team.name,
        raterTeam: org.departmentOf(actor.id),
      },
      select: { id: true },
    });
    return { ratingId: rating.id };
  }

  private async loadOwn(actor: PerformanceActor, ratingId: number) {
    const rating = await prisma.departmentRating.findUnique({
      where: { id: ratingId },
      select: {
        id: true,
        raterId: true,
        teamId: true,
        teamName: true,
        status: true,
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
        answers: {
          select: { competencyId: true, score: true, comment: true },
        },
      },
    });
    if (!rating || rating.raterId !== actor.id) {
      throw notFound("Puanlama formu bulunamadı.");
    }
    return rating;
  }

  /** Değerlendirme formuyla aynı biçimde döner (ekranda aynı form kullanılır) */
  async get(actor: PerformanceActor, ratingId: number) {
    const rating = await this.loadOwn(actor, ratingId);
    const competencies = await this.departmentCompetencies(
      rating.answers.map((answer) => answer.competencyId),
    );
    return {
      id: rating.id,
      type: "DEPARTMENT" as const,
      scoreScale: 5,
      status: rating.status,
      editable: rating.status === "PENDING" && rating.period.status === "OPEN",
      period: performanceService.serializePeriod(rating.period),
      employee: {
        id: rating.teamId ?? 0,
        name: rating.teamName,
        jobTitle: null,
        department: "Departman",
      },
      competencies,
      answers: rating.answers,
      strengths: null,
      improvements: null,
      comment: rating.comment,
      averageScore:
        rating.averageScore === null ? null : Number(rating.averageScore),
      submittedAt: rating.submittedAt,
    };
  }

  async save(actor: PerformanceActor, ratingId: number, input: RatingInput) {
    const rating = await this.loadOwn(actor, ratingId);
    performanceService.assertOpen(rating.period.status);
    if (rating.status !== "PENDING") {
      throw fail(
        HTTP_STATUS.CONFLICT,
        "DEPARTMENT_RATING_SUBMITTED",
        "Bu puanlama gönderildi; değiştirilemez.",
      );
    }
    const competencies = await this.departmentCompetencies(
      rating.answers.map((answer) => answer.competencyId),
    );
    const byId = new Map(competencies.map((item) => [item.id, item]));
    const answers = new Map<number, ReviewAnswerInput>();
    for (const answer of input.answers) {
      if (!byId.has(answer.competencyId)) {
        throw fail(
          HTTP_STATUS.UNPROCESSABLE_ENTITY,
          "PERFORMANCE_INVALID_COMPETENCY",
          "Formda olmayan bir madde gönderildi.",
        );
      }
      if (answer.score < 1 || answer.score > 5) {
        throw fail(
          HTTP_STATUS.UNPROCESSABLE_ENTITY,
          "PERFORMANCE_INVALID_SCORE",
          "Puan 1-5 arasında olmalı.",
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
        } else if (answer.score <= 2 && !cleanText(answer.comment)) {
          problems.push({
            field: `answers.${competency.id}`,
            message: `"${competency.name}" için düşük puanın nedenini yazın.`,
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
    const averageScore = input.submit
      ? Math.round(average(list.map((answer) => answer.score))! * 100) / 100
      : null;

    await prisma.$transaction(async (tx) => {
      const updated = await tx.departmentRating.updateMany({
        where: { id: ratingId, status: "PENDING" },
        data: {
          comment: cleanText(input.comment),
          ...(input.submit
            ? { status: "SUBMITTED", submittedAt: new Date(), averageScore }
            : {}),
        },
      });
      if (updated.count !== 1) {
        throw fail(
          HTTP_STATUS.CONFLICT,
          "DEPARTMENT_RATING_SUBMITTED",
          "Bu puanlama gönderildi; değiştirilemez.",
        );
      }
      await tx.departmentRatingAnswer.deleteMany({ where: { ratingId } });
      if (list.length) {
        await tx.departmentRatingAnswer.createMany({
          data: list.map((answer) => ({
            ratingId,
            competencyId: answer.competencyId,
            competencyName: byId.get(answer.competencyId)!.name,
            score: answer.score,
            comment: cleanText(answer.comment),
          })),
        });
      }
    });

    return this.get(actor, ratingId);
  }

  /** Departmanların aldığı puanlar (görme yetkisine göre süzülür) */
  async results(actor: PerformanceActor, periodId: number) {
    const period = await performanceService.findPeriod(periodId);
    const [org, settings] = await Promise.all([
      performanceService.loadOrg(),
      performanceService.getSettings(),
    ]);

    const viewAll = has(actor, "kpi:view-all");
    const managed = org.managedTeamIds(actor.id);
    const own = org.teamIdsOf(actor.id);
    const visibleTeams = org.teams.filter(
      (team) =>
        viewAll ||
        managed.has(team.id) ||
        (own.has(team.id) && period.status !== "OPEN"),
    );
    if (!visibleTeams.length) {
      return { period: performanceService.serializePeriod(period), minCount: settings.peerMinCount, departments: [] };
    }

    const ratings = await prisma.departmentRating.findMany({
      where: {
        periodId,
        status: "SUBMITTED",
        teamId: { in: visibleTeams.map((team) => team.id) },
      },
      select: {
        teamId: true,
        averageScore: true,
        comment: true,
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

    // Önceki dönemle karşılaştırma
    const previousPeriod = await prisma.kpiPeriod.findFirst({
      where: { startDate: { lt: period.startDate } },
      orderBy: { startDate: "desc" },
      select: { id: true, name: true },
    });
    const previous = previousPeriod
      ? await prisma.departmentRating.groupBy({
          by: ["teamId"],
          where: { periodId: previousPeriod.id, status: "SUBMITTED" },
          _avg: { averageScore: true },
          _count: { _all: true },
        })
      : [];

    const departments = visibleTeams.map((team) => {
      const list = ratings.filter((rating) => rating.teamId === team.id);
      const visible = list.length >= settings.peerMinCount;
      const competencies = new Map<number, { name: string; scores: number[] }>();
      for (const rating of list) {
        for (const answer of rating.answers) {
          const item = competencies.get(answer.competencyId) ?? {
            name: answer.competencyName,
            scores: [],
          };
          item.scores.push(answer.score);
          competencies.set(answer.competencyId, item);
        }
      }
      const comments = visible
        ? list
            .flatMap((rating) => [
              ...(rating.comment ? [rating.comment] : []),
              ...rating.answers
                .filter((answer) => answer.comment)
                .map((answer) => `${answer.competencyName}: ${answer.comment}`),
            ])
            .map((text) => ({ text, key: Math.random() }))
            .sort((a, b) => a.key - b.key)
            .map((item) => item.text)
        : [];
      const prev = previous.find((item) => item.teamId === team.id);
      const prevScore =
        prev && prev._count._all >= settings.peerMinCount && prev._avg.averageScore !== null
          ? toHundred(Number(prev._avg.averageScore))
          : null;
      const score = visible
        ? toHundred(average(list.map((rating) => Number(rating.averageScore))))
        : null;

      return {
        teamId: team.id,
        name: team.name,
        isMine: own.has(team.id),
        count: list.length,
        visible,
        score,
        previousScore: prevScore,
        change: score !== null && prevScore !== null ? round1(score - prevScore) : null,
        competencies: visible
          ? [...competencies.entries()].map(([id, item]) => ({
              competencyId: id,
              name: item.name,
              // 0-100 (1-5 ortalaması × 20)
              average: round1(average(item.scores)! * 20),
            }))
          : [],
        comments,
      };
    });

    departments.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    return {
      period: performanceService.serializePeriod(period),
      previousPeriod: previousPeriod?.name ?? null,
      minCount: settings.peerMinCount,
      departments,
    };
  }
}

export const departmentRatingService = new DepartmentRatingService();
