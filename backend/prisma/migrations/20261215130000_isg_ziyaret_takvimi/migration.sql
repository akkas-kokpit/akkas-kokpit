-- İSG: uzmanların firmaları ve aylık ziyaret takvimi

-- CreateEnum
CREATE TYPE "IsgFirmStatus" AS ENUM ('ACTIVE', 'ENDED');

-- CreateEnum
CREATE TYPE "IsgEntryKind" AS ENUM ('VISIT', 'OFFICE', 'HOME_OFFICE', 'TRAINING', 'LEAVE', 'OTHER');

-- CreateEnum
CREATE TYPE "IsgEntryStatus" AS ENUM ('PLANNED', 'DONE', 'MISSED');

-- CreateTable
CREATE TABLE "IsgFirm" (
    "id" SERIAL NOT NULL,
    "expertId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "matchKey" TEXT NOT NULL,
    "customerId" INTEGER,
    "district" TEXT,
    "physicianName" TEXT,
    "monthlyVisits" INTEGER NOT NULL DEFAULT 1,
    "note" TEXT,
    "status" "IsgFirmStatus" NOT NULL DEFAULT 'ACTIVE',
    "endedAt" TIMESTAMP(3),
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IsgFirm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IsgCalendarEntry" (
    "id" SERIAL NOT NULL,
    "expertId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "kind" "IsgEntryKind" NOT NULL DEFAULT 'VISIT',
    "firmId" INTEGER,
    "withPhysician" BOOLEAN NOT NULL DEFAULT false,
    "physicianName" TEXT,
    "status" "IsgEntryStatus" NOT NULL DEFAULT 'PLANNED',
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IsgCalendarEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IsgDayNote" (
    "expertId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "text" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IsgDayNote_pkey" PRIMARY KEY ("expertId","date")
);

-- CreateIndex
CREATE INDEX "IsgFirm_expertId_status_idx" ON "IsgFirm"("expertId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "IsgFirm_expertId_matchKey_key" ON "IsgFirm"("expertId", "matchKey");

-- CreateIndex
CREATE INDEX "IsgCalendarEntry_expertId_date_idx" ON "IsgCalendarEntry"("expertId", "date");

-- CreateIndex
CREATE INDEX "IsgCalendarEntry_firmId_date_idx" ON "IsgCalendarEntry"("firmId", "date");

-- AddForeignKey
ALTER TABLE "IsgFirm" ADD CONSTRAINT "IsgFirm_expertId_fkey" FOREIGN KEY ("expertId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgFirm" ADD CONSTRAINT "IsgFirm_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgFirm" ADD CONSTRAINT "IsgFirm_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgCalendarEntry" ADD CONSTRAINT "IsgCalendarEntry_expertId_fkey" FOREIGN KEY ("expertId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgCalendarEntry" ADD CONSTRAINT "IsgCalendarEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgCalendarEntry" ADD CONSTRAINT "IsgCalendarEntry_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "IsgFirm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgDayNote" ADD CONSTRAINT "IsgDayNote_expertId_fkey" FOREIGN KEY ("expertId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
