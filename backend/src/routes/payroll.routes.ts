import { Router, type NextFunction, type Request, type Response } from "express";

import { findParameterSet, toYearParams } from "../constants/payroll-params.js";
import { AppError } from "../errors/app-error.js";
import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import {
  adjustmentCreateSchema,
  slipDetailsSchema,
  employerContactSchema,
  reportApproveSchema,
  reportCreateSchema,
  reportIdsSchema,
  reportListSchema,
  parameterCreateSchema,
  parameterDeleteSchema,
  parameterIdSchema,
  parameterListSchema,
  parameterUpdateSchema,
  severanceCreateSchema,
  severanceDefaultsSchema,
  severanceDeleteSchema,
  severanceIdSchema,
  severanceListSchema,
  severancePreviewSchema,
  severanceUpdateSchema,
  reportUpdateSchema,
  sgkScreenSchema,
  sgkSchema,
  sgkDocumentStatusSchema,
  reportFileSchema,
  sgkWorkplaceCreateSchema,
  sgkPersonSchema,
  sgkWorkplaceDeleteSchema,
  sgkWorkplaceUpdateSchema,
  garnishmentCreateSchema,
  garnishmentDeleteSchema,
  garnishmentListSchema,
  garnishmentPaymentSchema,
  garnishmentUpdateSchema,
  adjustmentTypeSchema,
  adjustmentTypeUpdateSchema,
  fisCreateSchema,
  fisDeleteSchema,
  fisListQuerySchema,
  fisUpdateSchema,
  bankExportSchema,
  bankPaymentStatusSchema,
  accountingAccountsSchema,
  accountingVoucherSchema,
  bulkCreateSchema,
  personnelCardSchema,
  recurringCreateSchema,
  recurringDeleteSchema,
  userParamSchema,
  bulkDeleteSchema,
  closePeriodSchema,
  generateTimesheetsSchema,
  idParamSchema,
  monthlyPayrollSchema,
  periodBodySchema,
  periodQuerySchema,
  puantajListQuerySchema,
  severanceSchema,
  timesheetCreateSchema,
  timesheetIdsSchema,
  timesheetApprovalSchema,
  timesheetUpdateSchema,
  wageCardSchema,
  type MonthlyPayrollBody,
  type SeveranceBody,
  paymentDateSchema,
  workplaceSchema,
  viziteConnectSchema,
  viziteContactSchema,
  viziteFetchSchema,
  viziteWorkplaceQuerySchema,
  viziteWorkplaceSchema,
} from "../schemas/payroll.schema.js";
import {
  createGarnishmentPaymentList,
  getGarnishmentPayments,
  type GarnishmentPaymentInput,
} from "../services/payroll/payroll-garnishment-payment.service.js";
import {
  buildAccountingVoucher,
  getAccountingAccounts,
  saveAccountingAccounts,
  type AccountKey,
} from "../services/payroll/payroll-accounting.service.js";
import {
  approveWithVizite,
  closeWithVizite,
  connectVizite,
  disconnectVizite,
  fetchFromVizite,
  saveViziteContact,
  viziteContact,
  viziteStatus,
  type ViziteConnectInput,
  type ViziteFetchInput,
} from "../services/payroll/payroll-vizite.service.js";
import { listWorkplaces, saveWorkplace, setPaymentDate, type WorkplaceInput } from "../services/payroll/payroll-workplace.service.js";
import { money, toFixed2 } from "../services/payroll/money.js";
import {
  createAdjustmentType,
  createFis,
  deleteAdjustmentType,
  deleteFisler,
  getFis,
  listAdjustmentTypes,
  listFisler,
  updateAdjustmentType,
  updateFis,
  type AdjustmentTypeInput,
  type FisInput,
} from "../services/payroll/payroll-adjustment.service.js";
import {
  createGarnishment,
  deleteGarnishments,
  getGarnishment,
  listGarnishments,
  updateGarnishment,
  type GarnishmentInput,
} from "../services/payroll/payroll-garnishment.service.js";
import {
  deleteDocument,
  exportSgk,
  getSgkScreen,
  previewSgk,
  setDocumentStatus,
  type DocumentStatusInput,
  type SgkInput,
} from "../services/payroll/payroll-sgk.service.js";
import { personnelDocumentUpload } from "../middlewares/personnel-document-upload.js";
import {
  createSgkWorkplace,
  deleteSgkWorkplace,
  listSgkPeople,
  listSgkWorkplaces,
  saveSgkPerson,
  updateSgkWorkplace,
  type SgkPersonInput,
  type SgkWorkplaceInput,
} from "../services/payroll/payroll-sgk-workplace.service.js";
import {
  addReportFile,
  createLeaveFromReport,
  deleteReportFile,
  getReportFile,
  createReport,
  deleteReports,
  getEmployerContact,
  listReports,
  saveEmployerContact,
  updateReport,
  type EmployerContactInput,
  type ReportInput,
  type ReportQuery,
} from "../services/payroll/payroll-report.service.js";
import {
  createBankExport,
  getBankPayments,
  getBankScreen,
  setBankPaymentStatus,
  type BankExportInput,
} from "../services/payroll/payroll-bank.service.js";
import {
  createRecurring,
  deleteRecurring,
  getPersonnelCard,
  savePersonnelCard,
  type PersonnelCardInput,
  type RecurringInput,
} from "../services/payroll/payroll-personnel.service.js";
import {
  calculateMonthlyPayroll,
  calculateSeverance,
  solveGrossForNet,
} from "../services/payroll/payroll-engine.js";
import {
  createParameterSet,
  deleteParameterSets,
  getParameterSet,
  listParameterSets,
  updateParameterSet,
  type ParameterSetInput,
} from "../services/payroll/payroll-parameters.service.js";
import {
  createSeverance,
  deleteSeverances,
  getSeverance,
  listSeverances,
  previewSeverance,
  severanceDefaults,
  severanceSlip,
  updateSeverance,
  type SeveranceCalcInput,
  type SeveranceInput,
} from "../services/payroll/payroll-severance.service.js";
import {
  bulkCreateTimesheets,
  bulkDeleteTimesheets,
  calculatePeriod,
  getBulkScreen,
  calculateTimesheets,
  createAdjustments,
  createTimesheet,
  deleteTimesheets,
  getTimesheetCard,
  listPuantajFisleri,
  previewTimesheet,
  deleteAdjustment,
  generateTimesheets,
  getPeriodSummary,
  getSlip,
  getSlipDetails,
  listAdjustments,
  listSlips,
  listTimesheets,
  listWageCards,
  saveWageCard,
  setPeriodClosed,
  setTimesheetsApproved,
  updateTimesheet,
  type AdjustmentInput,
  type BulkDefaults,
  type TimesheetInput,
  type WageCardInput,
} from "../services/payroll/payroll.service.js";

/**
 * Bordro.
 * - "payroll:view": Bordro Hesaplama sayfası (yalnız hesaplar, kayıt tutmaz)
 * - "payroll:manage": Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)
 * Kurallar: services/payroll/payroll.service.ts ve payroll-engine.ts
 */
export const payrollRouter = Router();

payrollRouter.use(authenticate, requirePasswordChanged);

const view = requirePermission("payroll:view");
const manage = requirePermission("payroll:manage");

type Handler = (req: Request, res: Response) => Promise<unknown> | unknown;

/** Hata yakalayan sarmalayıcı: dönen değer JSON olarak gönderilir */
const handle =
  (handler: Handler, status = 200) =>
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await handler(req, res);
        if (result === undefined) res.status(204).end();
        else res.status(status).json(result);
      } catch (error) {
        next(error);
      }
    };

/** Motorun bigint tutarlarını "1234.56" metnine çevirir; sayı ve doğru/yanlış aynen kalır */
function serialize<T extends Record<string, unknown>>(result: T) {
  return Object.fromEntries(
    Object.entries(result).map(([key, value]) => [
      key,
      typeof value === "bigint" ? toFixed2(value) : value,
    ]),
  );
}

function period(req: Request) {
  return { year: Number(req.query.year), month: Number(req.query.month) };
}

// ---------------------------------------------------------------------------
// Hesaplama (Bordro Hesaplama sayfası)
// ---------------------------------------------------------------------------

payrollRouter.get(
  "/params/:year",
  view,
  handle((req) => {
    const set = findParameterSet(Number(req.params.year));
    const p = set ? toYearParams(set, 1) : null;
    if (!p) {
      throw new AppError("Bu yılın bordro parametreleri tanımlı değil.", {
        statusCode: 404,
        code: "PAYROLL_PARAMS_NOT_FOUND",
      });
    }
    return {
      params: {
        minimumWageGross: p.minimumWageGross,
        sgkDailyFloor: p.sgkDailyFloor,
        sgkDailyCeiling: p.sgkDailyCeiling,
        incomeTaxBrackets: p.incomeTaxBrackets,
        severanceCeilings: p.severanceCeilings,
      },
    };
  }),
);

payrollRouter.post(
  "/calculate",
  requirePermission("payroll:view", "payroll:manage"),
  validate(monthlyPayrollSchema),
  handle((req) => {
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
    return { result: serialize(result) };
  }),
);

payrollRouter.post(
  "/severance",
  requirePermission("payroll:view", "payroll:manage"),
  validate(severanceSchema),
  handle((req) => {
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
    return { result: serialize(result) };
  }),
);

// ---------------------------------------------------------------------------
// Bordrolama
// ---------------------------------------------------------------------------

payrollRouter.get("/period", manage, validate(periodQuerySchema), handle((req) => {
  const { year, month } = period(req);
  return getPeriodSummary(year, month);
}));

payrollRouter.post("/period/close", manage, validate(closePeriodSchema), handle((req) => {
  const body = req.body as { year: number; month: number; closed: boolean };
  return setPeriodClosed(body.year, body.month, body.closed, req.user!.id);
}));

payrollRouter.put("/period/payment-date", manage, validate(paymentDateSchema), handle((req) => {
  const body = req.body as { year: number; month: number; paymentDate: string | null };
  return setPaymentDate(body.year, body.month, body.paymentDate);
}));

payrollRouter.get("/workplaces", manage, handle(() => listWorkplaces()));

payrollRouter.put("/workplaces", manage, validate(workplaceSchema), handle((req) =>
  saveWorkplace(req.body as WorkplaceInput, req.user!.id),
));

payrollRouter.get("/wage-cards", manage, handle(() => listWageCards().then((cards) => ({ cards }))));

payrollRouter.put("/wage-cards/:userId", manage, validate(wageCardSchema), handle(async (req) => ({
  card: await saveWageCard(Number(req.params.userId), req.body as WageCardInput, req.user!.id),
})));

payrollRouter.get("/timesheets", manage, validate(periodQuerySchema), handle((req) => {
  const { year, month } = period(req);
  return listTimesheets(year, month);
}));

payrollRouter.post("/timesheets/generate", manage, validate(generateTimesheetsSchema), handle((req) => {
  const body = req.body as { year: number; month: number; overwrite: boolean };
  return generateTimesheets(body.year, body.month, body.overwrite, req.user!.id);
}));

payrollRouter.get("/toplu-puantaj", manage, validate(periodQuerySchema), handle((req) => {
  const { year, month } = period(req);
  return getBulkScreen(year, month);
}));

payrollRouter.post("/toplu-puantaj", manage, validate(bulkCreateSchema), handle((req) => {
  const body = req.body as { year: number; month: number; userIds: number[]; overwrite: boolean; defaults: BulkDefaults };
  return bulkCreateTimesheets(body.year, body.month, body.userIds, body.defaults, body.overwrite, req.user!.id);
}));

payrollRouter.post("/toplu-puantaj/delete", manage, validate(bulkDeleteSchema), handle((req) => {
  const body = req.body as { year: number; month: number; userIds: number[] };
  return bulkDeleteTimesheets(body.year, body.month, body.userIds);
}));

payrollRouter.get("/puantaj-fisleri", manage, validate(puantajListQuerySchema), handle((req) =>
  listPuantajFisleri(Number(req.query.year), req.query.month ? Number(req.query.month) : null),
));

payrollRouter.post("/timesheets", manage, validate(timesheetCreateSchema), handle((req) => {
  const body = req.body as { year: number; month: number; userId: number };
  return createTimesheet(body.year, body.month, body.userId, req.user!.id);
}, 201));

payrollRouter.post("/timesheets/delete", manage, validate(timesheetIdsSchema), handle((req) =>
  deleteTimesheets((req.body as { ids: number[] }).ids),
));

payrollRouter.post("/timesheets/calculate", manage, validate(timesheetIdsSchema), handle((req) =>
  calculateTimesheets((req.body as { ids: number[] }).ids),
));

payrollRouter.post("/timesheets/:id/preview", manage, validate(timesheetUpdateSchema), handle((req) =>
  previewTimesheet(Number(req.params.id), req.body as TimesheetInput),
));

payrollRouter.get("/timesheets/:id/card", manage, validate(idParamSchema), handle((req) =>
  getTimesheetCard(Number(req.params.id)),
));

payrollRouter.post("/timesheets/approval", manage, validate(timesheetApprovalSchema), handle((req) => {
  const body = req.body as { ids: number[]; approved: boolean };
  return setTimesheetsApproved(body.ids, body.approved, req.user!.id);
}));

payrollRouter.put("/timesheets/:id", manage, validate(timesheetUpdateSchema), handle((req) =>
  updateTimesheet(Number(req.params.id), req.body as TimesheetInput, req.user!.id),
));

payrollRouter.get("/adjustments", manage, validate(periodQuerySchema), handle((req) => {
  const { year, month } = period(req);
  return listAdjustments(year, month);
}));

payrollRouter.post("/adjustments", manage, validate(adjustmentCreateSchema), handle(
  (req) => createAdjustments(req.body as AdjustmentInput, req.user!.id),
  201,
));

payrollRouter.delete("/adjustments/:id", manage, validate(idParamSchema), handle(async (req) => {
  await deleteAdjustment(Number(req.params.id));
}));

payrollRouter.post("/run", manage, validate(periodBodySchema), handle((req) => {
  const body = req.body as { year: number; month: number };
  return calculatePeriod(body.year, body.month);
}));

payrollRouter.get("/slips", manage, validate(periodQuerySchema), handle((req) => {
  const { year, month } = period(req);
  return listSlips(year, month);
}));

payrollRouter.post("/slips/details", manage, validate(slipDetailsSchema), handle((req) =>
  getSlipDetails((req.body as { ids: number[] }).ids, req.user!.id),
));

payrollRouter.get("/slips/:id", manage, validate(idParamSchema), handle((req) => getSlip(Number(req.params.id))));

// Personel Kartı (Toplu Puantaj Girişi'nde çift tıklayınca)
payrollRouter.get("/personnel/:userId", manage, validate(userParamSchema), handle((req) =>
  getPersonnelCard(Number(req.params.userId)),
));

payrollRouter.put("/personnel/:userId", manage, validate(personnelCardSchema), handle((req) =>
  savePersonnelCard(Number(req.params.userId), req.body as PersonnelCardInput, req.user!.id),
));

payrollRouter.post("/personnel/:userId/recurring", manage, validate(recurringCreateSchema), handle((req) =>
  createRecurring(Number(req.params.userId), req.body as RecurringInput, req.user!.id),
201));

payrollRouter.delete("/personnel/:userId/recurring/:id", manage, validate(recurringDeleteSchema), handle((req) =>
  deleteRecurring(Number(req.params.userId), Number(req.params.id)),
));

// Banka Maaş Ödeme Listesi (IBAN ve TC içerir; erişim SensitiveAccessLog'a yazılır)
payrollRouter.get("/bank", manage, validate(periodQuerySchema), handle((req) => {
  const { year, month } = period(req);
  return getBankScreen(year, month);
}));

// Muhasebe fişi
payrollRouter.get("/accounting/accounts", manage, handle(() => getAccountingAccounts()));

payrollRouter.put("/accounting/accounts", manage, validate(accountingAccountsSchema), handle((req) =>
  saveAccountingAccounts((req.body as { accounts: Array<{ key: AccountKey; code: string; name: string }> }).accounts, req.user!.id),
));

payrollRouter.post("/accounting/voucher", manage, validate(accountingVoucherSchema), handle((req) => {
  const body = req.body as { year: number; month: number; markExported: boolean };
  return buildAccountingVoucher(body.year, body.month, body.markExported);
}));

payrollRouter.get("/bank/payments", manage, validate(periodQuerySchema), handle((req) => {
  const { year, month } = period(req);
  return getBankPayments(year, month);
}));

payrollRouter.post("/bank/payments/status", manage, validate(bankPaymentStatusSchema), handle((req) =>
  setBankPaymentStatus(req.body as Parameters<typeof setBankPaymentStatus>[0], req.user!.id),
));

payrollRouter.post("/bank/export", manage, validate(bankExportSchema), handle((req) =>
  createBankExport(req.body as BankExportInput, req.user!.id),
201));

// Ek Ödeme ve Kesinti Fişleri (DİA PER1300)
payrollRouter.get("/fisler", manage, validate(fisListQuerySchema), handle((req) => listFisler(Number(req.query.year))));

payrollRouter.get("/fisler/:id", manage, validate(idParamSchema), handle((req) => getFis(Number(req.params.id))));

payrollRouter.post("/fisler", manage, validate(fisCreateSchema), handle((req) =>
  createFis(req.body as FisInput, req.user!.id),
201));

payrollRouter.put("/fisler/:id", manage, validate(fisUpdateSchema), handle((req) =>
  updateFis(Number(req.params.id), req.body as FisInput, req.user!.id),
));

payrollRouter.post("/fisler/delete", manage, validate(fisDeleteSchema), handle((req) =>
  deleteFisler((req.body as { ids: number[] }).ids),
));

payrollRouter.get("/fis-turleri", manage, handle(() => listAdjustmentTypes()));

payrollRouter.post("/fis-turleri", manage, validate(adjustmentTypeSchema), handle((req) =>
  createAdjustmentType(req.body as AdjustmentTypeInput),
201));

payrollRouter.put("/fis-turleri/:id", manage, validate(adjustmentTypeUpdateSchema), handle((req) =>
  updateAdjustmentType(Number(req.params.id), req.body as AdjustmentTypeInput),
));

payrollRouter.delete("/fis-turleri/:id", manage, validate(idParamSchema), handle((req) =>
  deleteAdjustmentType(Number(req.params.id)),
));

// Personel İcra/Nafaka Takibi (DİA PER1090)
// İcra/nafaka ödeme listesi ("/icra/:id"den önce)
payrollRouter.get("/icra/payments", manage, validate(periodQuerySchema), handle((req) => {
  const { year, month } = period(req);
  return getGarnishmentPayments(year, month);
}));

payrollRouter.post("/icra/payments", manage, validate(garnishmentPaymentSchema), handle((req) =>
  createGarnishmentPaymentList(req.body as GarnishmentPaymentInput, req.user!.id),
));

payrollRouter.get("/icra", manage, validate(garnishmentListSchema), handle((req) =>
  listGarnishments((req.query.status as "active" | "closed" | "all" | undefined) ?? "active"),
));

payrollRouter.get("/icra/:id", manage, validate(idParamSchema), handle((req) => getGarnishment(Number(req.params.id))));

payrollRouter.post("/icra", manage, validate(garnishmentCreateSchema), handle((req) =>
  createGarnishment(req.body as GarnishmentInput, req.user!.id),
201));

payrollRouter.put("/icra/:id", manage, validate(garnishmentUpdateSchema), handle((req) =>
  updateGarnishment(Number(req.params.id), req.body as GarnishmentInput, req.user!.id),
));

payrollRouter.post("/icra/delete", manage, validate(garnishmentDeleteSchema), handle((req) =>
  deleteGarnishments((req.body as { ids: number[] }).ids),
));

// E-Bildirge Hazırlama (dosyada TC kimlik no var; erişim SensitiveAccessLog'a yazılır)
payrollRouter.get("/e-bildirge", manage, validate(sgkScreenSchema), handle((req) => {
  const { year, month } = period(req);
  return getSgkScreen(year, month);
}));

payrollRouter.post("/e-bildirge/preview", manage, validate(sgkSchema), handle((req) => previewSgk(req.body as SgkInput)));

payrollRouter.post("/e-bildirge/export", manage, validate(sgkSchema), handle((req) =>
  exportSgk(req.body as SgkInput, req.user!.id),
201));

payrollRouter.put("/e-bildirge/belgeler/:id/durum", manage, validate(sgkDocumentStatusSchema), handle((req) =>
  setDocumentStatus(Number(req.params.id), req.body as DocumentStatusInput, req.user!.id),
));

payrollRouter.delete("/e-bildirge/belgeler/:id", manage, validate(idParamSchema), handle((req) =>
  deleteDocument(Number(req.params.id)),
));

// SGK işyerleri (E-Bildirge belgesi işyeri sicil numarasına göre verilir)
payrollRouter.get("/sgk-isyerleri", manage, handle(() => listSgkWorkplaces()));

payrollRouter.post("/sgk-isyerleri", manage, validate(sgkWorkplaceCreateSchema), handle((req) =>
  createSgkWorkplace(req.body as SgkWorkplaceInput, req.user!.id),
201));

payrollRouter.put("/sgk-isyerleri/:id", manage, validate(sgkWorkplaceUpdateSchema), handle((req) =>
  updateSgkWorkplace(Number(req.params.id), req.body as SgkWorkplaceInput, req.user!.id),
));

payrollRouter.delete("/sgk-isyerleri/:id", manage, validate(sgkWorkplaceDeleteSchema), handle((req) =>
  deleteSgkWorkplace(Number(req.params.id)),
));

// Personel SGK Bilgileri (E-Bildirge): işyeri, belge türü, kanun no, meslek kodu
payrollRouter.get("/sgk-personel", manage, handle(() => listSgkPeople()));

payrollRouter.put("/sgk-personel/:userId", manage, validate(sgkPersonSchema), handle((req) =>
  saveSgkPerson(Number(req.params.userId), req.body as SgkPersonInput, req.user!.id),
));

// Personel Rapor Sorgulama (DİA PER6000)
// Personel Parametreleri (DİA PER3000 / PER3001): bordronun yasal rakamları
payrollRouter.get("/parametreler", manage, validate(parameterListSchema), handle((req) => {
  const q = req.query as Record<string, string | undefined>;
  return listParameterSets({
    companyId: q.companyId === undefined || q.companyId === "" ? undefined : Number(q.companyId),
    status: (q.status ?? "active") as "active" | "passive" | "all",
    year: q.year ? Number(q.year) : undefined,
  });
}));
payrollRouter.post("/parametreler/delete", manage, validate(parameterDeleteSchema), handle((req) =>
  deleteParameterSets((req.body as { ids: number[] }).ids, req.user!.id),
));
payrollRouter.get("/parametreler/:id", manage, validate(parameterIdSchema), handle((req) => getParameterSet(Number(req.params.id))));
payrollRouter.post("/parametreler", manage, validate(parameterCreateSchema), handle((req) =>
  createParameterSet(req.body as ParameterSetInput, req.user!.id),
201));
payrollRouter.put("/parametreler/:id", manage, validate(parameterUpdateSchema), handle((req) =>
  updateParameterSet(Number(req.params.id), req.body as ParameterSetInput, req.user!.id),
));

// Kıdem, İhbar Tazminatı Fişleri (DİA PER1030 / PER1031)
payrollRouter.get("/kidem-ihbar", manage, validate(severanceListSchema), handle((req) => {
  const q = req.query as Record<string, string | undefined>;
  return listSeverances(Number(q.year), q.companyId === undefined || q.companyId === "" ? null : Number(q.companyId));
}));
payrollRouter.get("/kidem-ihbar/bilgiler/:userId", manage, validate(severanceDefaultsSchema), handle((req) =>
  severanceDefaults(Number(req.params.userId), (req.query as Record<string, string | undefined>).endDate || undefined),
));
payrollRouter.post("/kidem-ihbar/hesapla", manage, validate(severancePreviewSchema), handle((req) =>
  previewSeverance(req.body as SeveranceCalcInput & { userId?: number | null }),
));
payrollRouter.post("/kidem-ihbar/delete", manage, validate(severanceDeleteSchema), handle((req) =>
  deleteSeverances((req.body as { ids: number[] }).ids, req.user!.id),
));
payrollRouter.get("/kidem-ihbar/:id/bordro", manage, validate(severanceIdSchema), handle((req) =>
  severanceSlip(Number(req.params.id), req.user!.id),
));
payrollRouter.get("/kidem-ihbar/:id", manage, validate(severanceIdSchema), handle((req) => getSeverance(Number(req.params.id))));
payrollRouter.post("/kidem-ihbar", manage, validate(severanceCreateSchema), handle((req) =>
  createSeverance(req.body as SeveranceInput, req.user!.id),
201));
payrollRouter.put("/kidem-ihbar/:id", manage, validate(severanceUpdateSchema), handle((req) =>
  updateSeverance(Number(req.params.id), req.body as SeveranceInput, req.user!.id),
));

payrollRouter.get("/raporlar", manage, validate(reportListSchema), handle((req) => {
  const q = req.query as Record<string, string | undefined>;
  return listReports({
    status: (q.status ?? "PENDING") as ReportQuery["status"],
    mode: (q.mode ?? "DATE") as ReportQuery["mode"],
    date: q.date,
    trackingNo: q.trackingNo,
    caseType: (q.caseType ?? "ALL") as ReportQuery["caseType"],
    companyId: q.companyId === undefined || q.companyId === "" ? undefined : Number(q.companyId),
    workplaceId: q.workplaceId === undefined || q.workplaceId === "" ? undefined : Number(q.workplaceId),
  });
}));

payrollRouter.post("/raporlar", manage, validate(reportCreateSchema), handle((req) =>
  createReport(req.body as ReportInput, req.user!.id),
201));

payrollRouter.put("/raporlar/:id", manage, validate(reportUpdateSchema), handle((req) =>
  updateReport(Number(req.params.id), req.body as ReportInput),
));

payrollRouter.post("/raporlar/delete", manage, validate(reportIdsSchema), handle((req) =>
  deleteReports((req.body as { ids: number[] }).ids),
));

// Onayla / Okundu-Kapat: SGK'dan gelen raporda önce SGK Vizite'ye gönderilir
payrollRouter.post("/raporlar/approve", manage, validate(reportApproveSchema), handle((req) => {
  const body = req.body as { ids: number[]; didNotWork: boolean };
  return approveWithVizite(body.ids, body.didNotWork, req.user!.id);
}));

payrollRouter.post("/raporlar/close", manage, validate(reportIdsSchema), handle((req) =>
  closeWithVizite((req.body as { ids: number[] }).ids, req.user!.id),
));

// SGK Vizite bağlantısı (şifre saklanmaz; 30 dakikalık SGK oturumu sunucu belleğinde)
payrollRouter.get("/vizite", manage, handle((req) => viziteStatus(req.user!.id)));
payrollRouter.post("/vizite/baglan", manage, validate(viziteConnectSchema), handle((req) =>
  connectVizite(req.body as ViziteConnectInput, req.user!.id),
));
payrollRouter.post("/vizite/baglantiyi-kes", manage, validate(viziteWorkplaceSchema), handle((req) =>
  disconnectVizite((req.body as { workplaceId: number }).workplaceId, req.user!.id),
));
payrollRouter.post("/vizite/raporlar", manage, validate(viziteFetchSchema), handle((req) =>
  fetchFromVizite(req.body as ViziteFetchInput, req.user!.id),
));
payrollRouter.get("/vizite/iletisim", manage, validate(viziteWorkplaceQuerySchema), handle((req) =>
  viziteContact(Number((req.query as Record<string, string>).workplaceId), req.user!.id),
));
payrollRouter.put("/vizite/iletisim", manage, validate(viziteContactSchema), handle((req) => {
  const body = req.body as { workplaceId: number; email: string; phone: string };
  return saveViziteContact(body.workplaceId, { email: body.email, phone: body.phone.replace(/^0/, "") }, req.user!.id);
}));

payrollRouter.post("/raporlar/:id/leave", manage, validate(idParamSchema), handle((req) =>
  createLeaveFromReport(Number(req.params.id), req.user!.id),
201));

// Rapor belgesi: yetki ve doğrulama yüklemeden önce
payrollRouter.post("/raporlar/:id/belgeler", manage, validate(idParamSchema), personnelDocumentUpload, handle((req) =>
  addReportFile(Number(req.params.id), req.file!, req.user!.id),
201));

payrollRouter.get("/raporlar/:id/belgeler/:fileId", manage, validate(reportFileSchema), async (req, res, next) => {
  try {
    const file = await getReportFile(Number(req.params.id), Number(req.params.fileId), req.user!.id);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", `${file.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
    res.sendFile(file.path, (error) => {
      if (error && !res.headersSent) next(error);
    });
  } catch (error) {
    next(error);
  }
});

payrollRouter.delete("/raporlar/:id/belgeler/:fileId", manage, validate(reportFileSchema), handle((req) =>
  deleteReportFile(Number(req.params.id), Number(req.params.fileId), req.user!.id),
));

payrollRouter.get("/isveren-iletisim", manage, handle(() => getEmployerContact()));

payrollRouter.put("/isveren-iletisim", manage, validate(employerContactSchema), handle((req) =>
  saveEmployerContact(req.body as EmployerContactInput, req.user!.id),
));
