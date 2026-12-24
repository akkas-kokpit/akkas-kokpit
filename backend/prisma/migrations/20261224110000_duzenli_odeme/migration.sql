-- Düzenli ödeyen firmaya mesaj gitmez: son N günde ödeme geldi ve açıkta tek fatura kaldı
-- ya da kalan borç gelen ödemenin X katını geçmiyor (karar 24 Aralık)
ALTER TABLE "ReceivableRuleSetting" ADD COLUMN "regularDays" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "ReceivableRuleSetting" ADD COLUMN "regularRatio" DECIMAL(6,2) NOT NULL DEFAULT 2;
