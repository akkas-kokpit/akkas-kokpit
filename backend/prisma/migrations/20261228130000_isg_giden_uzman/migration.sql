-- Firmaya fiilen giden uzman; atalı (sorumlu) uzmandan farklı olabilir
ALTER TABLE "IsgFirm" ADD COLUMN "visitorId" INTEGER;

CREATE INDEX "IsgFirm_visitorId_idx" ON "IsgFirm"("visitorId");

ALTER TABLE "IsgFirm" ADD CONSTRAINT "IsgFirm_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
