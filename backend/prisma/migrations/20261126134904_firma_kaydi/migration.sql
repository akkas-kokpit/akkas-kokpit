-- CreateEnum
CREATE TYPE "CustomerSource" AS ENUM ('CARI', 'USER');

-- CreateEnum
CREATE TYPE "CustomerLinkType" AS ENUM ('SELECTED', 'CREATED', 'AUTO', 'MANUAL');

-- CreateEnum
CREATE TYPE "ContactSourceType" AS ENUM ('VISIT', 'CHECKUP', 'MANUAL');

-- AlterTable
ALTER TABLE "Checkup" ADD COLUMN     "customerId" INTEGER,
ADD COLUMN     "customerLink" "CustomerLinkType";

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "createdById" INTEGER,
ADD COLUMN     "mergedIntoId" INTEGER,
ADD COLUMN     "nameKey" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "source" "CustomerSource" NOT NULL DEFAULT 'CARI',
ALTER COLUMN "importKey" DROP NOT NULL;

-- AlterTable
ALTER TABLE "SalesVisit" ADD COLUMN     "customerId" INTEGER,
ADD COLUMN     "customerLink" "CustomerLinkType";

-- CreateTable
CREATE TABLE "CustomerContact" (
    "id" SERIAL NOT NULL,
    "customerId" INTEGER NOT NULL,
    "fullName" TEXT NOT NULL,
    "role" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "matchKey" TEXT NOT NULL,
    "sourceType" "ContactSourceType" NOT NULL,
    "sourceId" INTEGER,
    "createdById" INTEGER,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerContact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerContact_customerId_lastSeenAt_idx" ON "CustomerContact"("customerId", "lastSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerContact_customerId_matchKey_key" ON "CustomerContact"("customerId", "matchKey");

-- CreateIndex
CREATE INDEX "Checkup_customerId_idx" ON "Checkup"("customerId");

-- CreateIndex
CREATE INDEX "Customer_nameKey_idx" ON "Customer"("nameKey");

-- CreateIndex
CREATE INDEX "Customer_source_idx" ON "Customer"("source");

-- CreateIndex
CREATE INDEX "SalesVisit_customerId_idx" ON "SalesVisit"("customerId");

-- AddForeignKey
ALTER TABLE "Checkup" ADD CONSTRAINT "Checkup_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesVisit" ADD CONSTRAINT "SalesVisit_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerContact" ADD CONSTRAINT "CustomerContact_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerContact" ADD CONSTRAINT "CustomerContact_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
