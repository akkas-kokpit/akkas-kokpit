-- Küçük bakiye sınırı 1.000 TL (karar 24 Aralık): eski denemeden 100 olarak kalan ayarı düzelt.
-- Başka bir değere elle ayarlandıysa dokunulmaz.
UPDATE "ReceivableRuleSetting" SET "minBalance" = 1000 WHERE "minBalance" = 100;
