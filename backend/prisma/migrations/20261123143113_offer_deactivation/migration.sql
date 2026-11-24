-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OfferEventType" ADD VALUE 'DEACTIVATED';
ALTER TYPE "OfferEventType" ADD VALUE 'REACTIVATED';

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "deactivatedAt" TIMESTAMP(3),
ADD COLUMN     "deactivatedById" INTEGER,
ADD COLUMN     "deactivationReason" TEXT;

-- CreateIndex
CREATE INDEX "Offer_deactivatedAt_idx" ON "Offer"("deactivatedAt");

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_deactivatedById_fkey" FOREIGN KEY ("deactivatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
