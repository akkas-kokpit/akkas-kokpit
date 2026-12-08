-- CreateEnum
CREATE TYPE "WorkLocation" AS ENUM ('OFFICE', 'REMOTE', 'HYBRID', 'FIELD');

-- AlterTable
ALTER TABLE "PersonnelProfile" ADD COLUMN     "workLocation" "WorkLocation";

-- CreateIndex
CREATE INDEX "PersonnelProfile_workLocation_idx" ON "PersonnelProfile"("workLocation");
