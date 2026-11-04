-- CreateEnum
CREATE TYPE "VehicleLocation" AS ENUM ('EUROPE', 'ANATOLIA', 'OTHER');

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "city" TEXT,
ADD COLUMN     "location" "VehicleLocation";

-- AlterTable
ALTER TABLE "VehicleAssignment" ADD COLUMN     "city" TEXT,
ADD COLUMN     "location" "VehicleLocation";
