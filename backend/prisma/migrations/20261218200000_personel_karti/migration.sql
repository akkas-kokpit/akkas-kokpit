-- Bordro Personel Kartı ve sabit kazanç-kesintiler

-- CreateTable
CREATE TABLE "PayrollPersonnelCard" (
    "userId" INTEGER NOT NULL,
    "authCode" TEXT,
    "departmentCode" TEXT,
    "taxOffice" TEXT,
    "taxNumber" TEXT,
    "profession" TEXT,
    "sgkNumber" TEXT,
    "insuranceGroup" TEXT NOT NULL DEFAULT 'SIGORTALI',
    "entryBarcode" TEXT,
    "exitBarcode" TEXT,
    "exitReasonSgk" TEXT,
    "exitReasonIskur" TEXT,
    "school" TEXT,
    "schoolDepartment" TEXT,
    "graduationDate" DATE,
    "groupCode" TEXT,
    "specialCode" TEXT,
    "accountCode" TEXT,
    "agencyAccount" TEXT,
    "kvkkConsent" BOOLEAN NOT NULL DEFAULT false,
    "militaryStatus" TEXT,
    "educationLevel" TEXT,
    "applyDisabilityDeduction" BOOLEAN NOT NULL DEFAULT true,
    "exConvict" BOOLEAN NOT NULL DEFAULT false,
    "terrorVictim" BOOLEAN NOT NULL DEFAULT false,
    "contractType" TEXT NOT NULL DEFAULT 'INDEFINITE',
    "contractEndDate" DATE,
    "transferredFrom" TEXT,
    "candidate" TEXT,
    "seniorityDate" DATE,
    "leaveSeniorityDate" DATE,
    "roles" TEXT,
    "position" TEXT,
    "location" TEXT,
    "fatherName" TEXT,
    "motherName" TEXT,
    "birthPlace" TEXT,
    "nationality" TEXT DEFAULT 'TC',
    "idSerialNo" TEXT,
    "spouseWorking" BOOLEAN NOT NULL DEFAULT false,
    "childrenCount" INTEGER NOT NULL DEFAULT 0,
    "kbs" JSONB,
    "education" JSONB,
    "experience" JSONB,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollPersonnelCard_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "PayrollRecurringAdjustment" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "kind" "PayrollAdjustmentKind" NOT NULL,
    "title" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "fromMonth" TEXT NOT NULL,
    "toMonth" TEXT,
    "note" TEXT,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollRecurringAdjustment_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "PayrollAdjustment" ADD COLUMN "recurringId" INTEGER;

-- CreateIndex
CREATE INDEX "PayrollRecurringAdjustment_userId_idx" ON "PayrollRecurringAdjustment"("userId");

-- AddForeignKey
ALTER TABLE "PayrollPersonnelCard" ADD CONSTRAINT "PayrollPersonnelCard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPersonnelCard" ADD CONSTRAINT "PayrollPersonnelCard_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRecurringAdjustment" ADD CONSTRAINT "PayrollRecurringAdjustment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRecurringAdjustment" ADD CONSTRAINT "PayrollRecurringAdjustment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_recurringId_fkey" FOREIGN KEY ("recurringId") REFERENCES "PayrollRecurringAdjustment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
