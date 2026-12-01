-- AlterTable
ALTER TABLE "Visit" ADD COLUMN     "checkedOutAutomatically" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "VisitLocation" ADD COLUMN     "autoCheckoutTime" TEXT DEFAULT '18:00';
