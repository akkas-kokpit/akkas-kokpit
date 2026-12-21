-- Günün kiminle geçtiği (Bireysel / hekim adı); bölge artık boş olabilir
ALTER TABLE "IsgDayNote" ADD COLUMN "companion" TEXT;
ALTER TABLE "IsgDayNote" ALTER COLUMN "text" SET DEFAULT '';
