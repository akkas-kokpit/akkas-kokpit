-- Rapor kapağındaki firma logosu
ALTER TABLE "Checkup" ADD COLUMN     "coverLogoMimeType" TEXT,
ADD COLUMN     "coverLogoStoredName" TEXT,
ADD COLUMN     "coverLogoUpdatedAt" TIMESTAMP(3);
