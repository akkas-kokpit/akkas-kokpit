import type { NextFunction, Request, Response } from "express";

import type { IsgImportService } from "../services/isg-import.service.js";
import type { IsgPlanService } from "../services/isg-plan.service.js";
import type { IsgActor, IsgService } from "../services/isg.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type Handler = (req: Request, res: Response) => Promise<void>;

/** Hataları Express'e ileten ortak sarmalayıcı */
function handle(handler: Handler) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await handler(req, res);
    } catch (error) {
      next(error);
    }
  };
}

function actorOf(req: Request): IsgActor {
  if (!req.user) throw new Error("Authenticated user information is missing.");
  return { id: req.user.id, permissions: req.user.permissions };
}

/** Sorgudaki pozitif tam sayı; yoksa undefined */
function positiveInt(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : undefined;
}

const idOf = (req: Request) => Number(req.params.id);

export class IsgController {
  constructor(
    private readonly service: IsgService,
    private readonly plans: IsgPlanService,
    private readonly importer: IsgImportService,
  ) {}

  experts = handle(async (req, res) => {
    const actor = actorOf(req);
    res.status(HTTP_STATUS.OK).json({
      experts: await this.service.experts(actor, positiveInt(req.query.dahil)),
      canViewAll: this.service.canViewAll(actor),
      canAssign: this.service.canAssign(actor),
      me: actor.id,
    });
  });

  searchPeople = handle(async (req, res) => {
    const people = await this.service.searchPeople(actorOf(req), String(req.query.ara ?? "").slice(0, 80));
    res.status(HTTP_STATUS.OK).json({ people });
  });

  /** ?filtre=mine | unassigned | <uzman no>; yoksa bütün firmalar */
  listFirms = handle(async (req, res) => {
    const raw = String(req.query.filtre ?? "");
    const filter = raw === "mine" || raw === "unassigned" ? raw : positiveInt(raw);
    const [firms, physicians] = await Promise.all([
      this.service.listFirms(actorOf(req), filter),
      this.service.physicianNames(),
    ]);
    res.status(HTTP_STATUS.OK).json({ firms, physicians });
  });

  addToList = handle(async (req, res) => {
    const result = await this.service.addToList(actorOf(req), idOf(req), positiveInt(req.body?.expertId));
    res.status(HTTP_STATUS.OK).json(result);
  });

  removeFromList = handle(async (req, res) => {
    await this.service.removeFromList(actorOf(req), idOf(req), positiveInt(req.query.expertId));
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  setNickname = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.setNickname(actorOf(req), idOf(req), req.body));
  });

  /** ?uzman=<no>; yoksa kendisi */
  listMatches = handle(async (req, res) => {
    const matches = await this.service.listMatches(actorOf(req), positiveInt(req.query.uzman));
    res.status(HTTP_STATUS.OK).json({ matches });
  });

  answerMatch = handle(async (req, res) => {
    res
      .status(HTTP_STATUS.OK)
      .json(await this.service.answerMatch(actorOf(req), idOf(req), req.body.same === true));
  });

  linkFirm = handle(async (req, res) => {
    res
      .status(HTTP_STATUS.OK)
      .json(await this.service.linkFirm(actorOf(req), idOf(req), Number(req.body.officialFirmId)));
  });

  releaseFirm = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.releaseFirm(actorOf(req), idOf(req)));
  });

  searchFirms = handle(async (req, res) => {
    const firms = await this.service.searchFirms(
      actorOf(req),
      String(req.query.q ?? ""),
      positiveInt(req.query.haric),
    );
    res.status(HTTP_STATUS.OK).json({ firms });
  });

  assignFirms = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.assignFirms(actorOf(req), req.body));
  });

  setVisitor = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.setVisitor(actorOf(req), req.body));
  });

  setPhysician = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.setPhysician(actorOf(req), req.body));
  });

  restoreFirms = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.restoreFirms(actorOf(req), req.body));
  });

  osgbImportPreview = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.osgbImportPreview(actorOf(req)));
  });

  importOsgbFirms = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.importOsgbFirms(actorOf(req)));
  });

  createFirms = handle(async (req, res) => {
    const result = await this.service.createFirms(actorOf(req), req.body);
    res.status(HTTP_STATUS.CREATED).json(result);
  });

  updateFirm = handle(async (req, res) => {
    const firm = await this.service.updateFirm(actorOf(req), idOf(req), req.body);
    res.status(HTTP_STATUS.OK).json({ firm });
  });

  deleteFirm = handle(async (req, res) => {
    await this.service.deleteFirm(actorOf(req), idOf(req));
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  calendar = handle(async (req, res) => {
    const result = await this.service.calendar(
      actorOf(req),
      String(req.query.month),
      positiveInt(req.query.expertId),
    );
    res.status(HTTP_STATUS.OK).json(result);
  });

  createEntry = handle(async (req, res) => {
    const entry = await this.service.createEntry(actorOf(req), req.body);
    res.status(HTTP_STATUS.CREATED).json({ entry });
  });

  updateEntry = handle(async (req, res) => {
    const entry = await this.service.updateEntry(actorOf(req), idOf(req), req.body);
    res.status(HTTP_STATUS.OK).json({ entry });
  });

  deleteEntry = handle(async (req, res) => {
    await this.service.deleteEntry(actorOf(req), idOf(req));
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  saveDayNote = handle(async (req, res) => {
    const note = await this.service.saveDayNote(actorOf(req), req.body);
    res.status(HTTP_STATUS.OK).json({ note });
  });

  moveDay = handle(async (req, res) => {
    const result = await this.service.moveDay(actorOf(req), req.body);
    res.status(HTTP_STATUS.OK).json(result);
  });

  copyMonth = handle(async (req, res) => {
    const result = await this.service.copyMonth(actorOf(req), req.body);
    res.status(HTTP_STATUS.OK).json(result);
  });

  importCalendar = handle(async (req, res) => {
    const input = {
      expertId: positiveInt(req.body.expertId),
      month: String(req.body.month),
      buffer: req.file!.buffer,
    };
    if (!req.body.choices) {
      res.status(HTTP_STATUS.OK).json(await this.importer.preview(actorOf(req), input));
      return;
    }
    const result = await this.importer.run(actorOf(req), {
      ...input,
      choices: req.body.choices,
      list: req.body.list === "1",
      quick: req.body.quick === "1",
    });
    res.status(HTTP_STATUS.CREATED).json(result);
  });

  undoImport = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.importer.undo(actorOf(req), req.body));
  });

  addCheckNote = handle(async (req, res) => {
    const note = await this.service.addCheckNote(actorOf(req), req.body);
    res.status(HTTP_STATUS.CREATED).json({ note });
  });

  updateCheckNote = handle(async (req, res) => {
    const note = await this.service.updateCheckNote(actorOf(req), idOf(req), req.body);
    res.status(HTTP_STATUS.OK).json({ note });
  });

  deleteCheckNote = handle(async (req, res) => {
    await this.service.deleteCheckNote(actorOf(req), idOf(req));
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  /* ---------- Plan gönderimi ---------- */

  submitPlan = handle(async (req, res) => {
    const plan = await this.plans.submit(actorOf(req), req.body);
    res.status(HTTP_STATUS.OK).json({ plan });
  });

  overview = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.plans.overview(actorOf(req), String(req.query.month)));
  });

  firmsOverview = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.plans.firmsOverview(actorOf(req), String(req.query.month)));
  });

  unseenCount = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json({ count: await this.plans.unseenCount(actorOf(req)) });
  });

  markSeen = handle(async (req, res) => {
    await this.plans.markSeen(actorOf(req), idOf(req));
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  exportPdf = handle(async (req, res) => {
    const { buffer, fileName } = await this.plans.pdf(
      actorOf(req),
      String(req.query.month),
      positiveInt(req.query.expertId),
    );
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.status(HTTP_STATUS.OK).send(buffer);
  });

  exportExcel = handle(async (req, res) => {
    const { buffer, fileName } = await this.plans.excel(
      actorOf(req),
      String(req.query.month),
      positiveInt(req.query.expertId),
    );
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.status(HTTP_STATUS.OK).send(buffer);
  });
}
