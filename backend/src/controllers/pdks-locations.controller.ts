import type { NextFunction, Request, Response } from "express";

import {
  createLocation,
  deleteLocation,
  importEnvOffices,
  listLocations,
  updateLocation,
} from "../services/pdks-locations.service.js";

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

const wrap = (fn: (req: Request, res: Response) => Promise<void>): Handler =>
  async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (error) {
      next(error);
    }
  };

/** Hesap Yönetimi > QR Lokasyonları ("pdks:locations" izni rotada kontrol edilir) */
export const pdksLocationsController = {
  list: wrap(async (_req, res) => {
    res.status(200).json({ data: await listLocations() });
  }),
  create: wrap(async (req, res) => {
    res.status(201).json({ data: await createLocation(req.body) });
  }),
  importEnv: wrap(async (_req, res) => {
    res.status(200).json({ data: await importEnvOffices() });
  }),
  update: wrap(async (req, res) => {
    res.status(200).json({ data: await updateLocation(req.params.id, req.body) });
  }),
  remove: wrap(async (req, res) => {
    await deleteLocation(req.params.id);
    res.status(204).end();
  }),
};
