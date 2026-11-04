-- CreateTable
CREATE TABLE "Customer" (
    "id" SERIAL NOT NULL,
    "importKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "address1" TEXT,
    "address2" TEXT,
    "district" TEXT,
    "city" TEXT,
    "taxOffice" TEXT,
    "taxNumber" TEXT,
    "tcNo" TEXT,
    "searchText" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Customer_importKey_key" ON "Customer"("importKey");

-- CreateIndex
CREATE INDEX "Customer_name_idx" ON "Customer"("name");

-- CreateIndex
CREATE INDEX "Customer_taxNumber_idx" ON "Customer"("taxNumber");
