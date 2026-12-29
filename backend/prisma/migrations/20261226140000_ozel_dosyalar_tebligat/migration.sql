-- Hukuk Takip: özel dosyalar, icradan hukuki dosyaya aktarma, ihtarın tebliğ tarihi
-- Özel dosya izinleri bilerek hiçbir role (Admin dahil) eklenmez; Yetkilendirme'den verilir.

-- AlterEnum
ALTER TYPE "LegalDebtStage" ADD VALUE 'TRANSFERRED' BEFORE 'CLOSED';

-- AlterTable
ALTER TABLE "LegalCase"
    ADD COLUMN "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "personId" INTEGER,
    ADD COLUMN "debtId" INTEGER;

-- AlterTable
ALTER TABLE "LegalDebt"
    ADD COLUMN "noticeSentAt" DATE,
    ADD COLUMN "noticeDeliveredAt" DATE;

-- Var olan ihtarların gönderildiği tarih, ihtar aşamasının tarihidir
UPDATE "LegalDebt" d
SET "noticeSentAt" = s."date"
FROM (
    SELECT DISTINCT ON ("debtId") "debtId", "date"
    FROM "LegalDebtStep"
    WHERE "stage" = 'NOTICE' AND "deletedAt" IS NULL AND "date" IS NOT NULL
    ORDER BY "debtId", "id"
) s
WHERE s."debtId" = d."id";

-- CreateIndex
CREATE INDEX "LegalCase_personId_idx" ON "LegalCase"("personId");

-- CreateIndex
CREATE INDEX "LegalCase_debtId_idx" ON "LegalCase"("debtId");

-- AddForeignKey
ALTER TABLE "LegalCase" ADD CONSTRAINT "LegalCase_personId_fkey" FOREIGN KEY ("personId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalCase" ADD CONSTRAINT "LegalCase_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "LegalDebt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
