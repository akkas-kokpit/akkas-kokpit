import type { NextFunction, Request, Response } from "express";

import type { VehicleService } from "../services/vehicle.service.js";
import type {
  CreateVehicleInput,
  UpdateVehicleInput,
} from "../types/vehicle.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type VehicleParams = { id: string };

export class VehicleController {
  constructor(private readonly vehicleService: VehicleService) {}

  list = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const vehicles = await this.vehicleService.list();
      res.status(HTTP_STATUS.OK).json({ vehicles });
    } catch (error) {
      next(error);
    }
  };

  create = async (
    req: Request<Record<string, never>, unknown, CreateVehicleInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const vehicle = await this.vehicleService.create(req.body);
      res.status(HTTP_STATUS.CREATED).json({ vehicle });
    } catch (error) {
      next(error);
    }
  };

  update = async (
    req: Request<VehicleParams, unknown, UpdateVehicleInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const vehicle = await this.vehicleService.update(
        Number(req.params.id),
        req.body,
      );
      res.status(HTTP_STATUS.OK).json({ vehicle });
    } catch (error) {
      next(error);
    }
  };
}
