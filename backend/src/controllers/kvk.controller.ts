import type { NextFunction, Request, Response } from "express";

import {
  addKvkNoteBody,
  createKvkExpertBody,
  createKvkFirmBody,
  moveKvkFirmsBody,
  updateKvkExpertBody,
  updateKvkFirmBody,
} from "../schemas/kvk.schema.js";
import type { KvkImportService } from "../services/kvk-import.service.js";
import type { KvkService } from "../services/kvk.service.js";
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

const idOf = (req: Request) => Number(req.params.id);

export class KvkController {
  constructor(
    private readonly service: KvkService,
    private readonly importer: KvkImportService,
  ) {}

  overview = handle(async (_req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.overview());
  });

  sheet = handle(async (_req, res) => {
    res.status(HTTP_STATUS.OK).json({ firms: await this.service.sheet() });
  });

  detail = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json({ firm: await this.service.detail(idOf(req)) });
  });

  /** ?ara=ornek */
  searchCustomers = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json({ customers: await this.service.searchCustomers(String(req.query.ara ?? "")) });
  });

  createFirm = handle(async (req, res) => {
    const firm = await this.service.createFirm(userIdOf(req), createKvkFirmBody.parse(req.body));
    res.status(HTTP_STATUS.CREATED).json({ firm });
  });

  updateFirm = handle(async (req, res) => {
    const firm = await this.service.updateFirm(userIdOf(req), idOf(req), updateKvkFirmBody.parse(req.body));
    res.status(HTTP_STATUS.OK).json({ firm });
  });

  moveFirms = handle(async (req, res) => {
    const { firmIds, expertId } = moveKvkFirmsBody.parse(req.body);
    res.status(HTTP_STATUS.OK).json(await this.service.moveFirms(userIdOf(req), firmIds, expertId));
  });

  addNote = handle(async (req, res) => {
    const firm = await this.service.addNote(userIdOf(req), idOf(req), addKvkNoteBody.parse(req.body).text);
    res.status(HTTP_STATUS.CREATED).json({ firm });
  });

  deleteNote = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json({ firm: await this.service.deleteNote(userIdOf(req), idOf(req)) });
  });

  createExpert = handle(async (req, res) => {
    res.status(HTTP_STATUS.CREATED).json({ expert: await this.service.createExpert(createKvkExpertBody.parse(req.body).name) });
  });

  updateExpert = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json({ expert: await this.service.updateExpert(idOf(req), updateKvkExpertBody.parse(req.body)) });
  });

  /** ?onizleme=1: hiçbir şey yazmadan ne olacağını döner */
  importExcel = handle(async (req, res) => {
    const result = await this.importer.run(userIdOf(req), req.file!.buffer, req.query.onizleme === "1");
    res.status(HTTP_STATUS.OK).json(result);
  });
}
