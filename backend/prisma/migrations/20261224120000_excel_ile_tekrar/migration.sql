-- Mesaj gittikten sonra yeni Excel yüklenip bakiye yeniden okunmadan tekrar gitmez;
-- en az bekleme 15 günden 10 güne iner (karar 24 Aralık). Ayar elle değiştirildiyse dokunulmaz.
ALTER TABLE "ReceivableRuleSetting" ADD COLUMN "resendAfterImport" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "ReceivableRuleSetting" ALTER COLUMN "resendDays" SET DEFAULT 10;
UPDATE "ReceivableRuleSetting" SET "resendDays" = 10 WHERE "resendDays" = 15;
-- Düzenli ödeme süresi 30 gün (önceki yama 35 ile uygulandıysa)
UPDATE "ReceivableRuleSetting" SET "regularDays" = 30 WHERE "regularDays" = 35;
