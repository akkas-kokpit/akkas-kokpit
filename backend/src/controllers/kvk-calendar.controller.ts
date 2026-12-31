import type { NextFunction, Request, Response } from "express";

import { kvkCalendarQuery, kvkOwnerQuery, listKvkFirmsBody, renameKvkFirmBody, saveKvkCellsBody, seenKvkPlanBody, submitKvkPlanBody } from "../schemas/kvk-calendar.schema.js";
import type { KvkCalendarActor, KvkCalendarService } from "../services/kvk-calendar.service.js";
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

function userIdOf(req: Request): number {
  if (!req.user) throw new Error("Authenticated user information is missing.");
  return req.user.id;
}

function actorOf(req: Request): KvkCalendarActor {
  if (!req.user) throw new Error("Authenticated user information is missing.");
  return { id: req.user.id, permissions: req.user.permissions };
}

function sendFile(res: Response, file: { buffer: Buffer; fileName: string }, type: string) {
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  res.status(HTTP_STATUS.OK).send(file.buffer);
}

export class KvkCalendarController {
  constructor(private readonly service: KvkCalendarService) {}

  private ownerOf(req: Request): number {
    return this.service.ownerOf(actorOf(req), kvkOwnerQuery.parse(req.query).uzman);
  }

  /** ?ay=2026-12&uzman=5 */
  month = handle(async (req, res) => {
    const { ay, uzman } = kvkCalendarQuery.parse(req.query);
    res.status(HTTP_STATUS.OK).json(await this.service.open(actorOf(req), ay, uzman));
  });

  unseenPlans = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json({ count: (await this.service.unseenPlans(actorOf(req))).length });
  });

  markSeen = handle(async (req, res) => {
    const { month, expertId } = seenKvkPlanBody.parse(req.body);
    await this.service.markSeen(actorOf(req), expertId, month);
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  submitPlan = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json({ plan: await this.service.submitPlan(userIdOf(req), submitKvkPlanBody.parse(req.body).month) });
  });

  /** ?ara=ornek */
  searchFirms = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json({ firms: await this.service.searchFirms(String(req.query.ara ?? "")) });
  });

  removeFromList = handle(async (req, res) => {
    await this.service.removeFromList(this.ownerOf(req), Number(req.params.id));
    res.status(HTTP_STATUS.OK).json({ listed: false });
  });

  addToList = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.addToList(this.ownerOf(req), listKvkFirmsBody.parse(req.body).firms));
  });

  rename = handle(async (req, res) => {
    const { shortName } = renameKvkFirmBody.parse(req.body);
    res.status(HTTP_STATUS.OK).json({ firm: await this.service.rename(this.ownerOf(req), Number(req.params.id), shortName) });
  });

  /** Yalnız okur; kayıt ekrandan onaylanınca saveCells ile yapılır */
  readExcel = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.readExcel(this.ownerOf(req), req.file!.buffer));
  });

  exportExcel = handle(async (req, res) => {
    const { ay, uzman } = kvkCalendarQuery.parse(req.query);
    const file = await this.service.excel(this.service.ownerOf(actorOf(req), uzman), ay);
    sendFile(res, file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  });

  exportPdf = handle(async (req, res) => {
    const { ay, uzman } = kvkCalendarQuery.parse(req.query);
    sendFile(res, await this.service.pdf(this.service.ownerOf(actorOf(req), uzman), ay), "application/pdf");
  });

  saveCells = handle(async (req, res) => {
    const { cells } = saveKvkCellsBody.parse(req.body);
    await this.service.saveCells(actorOf(req), cells);
    res.status(HTTP_STATUS.OK).json({ saved: cells.length });
  });
}
