-- CreateEnum
CREATE TYPE "SalesService" AS ENUM ('YTB', 'STS', 'OSGB', 'MARKA', 'YURT_DISI_MARKA', 'ISO', 'CE_TSE', 'KVKK', 'KOSGEB', 'KARBON');

-- CreateEnum
CREATE TYPE "SalesVisitDayStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- CreateTable
CREATE TABLE "SalesVisit" (
    "id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "visitedAt" TIMESTAMP(3) NOT NULL,
    "repId" INTEGER NOT NULL,
    "firmName" TEXT NOT NULL,
    "address" TEXT,
    "employeeCount" INTEGER,
    "contactName" TEXT NOT NULL,
    "contactTitle" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "notes" TEXT,
    "potentialJobs" TEXT,
    "services" "SalesService"[] DEFAULT ARRAY[]::"SalesService"[],
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesVisitDay" (
    "userId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "status" "SalesVisitDayStatus" NOT NULL DEFAULT 'DRAFT',
    "submittedAt" TIMESTAMP(3),

    CONSTRAINT "SalesVisitDay_pkey" PRIMARY KEY ("userId","date")
);

-- CreateIndex
CREATE INDEX "SalesVisit_repId_date_idx" ON "SalesVisit"("repId", "date");

-- CreateIndex
CREATE INDEX "SalesVisit_date_idx" ON "SalesVisit"("date");

-- CreateIndex
CREATE INDEX "SalesVisit_firmName_idx" ON "SalesVisit"("firmName");

-- CreateIndex
CREATE INDEX "SalesVisitDay_date_status_idx" ON "SalesVisitDay"("date", "status");

-- AddForeignKey
ALTER TABLE "SalesVisit" ADD CONSTRAINT "SalesVisit_repId_fkey" FOREIGN KEY ("repId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesVisitDay" ADD CONSTRAINT "SalesVisitDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
