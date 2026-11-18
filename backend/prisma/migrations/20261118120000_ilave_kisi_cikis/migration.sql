
-- Çıkarılan ilave kişi silinmez:
-- Çıkarıldığı an ve çıkaran kişi tutulur.

ALTER TABLE "VehicleAssignmentPassenger"
ADD COLUMN "removedAt" TIMESTAMP(3),
ADD COLUMN "removedById" INTEGER;

ALTER TABLE "AssignmentDayPassenger"
ADD COLUMN "removedAt" TIMESTAMP(3),
ADD COLUMN "removedById" INTEGER;
