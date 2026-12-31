-- Firma kaydındaki kişiyi silme talebi (onaylanınca kişi silinir)
CREATE TABLE "CustomerContactDeleteRequest" (
    "id" SERIAL NOT NULL,
    "contactId" INTEGER,
    "customerId" INTEGER NOT NULL,
    "firmRef" TEXT NOT NULL,
    "firmTitle" TEXT,
    "contactName" TEXT NOT NULL,
    "contactPhone" TEXT,
    "contactEmail" TEXT,
    "sourceType" "ContactSourceType" NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" INTEGER,
    "decidedById" INTEGER,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerContactDeleteRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CustomerContactDeleteRequest_status_createdAt_idx" ON "CustomerContactDeleteRequest"("status", "createdAt");
CREATE INDEX "CustomerContactDeleteRequest_contactId_idx" ON "CustomerContactDeleteRequest"("contactId");

ALTER TABLE "CustomerContactDeleteRequest" ADD CONSTRAINT "CustomerContactDeleteRequest_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "CustomerContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CustomerContactDeleteRequest" ADD CONSTRAINT "CustomerContactDeleteRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CustomerContactDeleteRequest" ADD CONSTRAINT "CustomerContactDeleteRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
