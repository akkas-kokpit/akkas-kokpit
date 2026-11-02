-- AlterTable
ALTER TABLE "Checkup" ADD COLUMN     "carbonFootprintCalculated" BOOLEAN,
ADD COLUMN     "carbonFootprintCalculatedNote" TEXT,
ADD COLUMN     "companyOpinions" TEXT,
ADD COLUMN     "consultantOpinions" TEXT;
