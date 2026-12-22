-- SGK işyeri tanımları (E-Bildirge): firma + şube başına işyeri sicil numarası

-- CreateTable
CREATE TABLE "PayrollSgkWorkplace" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER,
    "name" TEXT NOT NULL,
    "sicilNo" TEXT NOT NULL,
    "kontrolNo" TEXT NOT NULL,
    "araciNo" TEXT NOT NULL DEFAULT '000',
    "unvan" TEXT NOT NULL,
    "adres" TEXT NOT NULL,
    "vergiNo" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollSgkWorkplace_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "PayrollPersonnelCard" ADD COLUMN "sgkWorkplaceId" INTEGER;

-- AlterTable
ALTER TABLE "PayrollSgkDocument" ADD COLUMN "workplaceId" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "PayrollSgkWorkplace_companyId_name_key" ON "PayrollSgkWorkplace"("companyId", "name");

-- CreateIndex
CREATE INDEX "PayrollPersonnelCard_sgkWorkplaceId_idx" ON "PayrollPersonnelCard"("sgkWorkplaceId");

-- AddForeignKey
ALTER TABLE "PayrollSgkWorkplace" ADD CONSTRAINT "PayrollSgkWorkplace_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "GroupCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollSgkWorkplace" ADD CONSTRAINT "PayrollSgkWorkplace_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPersonnelCard" ADD CONSTRAINT "PayrollPersonnelCard_sgkWorkplaceId_fkey" FOREIGN KEY ("sgkWorkplaceId") REFERENCES "PayrollSgkWorkplace"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollSgkDocument" ADD CONSTRAINT "PayrollSgkDocument_workplaceId_fkey" FOREIGN KEY ("workplaceId") REFERENCES "PayrollSgkWorkplace"("id") ON DELETE SET NULL ON UPDATE CASCADE;
