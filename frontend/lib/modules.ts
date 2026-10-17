/**
 * Module tablosundaki modül kodları.
 * Backend'deki karşılığı: backend/src/constants/modules.ts
 */
export const MODULE_CODES = {
  SALES: "SATIS",
} as const;

export type ModuleCode = (typeof MODULE_CODES)[keyof typeof MODULE_CODES];
