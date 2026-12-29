-- Engelli / süreğen hastalıklı çocuk izni (4857 ek md. 2): izin türü, puantaj günü, Personel Kartı hakkı
ALTER TYPE "LeaveType" ADD VALUE IF NOT EXISTS 'DISABLED_CHILD';
ALTER TABLE "PayrollTimesheet" ADD COLUMN "childCareLeaveDays" DECIMAL(5,1) NOT NULL DEFAULT 0;
ALTER TABLE "PayrollPersonnelCard" ADD COLUMN "disabledChildCare" BOOLEAN NOT NULL DEFAULT false;
