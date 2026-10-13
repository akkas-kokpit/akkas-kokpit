-- CreateEnum
CREATE TYPE "AssignmentKind" AS ENUM ('REGULAR', 'TEMPORARY');

-- CreateEnum
CREATE TYPE "AssignmentEndReason" AS ENUM ('ENDED_EARLY', 'HANDED_OVER', 'LENT', 'TAKEN_FOR_DAY', 'TAKEN_BACK');

-- CreateEnum
CREATE TYPE "AssignmentEventType" AS ENUM ('CREATED', 'UPDATED', 'ENDED', 'CANCELLED');

-- AlterTable
ALTER TABLE "VehicleAssignment" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" INTEGER,
ADD COLUMN     "endReason" "AssignmentEndReason",
ADD COLUMN     "endedById" INTEGER,
ADD COLUMN     "kind" "AssignmentKind" NOT NULL DEFAULT 'REGULAR',
ADD COLUMN     "lentFromId" INTEGER,
ADD COLUMN     "resumedFromId" INTEGER;

-- CreateTable
CREATE TABLE "AssignmentEvent" (
    "id" SERIAL NOT NULL,
    "assignmentId" INTEGER NOT NULL,
    "type" "AssignmentEventType" NOT NULL,
    "actorId" INTEGER NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssignmentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssignmentEvent_assignmentId_idx" ON "AssignmentEvent"("assignmentId");

-- CreateIndex
CREATE INDEX "AssignmentEvent_createdAt_idx" ON "AssignmentEvent"("createdAt");

-- CreateIndex
CREATE INDEX "VehicleAssignment_cancelledAt_idx" ON "VehicleAssignment"("cancelledAt");

-- AddForeignKey
ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_endedById_fkey" FOREIGN KEY ("endedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_lentFromId_fkey" FOREIGN KEY ("lentFromId") REFERENCES "VehicleAssignment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_resumedFromId_fkey" FOREIGN KEY ("resumedFromId") REFERENCES "VehicleAssignment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentEvent" ADD CONSTRAINT "AssignmentEvent_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "VehicleAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentEvent" ADD CONSTRAINT "AssignmentEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Çakışma kuralları: iptal edilmiş atamalar hesaba katılmaz
ALTER TABLE "VehicleAssignment" DROP CONSTRAINT "VehicleAssignment_vehicle_no_overlap";
ALTER TABLE "VehicleAssignment" DROP CONSTRAINT "VehicleAssignment_user_no_overlap";

ALTER TABLE "VehicleAssignment"
  ADD CONSTRAINT "VehicleAssignment_vehicle_no_overlap"
  EXCLUDE USING gist (
    "vehicleId" WITH =,
    tsrange("startedAt", COALESCE("endedAt", 'infinity'::timestamp)) WITH &&
  )
  WHERE ("cancelledAt" IS NULL);

ALTER TABLE "VehicleAssignment"
  ADD CONSTRAINT "VehicleAssignment_user_no_overlap"
  EXCLUDE USING gist (
    "userId" WITH =,
    tsrange("startedAt", COALESCE("endedAt", 'infinity'::timestamp)) WITH &&
  )
  WHERE ("cancelledAt" IS NULL);