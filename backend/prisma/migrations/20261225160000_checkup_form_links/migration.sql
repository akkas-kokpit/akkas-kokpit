-- CreateTable
CREATE TABLE "CheckupFormLink" (
    "id" SERIAL NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "companyName" TEXT,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "checkupId" INTEGER,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckupFormLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CheckupFormLink_tokenHash_key" ON "CheckupFormLink"("tokenHash");

-- CreateIndex
CREATE INDEX "CheckupFormLink_createdById_createdAt_idx" ON "CheckupFormLink"("createdById", "createdAt");

-- AddForeignKey
ALTER TABLE "CheckupFormLink" ADD CONSTRAINT "CheckupFormLink_checkupId_fkey" FOREIGN KEY ("checkupId") REFERENCES "Checkup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckupFormLink" ADD CONSTRAINT "CheckupFormLink_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
