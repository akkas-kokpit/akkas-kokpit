-- Hukuk Takip → Alacak Takibi: borcunu ödemeyen müşteriler (ihtar, arabuluculuk, icra, kapanan)

-- AlterEnum
ALTER TYPE "LegalDocumentType" ADD VALUE 'NOTICE';

-- CreateEnum
CREATE TYPE "LegalDebtStage" AS ENUM ('NOTICE', 'MEDIATION', 'ENFORCEMENT', 'CLOSED');

-- CreateEnum
CREATE TYPE "LegalDebtResult" AS ENUM ('COLLECTED', 'PARTIAL', 'UNCOLLECTED', 'DROPPED');

-- CreateEnum
CREATE TYPE "LegalCustomerStatus" AS ENUM ('ACTIVE', 'PASSIVE', 'TERMINATED');

-- CreateEnum
CREATE TYPE "LegalNoticeDelivery" AS ENUM ('WAITING', 'DELIVERED', 'RETURNED');

-- CreateEnum
CREATE TYPE "LegalPaymentMethod" AS ENUM ('CARD', 'TRANSFER', 'CHEQUE', 'CASH', 'OTHER');

-- CreateTable
CREATE TABLE "LegalDebt" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "customerId" INTEGER,
    "debtorName" TEXT NOT NULL,
    "lawyerId" INTEGER,
    "collectorId" INTEGER,
    "stage" "LegalDebtStage" NOT NULL,
    "result" "LegalDebtResult",
    "customerStatus" "LegalCustomerStatus",
    "noticeDelivery" "LegalNoticeDelivery",
    "noticeAmount" DECIMAL(14,2),
    "accelerationAmount" DECIMAL(14,2),
    "balance" DECIMAL(14,2),
    "balanceAt" TIMESTAMP(3),
    "contact" TEXT,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "LegalDebt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalDebtStep" (
    "id" SERIAL NOT NULL,
    "debtId" INTEGER NOT NULL,
    "stage" "LegalDebtStage" NOT NULL,
    "date" DATE,
    "fileNo" TEXT,
    "note" TEXT,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "LegalDebtStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalDebtPayment" (
    "id" SERIAL NOT NULL,
    "debtId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "LegalPaymentMethod" NOT NULL,
    "note" TEXT,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "LegalDebtPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalDebtNote" (
    "id" SERIAL NOT NULL,
    "debtId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "text" TEXT NOT NULL,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "LegalDebtNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalDebtDocument" (
    "id" SERIAL NOT NULL,
    "debtId" INTEGER NOT NULL,
    "type" "LegalDocumentType" NOT NULL,
    "fileName" TEXT NOT NULL,
    "storedName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "LegalDebtDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LegalDebt_companyId_deletedAt_idx" ON "LegalDebt"("companyId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalDebt_lawyerId_deletedAt_idx" ON "LegalDebt"("lawyerId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalDebt_customerId_idx" ON "LegalDebt"("customerId");

-- CreateIndex
CREATE INDEX "LegalDebtStep_debtId_deletedAt_idx" ON "LegalDebtStep"("debtId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalDebtPayment_debtId_deletedAt_idx" ON "LegalDebtPayment"("debtId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalDebtNote_debtId_deletedAt_idx" ON "LegalDebtNote"("debtId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalDebtDocument_debtId_deletedAt_idx" ON "LegalDebtDocument"("debtId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LegalDebtDocument_storedName_key" ON "LegalDebtDocument"("storedName");

-- AddForeignKey
ALTER TABLE "LegalDebt" ADD CONSTRAINT "LegalDebt_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "GroupCompany"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDebt" ADD CONSTRAINT "LegalDebt_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDebt" ADD CONSTRAINT "LegalDebt_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "LegalLawyer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDebt" ADD CONSTRAINT "LegalDebt_collectorId_fkey" FOREIGN KEY ("collectorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDebtStep" ADD CONSTRAINT "LegalDebtStep_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "LegalDebt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDebtPayment" ADD CONSTRAINT "LegalDebtPayment_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "LegalDebt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDebtNote" ADD CONSTRAINT "LegalDebtNote_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "LegalDebt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDebtDocument" ADD CONSTRAINT "LegalDebtDocument_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "LegalDebt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Admin rolü (isSystem) izinleri alır; diğer rollere Yetkilendirme ekranından verilir.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT r."id", p."permission"
FROM "Role" r
CROSS JOIN (VALUES ('legal-debts:view'), ('legal-debts:manage')) AS p("permission")
WHERE r."isSystem" = true
ON CONFLICT DO NOTHING;
