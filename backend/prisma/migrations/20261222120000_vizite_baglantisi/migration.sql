-- SGK Vizite web servisi: SGK'dan çekilen raporların kimliği ve SGK işlem sonucu.
-- Vizite şifresi saklanmaz (bağlanırken sorulur, yalnız 30 dakikalık SGK oturumu bellekte tutulur).

ALTER TABLE "PayrollSickReport"
  ADD COLUMN "medulaRaporId" TEXT,
  ADD COLUMN "sgkWorkplaceId" INTEGER,
  ADD COLUMN "sgkSyncedAt" TIMESTAMP(3),
  ADD COLUMN "sgkResult" TEXT,
  ADD COLUMN "sgkResultAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "PayrollSickReport_medulaRaporId_key" ON "PayrollSickReport"("medulaRaporId");

ALTER TABLE "PayrollSickReport" ADD CONSTRAINT "PayrollSickReport_sgkWorkplaceId_fkey"
  FOREIGN KEY ("sgkWorkplaceId") REFERENCES "PayrollSgkWorkplace"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PayrollSgkWorkplace" ADD COLUMN "viziteIsyeriKodu" TEXT;
