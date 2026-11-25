-- AlterTable
ALTER TABLE "PersonnelAsset" ADD COLUMN     "operatorId" INTEGER,
ADD COLUMN     "operatorOther" TEXT,
ADD COLUMN     "phoneNumber" TEXT;

-- CreateTable
CREATE TABLE "PhoneOperator" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhoneOperator_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PhoneOperator_name_key" ON "PhoneOperator"("name");

-- CreateIndex
CREATE INDEX "PersonnelAsset_operatorId_idx" ON "PersonnelAsset"("operatorId");

-- AddForeignKey
ALTER TABLE "PersonnelAsset" ADD CONSTRAINT "PersonnelAsset_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "PhoneOperator"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Varsayılan operatörler
INSERT INTO "PhoneOperator" ("name", "sortOrder") VALUES
  ('Turkcell', 1),
  ('Vodafone', 2),
  ('Türk Telekom', 3)
ON CONFLICT ("name") DO NOTHING;