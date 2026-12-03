-- CreateEnum
CREATE TYPE "KpiCategory" AS ENUM ('ATTENDANCE', 'DAILY_REPORT', 'CHECKUP', 'SALES_VISIT', 'OFFER');

-- CreateEnum
CREATE TYPE "KpiPeriodStatus" AS ENUM ('OPEN', 'CLOSED', 'LOCKED');

-- CreateEnum
CREATE TYPE "KpiDirection" AS ENUM ('HIGHER_IS_BETTER', 'LOWER_IS_BETTER');

-- CreateEnum
CREATE TYPE "KpiEvaluationStatus" AS ENUM ('DRAFT', 'FINALIZED');

-- CreateTable
CREATE TABLE "KpiDefinition" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" "KpiCategory" NOT NULL,
    "requiredPermission" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "direction" "KpiDirection" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KpiDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KpiPeriod" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" "KpiPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lockedAt" TIMESTAMP(3),

    CONSTRAINT "KpiPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KpiAssignment" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "definitionId" INTEGER NOT NULL,
    "periodId" INTEGER NOT NULL,
    "targetValue" DECIMAL(14,4) NOT NULL,
    "weight" DECIMAL(7,4) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KpiAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KpiEvaluation" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "periodId" INTEGER NOT NULL,
    "totalScore" DECIMAL(7,4),
    "finalScore" DECIMAL(7,4),
    "status" "KpiEvaluationStatus" NOT NULL DEFAULT 'DRAFT',
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalizedAt" TIMESTAMP(3),
    "formulaVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KpiEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KpiEvaluationItem" (
    "id" SERIAL NOT NULL,
    "evaluationId" INTEGER NOT NULL,
    "assignmentId" INTEGER NOT NULL,
    "criterionCode" TEXT NOT NULL,
    "criterionName" TEXT NOT NULL,
    "targetValue" DECIMAL(14,4) NOT NULL,
    "actualValue" DECIMAL(14,4),
    "weight" DECIMAL(7,4) NOT NULL,
    "score" DECIMAL(7,4),
    "weightedScore" DECIMAL(7,4),
    "isApplicable" BOOLEAN NOT NULL DEFAULT true,
    "exclusionReason" TEXT,
    "calculationDetail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KpiEvaluationItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KpiAdjustment" (
    "id" SERIAL NOT NULL,
    "evaluationId" INTEGER NOT NULL,
    "createdById" INTEGER NOT NULL,
    "scoreDelta" DECIMAL(7,4) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KpiAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "KpiDefinition_code_key" ON "KpiDefinition"("code");

-- CreateIndex
CREATE INDEX "KpiDefinition_category_isActive_idx" ON "KpiDefinition"("category", "isActive");

-- CreateIndex
CREATE INDEX "KpiPeriod_status_idx" ON "KpiPeriod"("status");

-- CreateIndex
CREATE UNIQUE INDEX "KpiPeriod_startDate_endDate_key" ON "KpiPeriod"("startDate", "endDate");

-- CreateIndex
CREATE INDEX "KpiAssignment_periodId_userId_idx" ON "KpiAssignment"("periodId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "KpiAssignment_userId_definitionId_periodId_key" ON "KpiAssignment"("userId", "definitionId", "periodId");

-- CreateIndex
CREATE INDEX "KpiEvaluation_periodId_status_idx" ON "KpiEvaluation"("periodId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "KpiEvaluation_userId_periodId_key" ON "KpiEvaluation"("userId", "periodId");

-- CreateIndex
CREATE UNIQUE INDEX "KpiEvaluationItem_evaluationId_assignmentId_key" ON "KpiEvaluationItem"("evaluationId", "assignmentId");

-- CreateIndex
CREATE INDEX "KpiAdjustment_evaluationId_idx" ON "KpiAdjustment"("evaluationId");

-- AddForeignKey
ALTER TABLE "KpiAssignment" ADD CONSTRAINT "KpiAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiAssignment" ADD CONSTRAINT "KpiAssignment_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "KpiDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiAssignment" ADD CONSTRAINT "KpiAssignment_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "KpiPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiEvaluation" ADD CONSTRAINT "KpiEvaluation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiEvaluation" ADD CONSTRAINT "KpiEvaluation_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "KpiPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiEvaluationItem" ADD CONSTRAINT "KpiEvaluationItem_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "KpiEvaluation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiEvaluationItem" ADD CONSTRAINT "KpiEvaluationItem_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "KpiAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiAdjustment" ADD CONSTRAINT "KpiAdjustment_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "KpiEvaluation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiAdjustment" ADD CONSTRAINT "KpiAdjustment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
