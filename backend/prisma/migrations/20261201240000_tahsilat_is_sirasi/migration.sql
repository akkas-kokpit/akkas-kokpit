-- Bugünkü iş sırası: arama sonucu girilen firma bu güne kadar sıraya girmez
ALTER TABLE "ReceivableFirm" ADD COLUMN "snoozeUntil" DATE;
ALTER TABLE "ReceivableFirm" ADD COLUMN "snoozeReason" TEXT;
