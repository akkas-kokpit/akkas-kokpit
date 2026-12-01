-- Kapso'nun ekranından elle yazılan cevaplar da Kokpit'te görünsün
ALTER TABLE "ReceivableMessage" ALTER COLUMN "balance" DROP NOT NULL;
ALTER TABLE "ReceivableMessage" ADD COLUMN "fromKapso" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ReceivableMessage" ADD COLUMN "text" TEXT;
