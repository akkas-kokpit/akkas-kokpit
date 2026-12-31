-- KİS: "Sohbeti sil" (kişiye özel), gruba mesaj sabitleme, @ ile etiketleme, yıldızlı mesajlar
ALTER TABLE "ChatMember" ADD COLUMN     "clearedMessageId" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ChatMessage" ADD COLUMN     "pinnedAt" TIMESTAMP(3);

CREATE TABLE "ChatMention" (
    "id" SERIAL NOT NULL,
    "messageId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,

    CONSTRAINT "ChatMention_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatStarredMessage" (
    "id" SERIAL NOT NULL,
    "messageId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatStarredMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ChatMessage_conversationId_pinnedAt_idx" ON "ChatMessage"("conversationId", "pinnedAt");
CREATE UNIQUE INDEX "ChatMention_messageId_userId_key" ON "ChatMention"("messageId", "userId");
CREATE INDEX "ChatMention_userId_idx" ON "ChatMention"("userId");
CREATE UNIQUE INDEX "ChatStarredMessage_messageId_userId_key" ON "ChatStarredMessage"("messageId", "userId");
CREATE INDEX "ChatStarredMessage_userId_createdAt_idx" ON "ChatStarredMessage"("userId", "createdAt");

ALTER TABLE "ChatMention" ADD CONSTRAINT "ChatMention_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatMention" ADD CONSTRAINT "ChatMention_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatStarredMessage" ADD CONSTRAINT "ChatStarredMessage_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatStarredMessage" ADD CONSTRAINT "ChatStarredMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
