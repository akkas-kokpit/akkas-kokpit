-- Sabit araç notlarını not geçmişine aktarır (bir kerelik, veri taşıma).
-- Tablo yapısı değişmez. İki kez çalışsa da aynı kaydı tekrar eklemez.

-- 1) Atama oluşturulurken girilen ilk notlar (not geçmişinde hiç "eklendi" kaydı yoksa)
INSERT INTO "DailyVehicleManagerNoteHistory"
  ("assignmentId", "reportDate", "action", "oldNote", "newNote", "actorId", "createdAt")
SELECT
  e."assignmentId",
  (e."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Istanbul')::date,
  'CREATED'::"ManagerNoteAction",
  NULL,
  e."after"->>'note',
  e."actorId",
  e."createdAt"
FROM "AssignmentEvent" e
JOIN "VehicleAssignment" a ON a."id" = e."assignmentId"
JOIN "Vehicle" v ON v."id" = a."vehicleId"
WHERE e."type" = 'CREATED'
  AND v."usageType" = 'FIXED'
  AND a."cancelledAt" IS NULL
  AND a."resumedFromId" IS NULL -- sahibine geri dönüş kayıtları notu kopyalar, ayrı not değil
  AND COALESCE(TRIM(e."after"->>'note'), '') <> ''
  AND NOT EXISTS (
    SELECT 1 FROM "DailyVehicleManagerNoteHistory" h
    WHERE h."assignmentId" = e."assignmentId" AND h."action" = 'CREATED'
  );

-- 2) Sonradan değiştirilen notlar (atama geçmişindeki "not değişti" kayıtlarından)
INSERT INTO "DailyVehicleManagerNoteHistory"
  ("assignmentId", "reportDate", "action", "oldNote", "newNote", "actorId", "createdAt")
SELECT
  e."assignmentId",
  (e."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Istanbul')::date,
  (CASE
     WHEN COALESCE(TRIM(e."after"->>'note'), '') = '' THEN 'CLEARED'
     WHEN COALESCE(TRIM(e."before"->>'note'), '') = '' THEN 'CREATED'
     ELSE 'UPDATED'
   END)::"ManagerNoteAction",
  NULLIF(e."before"->>'note', ''),
  COALESCE(e."after"->>'note', ''),
  e."actorId",
  e."createdAt"
FROM "AssignmentEvent" e
JOIN "VehicleAssignment" a ON a."id" = e."assignmentId"
JOIN "Vehicle" v ON v."id" = a."vehicleId"
WHERE e."type" = 'UPDATED'
  AND v."usageType" = 'FIXED'
  AND a."cancelledAt" IS NULL
  AND COALESCE(e."before"->>'note', '') <> COALESCE(e."after"->>'note', '')
  AND NOT EXISTS (
    SELECT 1 FROM "DailyVehicleManagerNoteHistory" h
    WHERE h."assignmentId" = e."assignmentId" AND h."createdAt" = e."createdAt"
  );