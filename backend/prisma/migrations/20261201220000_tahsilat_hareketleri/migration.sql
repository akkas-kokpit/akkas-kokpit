-- CreateTable
CREATE TABLE "ReceivablePaymentImport" (
    "id" SERIAL NOT NULL,
    "fileName" TEXT NOT NULL,
    "unit" TEXT,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "matched" INTEGER NOT NULL,
    "totalPaid" DECIMAL(16,2) NOT NULL,
    "totalInvoiced" DECIMAL(16,2) NOT NULL,
    "details" JSONB NOT NULL,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReceivablePaymentImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceivableMovement" (
    "id" SERIAL NOT NULL,
    "importId" INTEGER NOT NULL,
    "excelRow" INTEGER NOT NULL,
    "firmRef" TEXT NOT NULL,
    "customerId" INTEGER,
    "title" TEXT NOT NULL,
    "unit" TEXT,
    "unitKey" TEXT NOT NULL DEFAULT '',
    "date" DATE NOT NULL,
    "paid" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "invoiced" DECIMAL(16,2) NOT NULL DEFAULT 0,

    CONSTRAINT "ReceivableMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReceivablePaymentImport_createdAt_idx" ON "ReceivablePaymentImport"("createdAt");
CREATE INDEX "ReceivableMovement_firmRef_date_idx" ON "ReceivableMovement"("firmRef", "date");
CREATE INDEX "ReceivableMovement_unitKey_date_idx" ON "ReceivableMovement"("unitKey", "date");
CREATE INDEX "ReceivableMovement_importId_idx" ON "ReceivableMovement"("importId");

-- AddForeignKey
ALTER TABLE "ReceivablePaymentImport" ADD CONSTRAINT "ReceivablePaymentImport_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReceivableMovement" ADD CONSTRAINT "ReceivableMovement_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ReceivablePaymentImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
