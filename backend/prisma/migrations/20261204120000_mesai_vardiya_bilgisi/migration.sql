-- Mesai / vardiya bilgisi (kişi kartı > İş bilgileri). Yönetici girer.
-- Başlangıç saatinden önceki QR girişleri ÇSYS'de çalışma süresine sayılmaz.
ALTER TABLE "PersonnelProfile" ADD COLUMN "shiftName" TEXT;
ALTER TABLE "PersonnelProfile" ADD COLUMN "shiftStartTime" TEXT;
ALTER TABLE "PersonnelProfile" ADD COLUMN "shiftEndTime" TEXT;
ALTER TABLE "PersonnelProfile" ADD COLUMN "shiftDailyMinutes" INTEGER;
