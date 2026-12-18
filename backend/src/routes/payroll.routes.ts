import { Router } from "express";

import { PAYROLL_PARAMS } from "../constants/payroll-params.js";
import { AppError } from "../errors/app-error.js";
import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import {
  monthlyPayrollSchema,
  severanceSchema,
  type MonthlyPayrollBody,
  type SeveranceBody,
} from "../schemas/payroll.schema.js";
import { money, toFixed2 } from "../services/payroll/money.js";
import {
  calculateMonthlyPayroll,
  calculateSeverance,
  solveGrossForNet,
} from "../services/payroll/payroll-engine.js";

/**
 * Bordro hesaplama (Bordro Hesaplama sayfası). Şimdilik yalnız hesaplar,
 * veritabanına bir şey yazmaz. Kurallar: services/payroll/payroll-engine.ts
 */
export const payrollRouter = Router();

payrollRouter.use(authenticate, requirePasswordChanged, requirePermission("payroll:view"));

/** Motorun bigint tutarlarını "1234.56" metnine çevirir; sayı ve doğru/yanlış aynen kalır */
function serialize<T extends Record<string, unknown>>(result: T) {
  return Object.fromEntries(
    Object.entries(result).map(([key, value]) => [
      key,
      typeof value === "bigint" ? toFixed2(value) : value,
    ]),
  );
}

payrollRouter.get("/params/:year", (req, res, next) => {
  try {
    const p = PAYROLL_PARAMS[Number(req.params.year)];
    if (!p) {
      throw new AppError("Bu yılın bordro parametreleri tanımlı değil.", {
        statusCode: 404,
        code: "PAYROLL_PARAMS_NOT_FOUND",
      });
    }
    res.status(200).json({
      params: {
        minimumWageGross: p.minimumWageGross,
        sgkDailyFloor: p.sgkDailyFloor,
        sgkDailyCeiling: p.sgkDailyCeiling,
        incomeTaxBrackets: p.incomeTaxBrackets,
        severanceCeilings: p.severanceCeilings,
      },
    });
  } catch (error) {
    next(error);
  }
});

payrollRouter.post("/calculate", validate(monthlyPayrollSchema), (req, res, next) => {
  try {
    const body = req.body as MonthlyPayrollBody;
    const base = {
      year: body.year,
      month: body.month,
      premiumDays: body.premiumDays,
      cumulativeTaxBaseBefore: money(body.cumulativeTaxBaseBefore),
      besEnrolled: body.besEnrolled,
      disabilityDegree: body.disabilityDegree,
      treasuryDiscount: body.treasuryDiscount,
    };
    const result =
      body.mode === "gross"
        ? calculateMonthlyPayroll({ ...base, grossEarnings: money(body.amount) })
        : solveGrossForNet(money(body.amount), base);

    res.status(200).json({ result: serialize(result) });
  } catch (error) {
    next(error);
  }
});

payrollRouter.post("/severance", validate(severanceSchema), (req, res, next) => {
  try {
    const body = req.body as SeveranceBody;
    const result = calculateSeverance({
      startDate: body.startDate,
      endDate: body.endDate,
      monthlyGross: money(body.monthlyGross),
      otherPayments: money(body.otherPayments),
      cumulativeTaxBase: money(body.cumulativeTaxBase),
      unpaidLeaveDays: body.unpaidLeaveDays,
      includeSeverance: body.includeSeverance,
      includeNotice: body.includeNotice,
    });

    res.status(200).json({ result: serialize(result) });
  } catch (error) {
    next(error);
  }
});
