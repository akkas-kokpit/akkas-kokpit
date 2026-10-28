-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "lastKnownKm" INTEGER,
ADD COLUMN     "registrationOwner" TEXT;

-- CreateTable
CREATE TABLE "VehiclePolicy" (
    "id" SERIAL NOT NULL,
    "vehicleId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "insuranceCompany" TEXT NOT NULL,
    "policyNumber" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "premium" DECIMAL(14,2),
    "sentToAccounting" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehiclePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleTax" (
    "id" SERIAL NOT NULL,
    "vehicleId" INTEGER NOT NULL,
    "period" TEXT NOT NULL,
    "taxType" TEXT NOT NULL DEFAULT 'MTV',
    "dueDate" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "isPaid" BOOLEAN NOT NULL DEFAULT false,
    "paymentDate" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleTax_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleMaintenance" (
    "id" SERIAL NOT NULL,
    "vehicleId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "mileage" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "serviceName" TEXT NOT NULL,
    "servicePhone" TEXT,
    "operations" TEXT NOT NULL,
    "amount" DECIMAL(14,2),
    "nextDate" DATE,
    "nextMileage" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleMaintenance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleInspection" (
    "id" SERIAL NOT NULL,
    "vehicleId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "validUntil" DATE NOT NULL,
    "institution" TEXT NOT NULL DEFAULT 'TÜVTÜRK',
    "result" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleInspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleTollTag" (
    "id" SERIAL NOT NULL,
    "vehicleId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "institution" TEXT NOT NULL,
    "tagNumber" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleTollTag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleFuelProfile" (
    "id" SERIAL NOT NULL,
    "vehicleId" INTEGER NOT NULL,
    "fuelType" TEXT NOT NULL,
    "hasRing" BOOLEAN,
    "hasCard" BOOLEAN,
    "hasUtts" BOOLEAN,
    "installationPoint" TEXT,
    "hasUttsInvoice" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleFuelProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleTireProfile" (
    "id" SERIAL NOT NULL,
    "vehicleId" INTEGER NOT NULL,
    "size" TEXT NOT NULL,
    "storageLocation" TEXT,
    "responsiblePerson" TEXT,
    "nextChangeDate" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleTireProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleTireChange" (
    "id" SERIAL NOT NULL,
    "profileId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "operation" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "supplier" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleTireChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VehiclePolicy_vehicleId_endDate_idx" ON "VehiclePolicy"("vehicleId", "endDate");

-- CreateIndex
CREATE INDEX "VehiclePolicy_endDate_idx" ON "VehiclePolicy"("endDate");

-- CreateIndex
CREATE INDEX "VehicleTax_vehicleId_dueDate_idx" ON "VehicleTax"("vehicleId", "dueDate");

-- CreateIndex
CREATE INDEX "VehicleTax_isPaid_dueDate_idx" ON "VehicleTax"("isPaid", "dueDate");

-- CreateIndex
CREATE INDEX "VehicleMaintenance_vehicleId_date_idx" ON "VehicleMaintenance"("vehicleId", "date");

-- CreateIndex
CREATE INDEX "VehicleMaintenance_nextDate_idx" ON "VehicleMaintenance"("nextDate");

-- CreateIndex
CREATE INDEX "VehicleInspection_vehicleId_validUntil_idx" ON "VehicleInspection"("vehicleId", "validUntil");

-- CreateIndex
CREATE INDEX "VehicleInspection_validUntil_idx" ON "VehicleInspection"("validUntil");

-- CreateIndex
CREATE INDEX "VehicleTollTag_vehicleId_isActive_idx" ON "VehicleTollTag"("vehicleId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleFuelProfile_vehicleId_key" ON "VehicleFuelProfile"("vehicleId");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleTireProfile_vehicleId_key" ON "VehicleTireProfile"("vehicleId");

-- CreateIndex
CREATE INDEX "VehicleTireProfile_nextChangeDate_idx" ON "VehicleTireProfile"("nextChangeDate");

-- CreateIndex
CREATE INDEX "VehicleTireChange_profileId_date_idx" ON "VehicleTireChange"("profileId", "date");

-- AddForeignKey
ALTER TABLE "VehiclePolicy" ADD CONSTRAINT "VehiclePolicy_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleTax" ADD CONSTRAINT "VehicleTax_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleMaintenance" ADD CONSTRAINT "VehicleMaintenance_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleInspection" ADD CONSTRAINT "VehicleInspection_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleTollTag" ADD CONSTRAINT "VehicleTollTag_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleFuelProfile" ADD CONSTRAINT "VehicleFuelProfile_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleTireProfile" ADD CONSTRAINT "VehicleTireProfile_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleTireChange" ADD CONSTRAINT "VehicleTireChange_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "VehicleTireProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
