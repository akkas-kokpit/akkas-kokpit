-- Hukuki Dosyalar: güncelleme tarihi (dosyaya en son bakılan gün). Var olan dosyalarda boş kalır.

-- AlterTable
ALTER TABLE "LegalCase" ADD COLUMN "checkedAt" DATE;
