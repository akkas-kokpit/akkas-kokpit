-- Uzman, kendisine atalı firmayı da kendi listesinden çıkarabilsin: atama değişmez, firma listesinde görünmez
ALTER TABLE "IsgListedFirm" ADD COLUMN "hidden" BOOLEAN NOT NULL DEFAULT false;
