import type { NextFunction, Request, Response } from "express";

import {
  createSpecialDay,
  deleteSpecialDay,
  listSpecialDays,
  upcomingSpecialDaysFor,
  updateSpecialDay,
} from "../services/pdks-special-days.service.js";

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

const wrap = (fn: (req: Request, res: Response) => Promise<void>): Handler =>
  async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (error) {
      next(error);
    }
  };

/** ÇSYS > Özel Çalışma Günleri ("pdks:special-days" izni rotada kontrol edilir) */
export const pdksSpecialDaysController = {
  list: wrap(async (_req, res) => {
    res.status(200).json({ data: await listSpecialDays() });
  }),
  create: wrap(async (req, res) => {
    res.status(201).json({ data: await createSpecialDay(req.body, req.user!.id) });
  }),
  update: wrap(async (req, res) => {
    res.status(200).json({ data: await updateSpecialDay(req.params.id, req.body, req.user!.id) });
  }),
  remove: wrap(async (req, res) => {
    await deleteSpecialDay(req.params.id, req.user!.id);
    res.status(204).end();
  }),
  /** Mesai Takibim: kişinin yaklaşan çalışma günleri */
  mine: wrap(async (req, res) => {
    res.status(200).json({ data: await upcomingSpecialDaysFor(req.user!.id) });
  }),
};
