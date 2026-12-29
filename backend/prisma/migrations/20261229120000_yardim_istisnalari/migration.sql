-- Kreş / gündüz bakımevi yardımı (GVK 23/1-16): ek ödeme türü ve Personel Parametreleri → Sosyal Yardım GV istisnası (2026: çocuk başı aylık 16.515 TL)
INSERT INTO "PayrollAdjustmentType" ("category", "code", "name", "isNet")
VALUES ('AID', '76', 'Kreş Yardımı', true)
ON CONFLICT ("code") DO NOTHING;

UPDATE "PayrollParameterSet"
SET "social" = '{"kresGvMonthly": "16515"}'::jsonb || "social"::jsonb
WHERE NOT ("social"::jsonb ? 'kresGvMonthly');
