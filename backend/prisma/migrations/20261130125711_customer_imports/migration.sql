-- CreateTable
CREATE TABLE "CustomerImport" (
    "id" SERIAL NOT NULL,
    "fileName" TEXT NOT NULL,
    "sheetName" TEXT,
    "excelRows" INTEGER NOT NULL,
    "created" INTEGER NOT NULL,
    "updated" INTEGER NOT NULL,
    "addedUnits" INTEGER NOT NULL,
    "reactivated" INTEGER NOT NULL,
    "unchanged" INTEGER NOT NULL,
    "mergedUserFirms" INTEGER NOT NULL,
    "details" JSONB NOT NULL,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerImport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerImport_createdAt_idx" ON "CustomerImport"("createdAt");

-- AddForeignKey
ALTER TABLE "CustomerImport" ADD CONSTRAINT "CustomerImport_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
