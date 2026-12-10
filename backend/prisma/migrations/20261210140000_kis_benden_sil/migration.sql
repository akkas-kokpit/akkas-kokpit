-- KİS: "Benden sil" (mesaj yalnızca o kişinin ekranından kalkar)

-- CreateTable
CREATE TABLE "ChatHiddenMessage" (
    "id" SERIAL NOT NULL,
    "messageId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatHiddenMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChatHiddenMessage_userId_idx" ON "ChatHiddenMessage"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ChatHiddenMessage_messageId_userId_key" ON "ChatHiddenMessage"("messageId", "userId");

-- AddForeignKey
ALTER TABLE "ChatHiddenMessage" ADD CONSTRAINT "ChatHiddenMessage_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatHiddenMessage" ADD CONSTRAINT "ChatHiddenMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
