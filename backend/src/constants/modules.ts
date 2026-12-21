/**
 * Module tablosundaki modül kodları.
 * Yeni bir modül eklendiğinde (create-module script'i ile) kodu buraya da eklenir.
 * Frontend'deki karşılığı: frontend/lib/modules.ts
 */
export const MODULE_CODES = {
  SALES: "SATIS",
  /** İSG Takip: müşteriye satılan modül (eğitim, makine, bakım, kalibrasyon) */
  ISG_TRACKING: "ISG_TAKIP",
} as const;

export type ModuleCode = (typeof MODULE_CODES)[keyof typeof MODULE_CODES];
