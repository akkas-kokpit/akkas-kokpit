-- Teklifler: alanlar, teklif türleri, Word şablonları, teklifler, sözleşmeler, hareketler

-- CreateEnum
CREATE TYPE "OfferPriceUnit" AS ENUM ('MONTHLY', 'ONE_TIME');

-- CreateEnum
CREATE TYPE "OfferTemplateKind" AS ENUM ('OFFER', 'CONTRACT_NEW', 'CONTRACT_EXISTING');

-- CreateEnum
CREATE TYPE "OfferStatus" AS ENUM ('PREPARED', 'SENT', 'CONTRACTED');

-- CreateEnum
CREATE TYPE "OfferContractKind" AS ENUM ('NEW_CUSTOMER', 'EXISTING_CUSTOMER');

-- CreateEnum
CREATE TYPE "OfferEventType" AS ENUM ('CREATED', 'UPDATED', 'WORD_DOWNLOADED', 'PDF_DOWNLOADED', 'EMAILED', 'WHATSAPP_SHARED', 'CONTRACT_CREATED', 'CONTRACT_UPDATED');

-- CreateTable
CREATE TABLE "OfferArea" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "startNumber" INTEGER NOT NULL DEFAULT 10000,
    "nextNumber" INTEGER NOT NULL DEFAULT 10000,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfferArea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfferType" (
    "id" SERIAL NOT NULL,
    "areaId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "priceUnit" "OfferPriceUnit" NOT NULL DEFAULT 'ONE_TIME',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfferType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfferTemplate" (
    "id" SERIAL NOT NULL,
    "typeId" INTEGER NOT NULL,
    "kind" "OfferTemplateKind" NOT NULL,
    "fileName" TEXT NOT NULL,
    "storedName" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploadedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfferTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Offer" (
    "id" SERIAL NOT NULL,
    "number" TEXT NOT NULL,
    "areaId" INTEGER NOT NULL,
    "typeId" INTEGER NOT NULL,
    "templateId" INTEGER NOT NULL,
    "customerId" INTEGER,
    "customerName" TEXT NOT NULL,
    "customerAddress" TEXT,
    "offerDate" DATE NOT NULL,
    "price" INTEGER NOT NULL,
    "priceUnit" "OfferPriceUnit" NOT NULL,
    "status" "OfferStatus" NOT NULL DEFAULT 'PREPARED',
    "salesVisitId" INTEGER,
    "docxStoredName" TEXT NOT NULL,
    "pdfStoredName" TEXT,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfferContract" (
    "id" SERIAL NOT NULL,
    "offerId" INTEGER NOT NULL,
    "kind" "OfferContractKind" NOT NULL,
    "templateId" INTEGER NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerAddress" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "contractDate" DATE NOT NULL,
    "docxStoredName" TEXT NOT NULL,
    "pdfStoredName" TEXT,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfferContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfferEvent" (
    "id" SERIAL NOT NULL,
    "offerId" INTEGER NOT NULL,
    "actorId" INTEGER,
    "type" "OfferEventType" NOT NULL,
    "document" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfferEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OfferArea_name_key" ON "OfferArea"("name");

-- CreateIndex
CREATE UNIQUE INDEX "OfferArea_code_key" ON "OfferArea"("code");

-- CreateIndex
CREATE UNIQUE INDEX "OfferType_areaId_name_key" ON "OfferType"("areaId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "OfferTemplate_storedName_key" ON "OfferTemplate"("storedName");

-- CreateIndex
CREATE INDEX "OfferTemplate_typeId_kind_createdAt_idx" ON "OfferTemplate"("typeId", "kind", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Offer_number_key" ON "Offer"("number");

-- CreateIndex
CREATE UNIQUE INDEX "Offer_docxStoredName_key" ON "Offer"("docxStoredName");

-- CreateIndex
CREATE UNIQUE INDEX "Offer_pdfStoredName_key" ON "Offer"("pdfStoredName");

-- CreateIndex
CREATE INDEX "Offer_createdById_createdAt_idx" ON "Offer"("createdById", "createdAt");

-- CreateIndex
CREATE INDEX "Offer_status_idx" ON "Offer"("status");

-- CreateIndex
CREATE INDEX "Offer_offerDate_idx" ON "Offer"("offerDate");

-- CreateIndex
CREATE UNIQUE INDEX "OfferContract_offerId_key" ON "OfferContract"("offerId");

-- CreateIndex
CREATE UNIQUE INDEX "OfferContract_docxStoredName_key" ON "OfferContract"("docxStoredName");

-- CreateIndex
CREATE UNIQUE INDEX "OfferContract_pdfStoredName_key" ON "OfferContract"("pdfStoredName");

-- CreateIndex
CREATE INDEX "OfferEvent_offerId_createdAt_idx" ON "OfferEvent"("offerId", "createdAt");

-- AddForeignKey
ALTER TABLE "OfferType" ADD CONSTRAINT "OfferType_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "OfferArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferTemplate" ADD CONSTRAINT "OfferTemplate_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "OfferType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferTemplate" ADD CONSTRAINT "OfferTemplate_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "OfferArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "OfferType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "OfferTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_salesVisitId_fkey" FOREIGN KEY ("salesVisitId") REFERENCES "SalesVisit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferContract" ADD CONSTRAINT "OfferContract_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferContract" ADD CONSTRAINT "OfferContract_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "OfferTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferContract" ADD CONSTRAINT "OfferContract_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferEvent" ADD CONSTRAINT "OfferEvent_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferEvent" ADD CONSTRAINT "OfferEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ------------------------------------------------------------
-- Başlangıç verisi: KVKK alanı, iki teklif türü ve hazır Word şablonları
-- (şablon dosyaları backend/assets/offer-templates klasöründe)
-- ------------------------------------------------------------
INSERT INTO "OfferArea" ("name", "code", "startNumber", "nextNumber", "updatedAt")
VALUES ('KVKK', 'KVK', 10000, 10000, CURRENT_TIMESTAMP);

INSERT INTO "OfferType" ("areaId", "name", "priceUnit", "sortOrder", "updatedAt")
SELECT "id", 'ProKVK Aylık Üyelik', 'MONTHLY', 1, CURRENT_TIMESTAMP FROM "OfferArea" WHERE "code" = 'KVK';

INSERT INTO "OfferType" ("areaId", "name", "priceUnit", "sortOrder", "updatedAt")
SELECT "id", 'KVKK Danışmanlık', 'ONE_TIME', 2, CURRENT_TIMESTAMP FROM "OfferArea" WHERE "code" = 'KVK';

INSERT INTO "OfferTemplate" ("typeId", "kind", "fileName", "storedName", "size")
SELECT t."id", v."kind"::"OfferTemplateKind", v."fileName", v."storedName", 0
FROM "OfferType" t
JOIN (VALUES
  ('ProKVK Aylık Üyelik', 'OFFER', 'KVKK Teklifi (Uzun).docx', 'asset:kvkk-prokvk-teklif.docx'),
  ('ProKVK Aylık Üyelik', 'CONTRACT_NEW', 'ProKVK Hizmet Sözleşmesi - Yeni Firmalar.docx', 'asset:kvkk-prokvk-sozlesme-yeni.docx'),
  ('ProKVK Aylık Üyelik', 'CONTRACT_EXISTING', 'ProKVK Hizmet Sözleşmesi - Mevcut Firmalar.docx', 'asset:kvkk-prokvk-sozlesme-mevcut.docx'),
  ('KVKK Danışmanlık', 'OFFER', 'KVKK Danışmanlık Teklifi.docx', 'asset:kvkk-danismanlik-teklif.docx')
) AS v("typeName", "kind", "fileName", "storedName") ON v."typeName" = t."name";

-- Admin rolüne (isSystem) yeni izinler açılır; diğer rollere Yetkilendirme'den verilir.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT r."id", p."permission"
FROM "Role" r
CROSS JOIN (VALUES ('offers:create'), ('offers:view-all'), ('offers:manage-areas')) AS p("permission")
WHERE r."isSystem" = true
ON CONFLICT DO NOTHING;
