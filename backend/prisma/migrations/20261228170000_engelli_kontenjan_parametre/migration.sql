-- Engelli çalıştırma yükümlülüğü (İş K. md. 30) Personel Parametreleri'ne: kontenjan %, işçi eşiği, eksik kişi başı aylık idari para cezası (2026)
UPDATE "PayrollParameterSet"
SET "allowances" = '{"disabledQuotaPercent": "3", "disabledQuotaThreshold": "50", "disabledPenalty": "37748"}'::jsonb || "allowances"::jsonb
WHERE NOT ("allowances"::jsonb ? 'disabledQuotaPercent');
