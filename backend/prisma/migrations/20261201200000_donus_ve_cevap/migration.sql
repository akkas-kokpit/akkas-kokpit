-- Elle yazılan cevaplar artık Kokpit'ten de gidebilir: alan adı genelleşti
ALTER TABLE "ReceivableMessage" RENAME COLUMN "fromKapso" TO "manual";

-- Art arda dönüş alınmayan şablon sayısı (sonra "Aranmalı")
ALTER TABLE "ReceivableRuleSetting" ADD COLUMN "maxUnanswered" INTEGER NOT NULL DEFAULT 2;
