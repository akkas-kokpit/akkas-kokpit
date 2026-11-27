-- Çalışma şekli (İş bilgileri): tam zamanlı / yarı zamanlı / danışman
CREATE TYPE "WorkType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONSULTANT');

ALTER TABLE "PersonnelProfile" ADD COLUMN "workType" "WorkType";

CREATE INDEX "PersonnelProfile_workType_idx" ON "PersonnelProfile"("workType");
