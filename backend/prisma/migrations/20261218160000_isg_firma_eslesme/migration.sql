-- CreateTable
CREATE TABLE "IsgFirmMatch" (
    "id" SERIAL NOT NULL,
    "privateFirmId" INTEGER NOT NULL,
    "officialFirmId" INTEGER NOT NULL,
    "rejected" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IsgFirmMatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IsgFirmMatch_privateFirmId_officialFirmId_key" ON "IsgFirmMatch"("privateFirmId", "officialFirmId");

-- CreateIndex
CREATE INDEX "IsgFirmMatch_officialFirmId_idx" ON "IsgFirmMatch"("officialFirmId");

-- AddForeignKey
ALTER TABLE "IsgFirmMatch" ADD CONSTRAINT "IsgFirmMatch_privateFirmId_fkey" FOREIGN KEY ("privateFirmId") REFERENCES "IsgFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgFirmMatch" ADD CONSTRAINT "IsgFirmMatch_officialFirmId_fkey" FOREIGN KEY ("officialFirmId") REFERENCES "IsgFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
