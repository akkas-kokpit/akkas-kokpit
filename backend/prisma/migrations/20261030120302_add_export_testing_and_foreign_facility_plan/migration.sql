-- AlterTable
ALTER TABLE "Checkup" ADD COLUMN     "exportProductTesting" BOOLEAN,
ADD COLUMN     "exportProductTestingNote" TEXT,
ADD COLUMN     "foreignFacilityPlan" BOOLEAN,
ADD COLUMN     "foreignFacilityPlanNote" TEXT;
