-- Raporlu ve ücretsiz izinler yıllık izinden düşülmez: eski kayıtlarda işaret varsa kaldır
UPDATE "UserLeave"
SET "deductAnnual" = false
WHERE "type" IN ('SICK', 'UNPAID') AND "deductAnnual" = true;
