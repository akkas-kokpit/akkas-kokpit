-- Hukuki ve özel dosyada müşteri, müşteri listesinden seçilebilir. Var olan dosyalar değişmez.

-- AlterTable
ALTER TABLE "LegalCase" ADD COLUMN "customerId" INTEGER;

-- CreateIndex
CREATE INDEX "LegalCase_customerId_idx" ON "LegalCase"("customerId");

-- AddForeignKey
ALTER TABLE "LegalCase" ADD CONSTRAINT "LegalCase_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
