import { Router } from "express";

import { prisma } from "../config/env.js";
import {
    authenticate,
    requirePasswordChanged,
    requirePermission,
} from "../middlewares/auth.js";

export const cityRouter = Router();

cityRouter.use(authenticate, requirePasswordChanged);

cityRouter.get(
    "/",
    requirePermission("vehicles:manage", "assignments:manage"),
    async (_req, res, next) => {
        try {
            const cities = await prisma.city.findMany({
                select: {
                    id: true,
                    name: true,
                    plateCode: true,
                },
                orderBy: {
                    plateCode: "asc",
                },
            });

            res.status(200).json({ cities });
        } catch (error) {
            next(error);
        }
    },
);