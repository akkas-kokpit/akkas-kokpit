-- Personel Rapor Sorgulama (DİA PER6000)

-- CreateTable
CREATE TABLE "PayrollSickReport" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "caseType" TEXT NOT NULL DEFAULT 'HASTALIK',
    "trackingNo" TEXT,
    "reportNo" TEXT,
    "facility" TEXT,
    "treatment" TEXT NOT NULL DEFAULT 'AYAKTA',
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "returnDate" DATE,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "didNotWork" BOOLEAN,
    "approvedById" INTEGER,
    "approvedAt" TIMESTAMP(3),
    "closedById" INTEGER,
    "closedAt" TIMESTAMP(3),
    "leaveId" INTEGER,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollSickReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollEmployerContact" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "contactName" TEXT,
    "phone" TEXT,
    "mobile" TEXT,
    "email" TEXT,
    "address" TEXT,
    "updatedById" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollEmployerContact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayrollSickReport_leaveId_key" ON "PayrollSickReport"("leaveId");
CREATE INDEX "PayrollSickReport_userId_idx" ON "PayrollSickReport"("userId");
CREATE INDEX "PayrollSickReport_status_startDate_idx" ON "PayrollSickReport"("status", "startDate");

-- AddForeignKey
ALTER TABLE "PayrollSickReport" ADD CONSTRAINT "PayrollSickReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PayrollSickReport" ADD CONSTRAINT "PayrollSickReport_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PayrollSickReport" ADD CONSTRAINT "PayrollSickReport_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PayrollSickReport" ADD CONSTRAINT "PayrollSickReport_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
