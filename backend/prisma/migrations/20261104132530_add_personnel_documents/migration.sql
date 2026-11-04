-- CreateEnum
CREATE TYPE "PersonnelDocumentType" AS ENUM ('ID_CARD', 'RESIDENCE', 'CRIMINAL_RECORD', 'DIPLOMA', 'HEALTH_REPORT', 'DRIVING_LICENSE', 'SGK_ENTRY', 'CONTRACT', 'CV', 'CERTIFICATE', 'PHOTO', 'OTHER');

-- AlterEnum
ALTER TYPE "SensitiveField" ADD VALUE 'DOCUMENT';

-- AlterTable
ALTER TABLE "SensitiveAccessLog" ADD COLUMN     "documentId" INTEGER;

-- CreateTable
CREATE TABLE "PersonnelDocument" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "type" "PersonnelDocumentType" NOT NULL,
    "title" TEXT,
    "fileName" TEXT NOT NULL,
    "storedName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "validUntil" DATE,
    "uploadedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "PersonnelDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PersonnelDocument_storedName_key" ON "PersonnelDocument"("storedName");

-- CreateIndex
CREATE INDEX "PersonnelDocument_userId_deletedAt_idx" ON "PersonnelDocument"("userId", "deletedAt");

-- CreateIndex
CREATE INDEX "PersonnelDocument_validUntil_idx" ON "PersonnelDocument"("validUntil");

-- AddForeignKey
ALTER TABLE "PersonnelDocument" ADD CONSTRAINT "PersonnelDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PersonnelProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonnelDocument" ADD CONSTRAINT "PersonnelDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
