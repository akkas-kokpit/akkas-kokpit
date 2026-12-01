-- CreateTable
CREATE TABLE "DisclosureAcknowledgement" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "version" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisclosureAcknowledgement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DisclosureAcknowledgement_userId_idx" ON "DisclosureAcknowledgement"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "DisclosureAcknowledgement_userId_version_key" ON "DisclosureAcknowledgement"("userId", "version");

-- AddForeignKey
ALTER TABLE "DisclosureAcknowledgement" ADD CONSTRAINT "DisclosureAcknowledgement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
