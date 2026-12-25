-- KVK Yönetim Paneli: uzmanlar, firmalar, yıllık ücret/eğitim, notlar ve değişiklik kaydı

-- CreateEnum
CREATE TYPE "KvkTracking" AS ENUM ('MONTHLY', 'PERIODIC', 'YEARLY', 'YEARLY_NEW');

-- CreateEnum
CREATE TYPE "KvkBilling" AS ENUM ('OK', 'WAITING', 'PROBLEM');

-- CreateEnum
CREATE TYPE "KvkDocument" AS ENUM ('NONE', 'COPY', 'ORIGINAL');

-- CreateEnum
CREATE TYPE "KvkFirmStatus" AS ENUM ('ACTIVE', 'ENDED');

-- CreateTable
CREATE TABLE "KvkExpert" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "matchKey" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KvkExpert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KvkFirm" (
    "id" SERIAL NOT NULL,
    "expertId" INTEGER,
    "name" TEXT NOT NULL,
    "shortName" TEXT,
    "matchKey" TEXT NOT NULL,
    "customerId" INTEGER,
    "status" "KvkFirmStatus" NOT NULL DEFAULT 'ACTIVE',
    "endedAt" TIMESTAMP(3),
    "tracking" "KvkTracking" NOT NULL DEFAULT 'MONTHLY',
    "billing" "KvkBilling" NOT NULL DEFAULT 'OK',
    "notStarted" BOOLEAN NOT NULL DEFAULT false,
    "inAudit" BOOLEAN NOT NULL DEFAULT false,
    "mustVisitMonthly" BOOLEAN NOT NULL DEFAULT false,
    "startYear" INTEGER,
    "returning" BOOLEAN NOT NULL DEFAULT false,
    "contactName" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "description" TEXT,
    "signedBy" TEXT,
    "consultingDocument" "KvkDocument" NOT NULL DEFAULT 'NONE',
    "consultingNo" TEXT,
    "contractDate" DATE,
    "contractDateText" TEXT,
    "endDate" DATE,
    "durationMonths" INTEGER,
    "autoRenew" BOOLEAN,
    "prokvkDocument" "KvkDocument" NOT NULL DEFAULT 'NONE',
    "prokvkNo" TEXT,
    "prokvkOpenedAt" DATE,
    "prokvkNote" TEXT,
    "prokvkMonths" INTEGER,
    "prokvkAutoRenew" BOOLEAN,
    "prokvkCpi" BOOLEAN,
    "salesperson" TEXT,
    "meetingBy" TEXT,
    "visitedBy" TEXT,
    "offerText" TEXT,
    "currentFee" TEXT,
    "auditFee" TEXT,
    "auditCount" INTEGER,
    "expertHistory" TEXT,
    "verbisRegistered" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KvkFirm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KvkFirmYear" (
    "firmId" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "fee" TEXT,
    "training" TEXT,

    CONSTRAINT "KvkFirmYear_pkey" PRIMARY KEY ("firmId","year")
);

-- CreateTable
CREATE TABLE "KvkNote" (
    "id" SERIAL NOT NULL,
    "firmId" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KvkNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KvkFirmLog" (
    "id" SERIAL NOT NULL,
    "firmId" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "userId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KvkFirmLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "KvkExpert_matchKey_key" ON "KvkExpert"("matchKey");

-- CreateIndex
CREATE UNIQUE INDEX "KvkFirm_matchKey_key" ON "KvkFirm"("matchKey");

-- CreateIndex
CREATE UNIQUE INDEX "KvkFirm_customerId_key" ON "KvkFirm"("customerId");

-- CreateIndex
CREATE INDEX "KvkFirm_expertId_status_idx" ON "KvkFirm"("expertId", "status");

-- CreateIndex
CREATE INDEX "KvkNote_firmId_createdAt_idx" ON "KvkNote"("firmId", "createdAt");

-- CreateIndex
CREATE INDEX "KvkFirmLog_firmId_createdAt_idx" ON "KvkFirmLog"("firmId", "createdAt");

-- AddForeignKey
ALTER TABLE "KvkFirm" ADD CONSTRAINT "KvkFirm_expertId_fkey" FOREIGN KEY ("expertId") REFERENCES "KvkExpert"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KvkFirm" ADD CONSTRAINT "KvkFirm_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KvkFirmYear" ADD CONSTRAINT "KvkFirmYear_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "KvkFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KvkNote" ADD CONSTRAINT "KvkNote_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "KvkFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KvkNote" ADD CONSTRAINT "KvkNote_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KvkFirmLog" ADD CONSTRAINT "KvkFirmLog_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "KvkFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KvkFirmLog" ADD CONSTRAINT "KvkFirmLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
