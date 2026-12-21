-- Ek Ödeme ve Kesinti Fişleri (DİA PER1300)

-- AlterEnum
ALTER TYPE "PayrollAdjustmentKind" ADD VALUE 'NET_GROSSUP_EARNING';
ALTER TYPE "PayrollAdjustmentKind" ADD VALUE 'GROSS_DEDUCTION';

-- AlterTable
ALTER TABLE "PayrollAdjustment" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'EARNING',
ADD COLUMN "isNet" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "code" TEXT,
ADD COLUMN "date" DATE,
ADD COLUMN "quantity" DECIMAL(10,2),
ADD COLUMN "paymentUnit" TEXT NOT NULL DEFAULT 'AY',
ADD COLUMN "unitAmount" DECIMAL(14,2),
ADD COLUMN "includeInPayroll" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "updatedById" INTEGER,
ADD COLUMN "updatedAt" TIMESTAMP(3);

-- Mevcut kalemler: tür, tarih ve tutar
UPDATE "PayrollAdjustment" a SET
  "category" = CASE a."kind"::text WHEN 'NET_DEDUCTION' THEN 'DEDUCTION' WHEN 'NET_EARNING' THEN 'AID' ELSE 'EARNING' END,
  "isNet" = (a."kind"::text = 'NET_EARNING' OR a."kind"::text = 'NET_DEDUCTION'),
  "unitAmount" = a."amount",
  "date" = make_date(p."year", p."month", 1)
FROM "PayrollPeriod" p
WHERE p."id" = a."periodId";

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "PayrollAdjustmentType" (
    "id" SERIAL NOT NULL,
    "category" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isNet" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollAdjustmentType_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayrollAdjustmentType_code_key" ON "PayrollAdjustmentType"("code");

-- Başlangıç işlem kodları (Ek Ödeme ve Kesinti Fişleri → Diğer → İşlem Kodları'ndan değiştirilebilir)
INSERT INTO "PayrollAdjustmentType" ("category", "code", "name", "isNet") VALUES
  ('EARNING', '01', 'Prim', false),
  ('EARNING', '02', 'İkramiye', false),
  ('EARNING', '03', 'Satış Primi', false),
  ('EARNING', '04', 'Fazla Mesai Farkı', false),
  ('EARNING', '05', 'Kasa Tazminatı', false),
  ('EARNING', '06', 'Bayram Harçlığı', true),
  ('DEDUCTION', '51', 'Avans', true),
  ('DEDUCTION', '52', 'İcra', true),
  ('DEDUCTION', '53', 'Nafaka', true),
  ('DEDUCTION', '54', 'Sendika Aidatı', true),
  ('DEDUCTION', '55', 'Özel Sağlık Sigortası', true),
  ('DEDUCTION', '56', 'Ücretsiz İzin Kesintisi', false),
  ('AID', '71', 'Yemek Yardımı', true),
  ('AID', '72', 'Yol Yardımı', true),
  ('AID', '73', 'Çocuk Yardımı', true),
  ('AID', '74', 'Aile Yardımı', true),
  ('AID', '75', 'Yakacak Yardımı', true);
