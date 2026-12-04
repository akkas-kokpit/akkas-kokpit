-- CreateEnum
CREATE TYPE "KpiVerificationStatus" AS ENUM ('PENDING', 'VERIFIED');

-- CreateEnum
CREATE TYPE "KpiObligationStatus" AS ENUM ('REQUIRED', 'NOT_REQUIRED');

-- CreateTable
CREATE TABLE "KpiPersonnelSnapshot" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "periodId" INTEGER NOT NULL,
    "employeeName" TEXT NOT NULL,
    "employmentStartDate" DATE,
    "employmentEndDate" DATE,
    "workType" "WorkType",
    "teamSnapshot" JSONB,
    "permissionSnapshot" JSONB,
    "scheduleSnapshot" JSONB,
    "verificationStatus" "KpiVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedById" INTEGER,
    "verifiedAt" TIMESTAMP(3),
    "verificationNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KpiPersonnelSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KpiObligation" (
    "id" SERIAL NOT NULL,
    "snapshotId" INTEGER NOT NULL,
    "assignmentId" INTEGER NOT NULL,
    "validFrom" DATE NOT NULL,
    "validUntil" DATE NOT NULL,
    "obligationStatus" "KpiObligationStatus" NOT NULL DEFAULT 'REQUIRED',
    "verificationStatus" "KpiVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedById" INTEGER,
    "verifiedAt" TIMESTAMP(3),
    "verificationNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KpiObligation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KpiWorkDay" (
    "id" SERIAL NOT NULL,
    "snapshotId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "attendanceRequired" BOOLEAN,
    "expectedMinutes" INTEGER,
    "dailyReportRequired" BOOLEAN,
    "teamSnapshot" JSONB,
    "exclusionReason" TEXT,
    "verificationStatus" "KpiVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedById" INTEGER,
    "verifiedAt" TIMESTAMP(3),
    "verificationNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KpiWorkDay_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KpiPersonnelSnapshot_periodId_verificationStatus_idx" ON "KpiPersonnelSnapshot"("periodId", "verificationStatus");

-- CreateIndex
CREATE UNIQUE INDEX "KpiPersonnelSnapshot_userId_periodId_key" ON "KpiPersonnelSnapshot"("userId", "periodId");

-- CreateIndex
CREATE INDEX "KpiObligation_snapshotId_verificationStatus_idx" ON "KpiObligation"("snapshotId", "verificationStatus");

-- CreateIndex
CREATE INDEX "KpiObligation_assignmentId_validFrom_validUntil_idx" ON "KpiObligation"("assignmentId", "validFrom", "validUntil");

-- CreateIndex
CREATE UNIQUE INDEX "KpiObligation_assignmentId_validFrom_validUntil_key" ON "KpiObligation"("assignmentId", "validFrom", "validUntil");

-- CreateIndex
CREATE INDEX "KpiWorkDay_snapshotId_verificationStatus_idx" ON "KpiWorkDay"("snapshotId", "verificationStatus");

-- CreateIndex
CREATE UNIQUE INDEX "KpiWorkDay_snapshotId_date_key" ON "KpiWorkDay"("snapshotId", "date");

-- AddForeignKey
ALTER TABLE "KpiPersonnelSnapshot" ADD CONSTRAINT "KpiPersonnelSnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiPersonnelSnapshot" ADD CONSTRAINT "KpiPersonnelSnapshot_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "KpiPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiPersonnelSnapshot" ADD CONSTRAINT "KpiPersonnelSnapshot_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiObligation" ADD CONSTRAINT "KpiObligation_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "KpiPersonnelSnapshot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiObligation" ADD CONSTRAINT "KpiObligation_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "KpiAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiObligation" ADD CONSTRAINT "KpiObligation_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiWorkDay" ADD CONSTRAINT "KpiWorkDay_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "KpiPersonnelSnapshot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiWorkDay" ADD CONSTRAINT "KpiWorkDay_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
