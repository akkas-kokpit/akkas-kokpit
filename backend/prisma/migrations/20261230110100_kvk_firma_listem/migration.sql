-- Akkaş KVK Takvim: uzmanın firma listesi. Yalnız yeni tablo.

-- CreateTable
CREATE TABLE "KvkListedFirm" (
    "userId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KvkListedFirm_pkey" PRIMARY KEY ("userId","customerId")
);

-- CreateIndex
CREATE INDEX "KvkListedFirm_customerId_idx" ON "KvkListedFirm"("customerId");

-- AddForeignKey
ALTER TABLE "KvkListedFirm" ADD CONSTRAINT "KvkListedFirm_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KvkListedFirm" ADD CONSTRAINT "KvkListedFirm_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
