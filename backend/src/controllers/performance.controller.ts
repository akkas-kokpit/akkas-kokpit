import type { NextFunction, Request, Response } from "express";

import { departmentKpiService } from "../services/department-kpi.service.js";
import { departmentRatingService } from "../services/department-rating.service.js";
import { developmentGoalService } from "../services/development-goal.service.js";
import { performanceActivityService } from "../services/performance-activity.service.js";
import { personalKpiService } from "../services/personal-kpi.service.js";
import type {
  PerformanceActor,
  PerformanceService,
} from "../services/performance.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

function actorOf(req: Request): PerformanceActor {
  if (!req.user) {
    throw new Error("Authenticated user information is missing.");
  }
  return { id: req.user.id, permissions: req.user.permissions };
}

const num = (value: unknown) => Number(value);

type Handler = (req: Request, res: Response) => Promise<void>;

/** async hata yakalama sarmalı */
const handle =
  (fn: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (error) {
      next(error);
    }
  };

export class PerformanceController {
  constructor(private readonly service: PerformanceService) {}

  dashboard = handle(async (req, res) => {
    const periodId = req.query.periodId ? num(req.query.periodId) : undefined;
    res
      .status(HTTP_STATUS.OK)
      .json(await this.service.dashboard(actorOf(req), periodId));
  });

  listPeriods = handle(async (_req, res) => {
    res.status(HTTP_STATUS.OK).json({ periods: await this.service.listPeriods() });
  });

  createPeriod = handle(async (req, res) => {
    const period = await this.service.createPeriod(req.body);
    res.status(HTTP_STATUS.CREATED).json({ period });
  });

  changePeriodStatus = handle(async (req, res) => {
    const period = await this.service.changePeriodStatus(
      num(req.params.periodId),
      req.body.status,
    );
    res.status(HTTP_STATUS.OK).json({ period });
  });

  generateReviews = handle(async (req, res) => {
    const result = await this.service.generateReviews(
      actorOf(req),
      num(req.params.periodId),
    );
    res.status(HTTP_STATUS.OK).json(result);
  });

  employeeDetail = handle(async (req, res) => {
    res
      .status(HTTP_STATUS.OK)
      .json(
        await this.service.employeeDetail(
          actorOf(req),
          num(req.params.periodId),
          num(req.params.employeeId),
        ),
      );
  });

  requestPeerReviews = handle(async (req, res) => {
    const result = await this.service.requestPeerReviews(
      actorOf(req),
      num(req.params.periodId),
      req.body.employeeId,
      req.body.reviewerIds,
    );
    res.status(HTTP_STATUS.CREATED).json(result);
  });

  deleteReview = handle(async (req, res) => {
    await this.service.deleteReview(actorOf(req), num(req.params.reviewId));
    res.status(HTTP_STATUS.NO_CONTENT).send();
  });

  getReview = handle(async (req, res) => {
    const review = await this.service.getReview(
      actorOf(req),
      num(req.params.reviewId),
    );
    res.status(HTTP_STATUS.OK).json({ review });
  });

  saveReview = handle(async (req, res) => {
    const review = await this.service.saveReview(
      actorOf(req),
      num(req.params.reviewId),
      req.body,
    );
    res.status(HTTP_STATUS.OK).json({ review });
  });

  listPeople = handle(async (_req, res) => {
    res.status(HTTP_STATUS.OK).json({ people: await this.service.listPeople() });
  });

  getConfiguration = handle(async (_req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.getConfiguration());
  });

  updateSettings = handle(async (req, res) => {
    const settings = await this.service.updateSettings(req.body);
    res.status(HTTP_STATUS.OK).json({ settings });
  });

  createCompetency = handle(async (req, res) => {
    const competency = await this.service.createCompetency(req.body);
    res.status(HTTP_STATUS.CREATED).json({ competency });
  });

  updateCompetency = handle(async (req, res) => {
    const competency = await this.service.updateCompetency(
      num(req.params.competencyId),
      req.body,
    );
    res.status(HTTP_STATUS.OK).json({ competency });
  });

  // Haftalık / aylık iş hareketleri
  activity = handle(async (req, res) => {
    const actor = actorOf(req);
    const userId = req.query.userId ? num(req.query.userId) : actor.id;
    const range = req.query.range === "month" ? "month" : "week";
    res
      .status(HTTP_STATUS.OK)
      .json(await performanceActivityService.activity(actor, userId, range));
  });

  // Departman puanlama
  listDepartmentsToRate = handle(async (req, res) => {
    res
      .status(HTTP_STATUS.OK)
      .json(
        await departmentRatingService.listForRater(
          actorOf(req),
          num(req.params.periodId),
        ),
      );
  });

  startDepartmentRating = handle(async (req, res) => {
    res
      .status(HTTP_STATUS.OK)
      .json(
        await departmentRatingService.start(
          actorOf(req),
          num(req.params.periodId),
          req.body.teamId,
        ),
      );
  });

  getDepartmentRating = handle(async (req, res) => {
    const review = await departmentRatingService.get(
      actorOf(req),
      num(req.params.ratingId),
    );
    res.status(HTTP_STATUS.OK).json({ review });
  });

  saveDepartmentRating = handle(async (req, res) => {
    const review = await departmentRatingService.save(
      actorOf(req),
      num(req.params.ratingId),
      req.body,
    );
    res.status(HTTP_STATUS.OK).json({ review });
  });

  departmentResults = handle(async (req, res) => {
    res
      .status(HTTP_STATUS.OK)
      .json(
        await departmentRatingService.results(
          actorOf(req),
          num(req.params.periodId),
        ),
      );
  });

  // Departman KPI'ları
  departmentKpis = handle(async (req, res) => {
    res
      .status(HTTP_STATUS.OK)
      .json(await departmentKpiService.overview(actorOf(req), num(req.params.periodId)));
  });

  applyKpiTemplate = handle(async (req, res) => {
    await departmentKpiService.applyTemplate(num(req.params.teamId), req.body.key);
    res.status(HTTP_STATUS.NO_CONTENT).send();
  });

  createDepartmentKpi = handle(async (req, res) => {
    const kpi = await departmentKpiService.createKpi(num(req.params.teamId), req.body);
    res.status(HTTP_STATUS.CREATED).json({ id: kpi.id });
  });

  updateDepartmentKpi = handle(async (req, res) => {
    await departmentKpiService.updateKpi(num(req.params.kpiId), req.body);
    res.status(HTTP_STATUS.NO_CONTENT).send();
  });

  saveDepartmentKpiResult = handle(async (req, res) => {
    await departmentKpiService.saveResult(
      actorOf(req),
      num(req.params.kpiId),
      num(req.params.periodId),
      req.body,
    );
    res.status(HTTP_STATUS.NO_CONTENT).send();
  });

  // Kişisel KPI'lar
  personalKpis = handle(async (req, res) => {
    res
      .status(HTTP_STATUS.OK)
      .json(
        await personalKpiService.list(
          actorOf(req),
          num(req.params.periodId),
          num(req.params.employeeId),
        ),
      );
  });

  createPersonalKpi = handle(async (req, res) => {
    const kpi = await personalKpiService.create(actorOf(req), num(req.params.employeeId), req.body);
    res.status(HTTP_STATUS.CREATED).json({ id: kpi.id });
  });

  updatePersonalKpi = handle(async (req, res) => {
    await personalKpiService.update(actorOf(req), num(req.params.kpiId), req.body);
    res.status(HTTP_STATUS.NO_CONTENT).send();
  });

  copyPersonalKpis = handle(async (req, res) => {
    res
      .status(HTTP_STATUS.OK)
      .json(
        await personalKpiService.copyFromDepartment(
          actorOf(req),
          num(req.params.employeeId),
          req.body.teamId,
        ),
      );
  });

  savePersonalKpiResult = handle(async (req, res) => {
    await personalKpiService.saveResult(
      actorOf(req),
      num(req.params.kpiId),
      num(req.params.periodId),
      req.body,
    );
    res.status(HTTP_STATUS.NO_CONTENT).send();
  });

  // Kişisel gelişim hedefi
  listGoals = handle(async (req, res) => {
    const actor = actorOf(req);
    const userId = req.query.userId ? num(req.query.userId) : actor.id;
    res
      .status(HTTP_STATUS.OK)
      .json(await developmentGoalService.list(actor, num(req.params.periodId), userId));
  });

  createGoal = handle(async (req, res) => {
    const actor = actorOf(req);
    const goal = await developmentGoalService.create(
      actor,
      num(req.params.periodId),
      req.body.userId ?? actor.id,
      req.body,
    );
    res.status(HTTP_STATUS.CREATED).json({ id: goal.id });
  });

  updateGoal = handle(async (req, res) => {
    await developmentGoalService.update(actorOf(req), num(req.params.goalId), req.body);
    res.status(HTTP_STATUS.NO_CONTENT).send();
  });

  deleteGoal = handle(async (req, res) => {
    await developmentGoalService.remove(actorOf(req), num(req.params.goalId));
    res.status(HTTP_STATUS.NO_CONTENT).send();
  });
}
