-- Şahsi araç bilgisi kişi kartına (PersonnelProfile) taşınır: kişi kartında ve
-- Profilim'de şahsi cep gibi düzenlenir.
ALTER TABLE "PersonnelProfile" ADD COLUMN "personalVehiclePlate" TEXT,
ADD COLUMN "personalVehicleModel" TEXT;

-- User'da girilmiş olanlar kişi kartına kopyalanır (kartı olmayan için kart açılır)
INSERT INTO "PersonnelProfile" ("userId", "personalVehiclePlate", "personalVehicleModel", "updatedAt")
SELECT "id", "personalVehiclePlate", "personalVehicleModel", NOW()
FROM "User"
WHERE "personalVehiclePlate" IS NOT NULL OR "personalVehicleModel" IS NOT NULL
ON CONFLICT ("userId") DO UPDATE SET
  "personalVehiclePlate" = EXCLUDED."personalVehiclePlate",
  "personalVehicleModel" = EXCLUDED."personalVehicleModel";

ALTER TABLE "User" DROP COLUMN "personalVehiclePlate",
DROP COLUMN "personalVehicleModel";
