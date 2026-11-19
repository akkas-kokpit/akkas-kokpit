-- Sabit araç notlarını günlük nota çevirir (bir kerelik, veri taşıma).
-- 5 Kasım - 18 Kasım arasında sabit araç notu güne değil atamaya yazılıyordu,
-- sadece not geçmişinde günüyle duruyordu. Her atama + gün için o günün
-- en son notu, o günün yönetici notu olarak yazılır.
-- Tablo yapısı değişmez. İki kez çalışsa da sonuç aynı olur.

INSERT INTO "DailyVehicleManagerNote"
  ("assignmentId", "reportDate", "note", "createdById", "updatedById", "createdAt", "updatedAt")
SELECT
  latest."assignmentId",
  latest."reportDate",
  latest."newNote",
  latest."actorId",
  latest."actorId",
  latest."createdAt",
  latest."createdAt"
FROM (
  SELECT DISTINCT ON (h."assignmentId", h."reportDate")
    h."assignmentId", h."reportDate", h."newNote", h."actorId", h."createdAt"
  FROM "DailyVehicleManagerNoteHistory" h
  JOIN "VehicleAssignment" a ON a."id" = h."assignmentId"
  JOIN "Vehicle" v ON v."id" = a."vehicleId"
  WHERE v."usageType" = 'FIXED'
    AND a."cancelledAt" IS NULL
  ORDER BY h."assignmentId", h."reportDate", h."createdAt" DESC, h."id" DESC
) latest
ON CONFLICT ("assignmentId", "reportDate") DO UPDATE
SET
  "note"        = EXCLUDED."note",
  "updatedById" = EXCLUDED."updatedById",
  "updatedAt"   = EXCLUDED."updatedAt"
-- O gün için daha yeni bir günlük not varsa ona dokunma
WHERE "DailyVehicleManagerNote"."updatedAt" < EXCLUDED."updatedAt";