-- CreateEnum
CREATE TYPE "VehicleUsage" AS ENUM ('FIXED', 'POOL');

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "usageType" "VehicleUsage" NOT NULL DEFAULT 'FIXED';

-- AlterTable
ALTER TABLE "VehicleAssignment" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "VehicleAssignment_startedAt_idx" ON "VehicleAssignment"("startedAt");

-- Eski kural (aynı anda tek açık atama) yerine zaman aralığına dayalı çakışma kuralı.
DROP INDEX IF EXISTS "VehicleAssignment_active_vehicle_key";
DROP INDEX IF EXISTS "VehicleAssignment_active_user_key";

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Bir araç aynı zaman aralığında iki kişiye atanamaz
ALTER TABLE "VehicleAssignment"
  ADD CONSTRAINT "VehicleAssignment_vehicle_no_overlap"
  EXCLUDE USING gist (
    "vehicleId" WITH =,
    tsrange("startedAt", COALESCE("endedAt", 'infinity'::timestamp)) WITH &&
  );

-- Bir kişiye aynı zaman aralığında iki araç atanamaz
ALTER TABLE "VehicleAssignment"
  ADD CONSTRAINT "VehicleAssignment_user_no_overlap"
  EXCLUDE USING gist (
    "userId" WITH =,
    tsrange("startedAt", COALESCE("endedAt", 'infinity'::timestamp)) WITH &&
  );