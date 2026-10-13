import type { NextFunction, Request, Response } from "express";

import type { VehicleService } from "../services/vehicle.service.js";
import type {
  AssignVehicleInput,
  CreateVehicleInput,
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

  listAssignableUsers = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const users = await this.vehicleService.listAssignableUsers();

      res.status(HTTP_STATUS.OK).json({ users });
    } catch (error) {
      next(error);
    }
  };

  assign = async (
    req: Request<VehicleParams, unknown, AssignVehicleInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = req.user?.id;

      if (!actorId) {
        throw new Error("Authenticated user information is missing.");
      }

      const result = await this.vehicleService.assign(
        Number(req.params.id),
        req.body.userId,
        actorId,
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  unassign = async (
    req: Request<VehicleParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const vehicle = await this.vehicleService.unassign(Number(req.params.id));

      res.status(HTTP_STATUS.OK).json({ vehicle });
    } catch (error) {
      next(error);
    }
  };
}
