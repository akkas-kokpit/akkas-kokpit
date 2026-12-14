-- Arka arkaya kaç cevapsız mesajdan sonra aranır: 2 → 3
ALTER TABLE "ReceivableRuleSetting" ALTER COLUMN "maxUnanswered" SET DEFAULT 3;
UPDATE "ReceivableRuleSetting" SET "maxUnanswered" = 3 WHERE "maxUnanswered" = 2;
