-- CreateEnum
CREATE TYPE "TransportMode" AS ENUM ('COMPANY_VEHICLE', 'PERSONAL_VEHICLE', 'PUBLIC_TRANSPORT');

-- DropForeignKey
ALTER TABLE "DailyEntry" DROP CONSTRAINT "DailyEntry_vehicleId_fkey";

-- AlterTable
ALTER TABLE "DailyEntry" ADD COLUMN     "personalPlate" TEXT,
ADD COLUMN     "transportMode" "TransportMode" NOT NULL DEFAULT 'COMPANY_VEHICLE',
ALTER COLUMN "vehicleId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "personalVehicleModel" TEXT,
ADD COLUMN     "personalVehiclePlate" TEXT;

-- AddForeignKey
ALTER TABLE "DailyEntry" ADD CONSTRAINT "DailyEntry_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
