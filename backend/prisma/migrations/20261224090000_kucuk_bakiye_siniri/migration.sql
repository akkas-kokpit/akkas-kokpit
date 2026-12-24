-- Bu tutarın altındaki bakiyeye (kuruş farkı, küçük artık) hiç WhatsApp mesajı gitmez
ALTER TABLE "ReceivableRuleSetting" ADD COLUMN "minBalance" DECIMAL(16,2) NOT NULL DEFAULT 1000;
