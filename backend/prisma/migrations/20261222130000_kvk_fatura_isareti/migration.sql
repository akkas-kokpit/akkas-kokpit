-- Excel'deki sarı ücret hücresi: faturası kesildi
ALTER TABLE "KvkFirm" ADD COLUMN "currentFeeInvoiced" BOOLEAN;

ALTER TABLE "KvkFirmYear" ADD COLUMN "feeInvoiced" BOOLEAN;
