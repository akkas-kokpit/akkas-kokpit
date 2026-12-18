-- Çalışan onaylı iznini iptal etti / işe erken döndü
ALTER TABLE "UserLeave" ADD COLUMN "ownerChangedAt" TIMESTAMP(3);
ALTER TABLE "UserLeave" ADD COLUMN "originalEndDate" DATE;
