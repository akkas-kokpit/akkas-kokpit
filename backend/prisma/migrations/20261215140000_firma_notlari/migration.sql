-- Cari Borçlar: firmaya serbest not
CREATE TABLE "ReceivableNote" (
    "id" SERIAL NOT NULL,
    "firmId" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "userId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "ReceivableNote_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReceivableNote_firmId_createdAt_idx" ON "ReceivableNote"("firmId", "createdAt");
ALTER TABLE "ReceivableNote" ADD CONSTRAINT "ReceivableNote_firmId_fkey"
  FOREIGN KEY ("firmId") REFERENCES "ReceivableFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceivableNote" ADD CONSTRAINT "ReceivableNote_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
