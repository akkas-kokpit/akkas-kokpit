-- CreateTable
CREATE TABLE "VehicleServiceHold" (
    "id" SERIAL NOT NULL,
    "vehicleId" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expectedEndAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "reason" TEXT,
    "createdById" INTEGER NOT NULL,
    "endedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleServiceHold_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VehicleServiceHold_vehicleId_endedAt_idx" ON "VehicleServiceHold"("vehicleId", "endedAt");

-- AddForeignKey
ALTER TABLE "VehicleServiceHold" ADD CONSTRAINT "VehicleServiceHold_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
