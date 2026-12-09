-- Cari Borçlar: bakiye bu kadar günden eskiyse (güncel Excel yüklenmediyse) mesaj gitmez
ALTER TABLE "ReceivableRuleSetting" ADD COLUMN "maxBalanceAge" INTEGER NOT NULL DEFAULT 14;
