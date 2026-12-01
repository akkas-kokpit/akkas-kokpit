-- CreateTable
CREATE TABLE "ReceivableImport" (
    "id" SERIAL NOT NULL,
    "fileName" TEXT NOT NULL,
    "sheetName" TEXT,
    "excelRows" INTEGER NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "matched" INTEGER NOT NULL,
    "debtorCount" INTEGER NOT NULL,
    "totalDebt" DECIMAL(16,2) NOT NULL,
    "withMobile" INTEGER NOT NULL,
    "details" JSONB NOT NULL,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReceivableImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceivableBalance" (
    "id" SERIAL NOT NULL,
    "importId" INTEGER NOT NULL,
    "excelRow" INTEGER NOT NULL,
    "customerId" INTEGER,
    "firmKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "unit" TEXT,
    "code" TEXT,
    "taxNumber" TEXT,
    "phoneRaw" TEXT,
    "mobile" TEXT,
    "balance" DECIMAL(16,2) NOT NULL,
    "overdueAmount" DECIMAL(16,2),
    "dueDate" DATE,
    "overdueDays" INTEGER,

    CONSTRAINT "ReceivableBalance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReceivableImport_createdAt_idx" ON "ReceivableImport"("createdAt");

-- CreateIndex
CREATE INDEX "ReceivableBalance_importId_idx" ON "ReceivableBalance"("importId");

-- CreateIndex
CREATE INDEX "ReceivableBalance_customerId_idx" ON "ReceivableBalance"("customerId");

-- CreateIndex
CREATE INDEX "ReceivableBalance_firmKey_idx" ON "ReceivableBalance"("firmKey");

-- AddForeignKey
ALTER TABLE "ReceivableImport" ADD CONSTRAINT "ReceivableImport_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceivableBalance" ADD CONSTRAINT "ReceivableBalance_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ReceivableImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceivableBalance" ADD CONSTRAINT "ReceivableBalance_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Admin rolüne Cari Borçlar izinleri (Admin'in izinleri kutularla saklanıyor;
-- yeni izin kendiliğinden eklenmez). Muhasebe/tahsilat ekibine Yetkilendirme'den açılır.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'receivables:view' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'receivables:import' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;
