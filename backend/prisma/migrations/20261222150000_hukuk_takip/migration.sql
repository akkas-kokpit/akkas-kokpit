-- Hukuk Takip modülü: grup firmalarının dava, icra, arabuluculuk ve ihtarnameleri

-- AlterEnum
ALTER TYPE "AuditModule" ADD VALUE 'LEGAL';

-- CreateEnum
CREATE TYPE "LegalCaseType" AS ENUM ('LAWSUIT', 'ENFORCEMENT', 'MEDIATION', 'NOTICE');

-- CreateEnum
CREATE TYPE "LegalCaseStatus" AS ENUM ('PREPARATION', 'PENDING', 'DECIDED', 'APPEAL', 'CASSATION', 'FINALIZED', 'CLOSED');

-- CreateEnum
CREATE TYPE "LegalPartyRole" AS ENUM ('CLAIMANT', 'DEFENDANT');

-- CreateEnum
CREATE TYPE "LegalOutcome" AS ENUM ('WON', 'LOST', 'PARTIAL', 'SETTLED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "LegalRisk" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "LegalExpenseType" AS ENUM ('FEE', 'EXPERT', 'ATTORNEY', 'NOTIFICATION', 'OTHER');

-- CreateEnum
CREATE TYPE "LegalDocumentType" AS ENUM ('PETITION', 'DECISION', 'MINUTES', 'POWER_OF_ATTORNEY', 'EXPERT_REPORT', 'OTHER');

-- AlterTable: üst firma / alt firma bağı
ALTER TABLE "GroupCompany" ADD COLUMN "parentId" INTEGER;

-- CreateTable
CREATE TABLE "LegalLawyer" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER,
    "name" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "barNo" TEXT,
    "powerOfAttorneyEnd" DATE,
    "addedManually" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalLawyer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalLawyerCompany" (
    "lawyerId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,

    CONSTRAINT "LegalLawyerCompany_pkey" PRIMARY KEY ("lawyerId", "companyId")
);

-- CreateTable
CREATE TABLE "LegalCase" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "lawyerId" INTEGER,
    "type" "LegalCaseType" NOT NULL DEFAULT 'LAWSUIT',
    "status" "LegalCaseStatus" NOT NULL DEFAULT 'PREPARATION',
    "subject" TEXT NOT NULL,
    "court" TEXT,
    "fileNo" TEXT,
    "decisionNo" TEXT,
    "partyRole" "LegalPartyRole",
    "counterparty" TEXT,
    "counterpartyLawyer" TEXT,
    "openedAt" DATE,
    "amount" DECIMAL(14,2),
    "risk" "LegalRisk",
    "outcome" "LegalOutcome",
    "description" TEXT,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "LegalCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalCaseNote" (
    "id" SERIAL NOT NULL,
    "caseId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "text" TEXT NOT NULL,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "LegalCaseNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalHearing" (
    "id" SERIAL NOT NULL,
    "caseId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "time" TEXT,
    "room" TEXT,
    "result" TEXT,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "LegalHearing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalDeadline" (
    "id" SERIAL NOT NULL,
    "caseId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "isCompleted" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "LegalDeadline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalExpense" (
    "id" SERIAL NOT NULL,
    "caseId" INTEGER NOT NULL,
    "type" "LegalExpenseType" NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "isPaid" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "LegalExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalDocument" (
    "id" SERIAL NOT NULL,
    "caseId" INTEGER NOT NULL,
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

    CONSTRAINT "LegalDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GroupCompany_parentId_idx" ON "GroupCompany"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "LegalLawyer_userId_key" ON "LegalLawyer"("userId");

-- CreateIndex
CREATE INDEX "LegalLawyerCompany_companyId_idx" ON "LegalLawyerCompany"("companyId");

-- CreateIndex
CREATE INDEX "LegalCase_companyId_deletedAt_idx" ON "LegalCase"("companyId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalCase_lawyerId_deletedAt_idx" ON "LegalCase"("lawyerId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalCaseNote_caseId_deletedAt_idx" ON "LegalCaseNote"("caseId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalHearing_caseId_deletedAt_idx" ON "LegalHearing"("caseId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalDeadline_caseId_deletedAt_idx" ON "LegalDeadline"("caseId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalExpense_caseId_deletedAt_idx" ON "LegalExpense"("caseId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalDocument_caseId_deletedAt_idx" ON "LegalDocument"("caseId", "deletedAt");

-- CreateIndex
CREATE INDEX "LegalHearing_date_idx" ON "LegalHearing"("date");

-- CreateIndex
CREATE INDEX "LegalDeadline_dueDate_idx" ON "LegalDeadline"("dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "LegalDocument_storedName_key" ON "LegalDocument"("storedName");

-- AddForeignKey
ALTER TABLE "GroupCompany" ADD CONSTRAINT "GroupCompany_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "GroupCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalLawyer" ADD CONSTRAINT "LegalLawyer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalLawyerCompany" ADD CONSTRAINT "LegalLawyerCompany_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "LegalLawyer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalLawyerCompany" ADD CONSTRAINT "LegalLawyerCompany_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "GroupCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalCase" ADD CONSTRAINT "LegalCase_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "GroupCompany"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalCase" ADD CONSTRAINT "LegalCase_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "LegalLawyer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalCaseNote" ADD CONSTRAINT "LegalCaseNote_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalHearing" ADD CONSTRAINT "LegalHearing_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDeadline" ADD CONSTRAINT "LegalDeadline_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalExpense" ADD CONSTRAINT "LegalExpense_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDocument" ADD CONSTRAINT "LegalDocument_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Admin rolü (isSystem) izinleri alır; diğer rollere Yetkilendirme ekranından verilir.
-- (Admin izinleri de kutulardan okunduğu için yeni izinler migration ile eklenir.)
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT r."id", p."permission"
FROM "Role" r
CROSS JOIN (VALUES ('legal:view'), ('legal:view-all'), ('legal:manage')) AS p("permission")
WHERE r."isSystem" = true
ON CONFLICT DO NOTHING;
