-- CreateEnum
CREATE TYPE "VehicleRequestStatus" AS ENUM ('PENDING', 'ASSIGNED', 'REJECTED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "AuditModule" ADD VALUE 'VEHICLE_REQUEST';

-- CreateTable
CREATE TABLE "VehicleRequest" (
    "id" SERIAL NOT NULL,
    "requesterId" INTEGER NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "destination" TEXT NOT NULL,
    "note" TEXT,
    "status" "VehicleRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" INTEGER,
    "decidedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "assignmentId" INTEGER,
    "cancelledAt" TIMESTAMP(3),
    "requesterSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VehicleRequest_assignmentId_key" ON "VehicleRequest"("assignmentId");

-- CreateIndex
CREATE INDEX "VehicleRequest_status_startAt_idx" ON "VehicleRequest"("status", "startAt");

-- CreateIndex
CREATE INDEX "VehicleRequest_requesterId_createdAt_idx" ON "VehicleRequest"("requesterId", "createdAt");

-- AddForeignKey
ALTER TABLE "VehicleRequest" ADD CONSTRAINT "VehicleRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleRequest" ADD CONSTRAINT "VehicleRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleRequest" ADD CONSTRAINT "VehicleRequest_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "VehicleAssignment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
