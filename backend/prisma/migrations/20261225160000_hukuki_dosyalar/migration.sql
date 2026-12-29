-- Hukuki Dosyalar: avukatların tuttuğu dosya listesine uygun alanlar

-- AlterEnum: Talimat ve Değişik iş dosyaları
ALTER TYPE "LegalCaseType" ADD VALUE 'INSTRUCTION';
ALTER TYPE "LegalCaseType" ADD VALUE 'MISC';

-- CreateEnum
CREATE TYPE "LegalFollowState" AS ENUM ('OBJECTED', 'STOPPED', 'LAPSED');

-- AlterTable: firma ya da müşteri adına dosya, konu zorunlu değil, icranın gidişi, yatan para, pasif
ALTER TABLE "LegalCase"
    ALTER COLUMN "companyId" DROP NOT NULL,
    ALTER COLUMN "subject" DROP NOT NULL,
    ADD COLUMN "clientName" TEXT,
    ADD COLUMN "followState" "LegalFollowState",
    ADD COLUMN "paidAmount" DECIMAL(14,2),
    ADD COLUMN "paidAt" DATE,
    ADD COLUMN "passiveAt" TIMESTAMP(3);
