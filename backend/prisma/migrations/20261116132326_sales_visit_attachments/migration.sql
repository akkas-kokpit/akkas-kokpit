-- CreateTable
CREATE TABLE "SalesVisitAttachment" (
    "id" SERIAL NOT NULL,
    "visitId" INTEGER NOT NULL,
    "fileName" TEXT NOT NULL,
    "storedName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploadedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesVisitAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalesVisitAttachment_storedName_key" ON "SalesVisitAttachment"("storedName");

-- CreateIndex
CREATE INDEX "SalesVisitAttachment_visitId_idx" ON "SalesVisitAttachment"("visitId");

-- AddForeignKey
ALTER TABLE "SalesVisitAttachment" ADD CONSTRAINT "SalesVisitAttachment_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "SalesVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesVisitAttachment" ADD CONSTRAINT "SalesVisitAttachment_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
