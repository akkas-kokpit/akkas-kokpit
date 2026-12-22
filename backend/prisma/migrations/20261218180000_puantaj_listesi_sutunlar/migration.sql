-- Personel Puantaj Listesi: ekleyen, son değiştiren, işveren sağlık sigortası

-- AlterTable
ALTER TABLE "PayrollTimesheet" ADD COLUMN "employerHealthInsurance" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN "createdById" INTEGER,
ADD COLUMN "updatedById" INTEGER;

-- AddForeignKey
ALTER TABLE "PayrollTimesheet" ADD CONSTRAINT "PayrollTimesheet_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollTimesheet" ADD CONSTRAINT "PayrollTimesheet_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
