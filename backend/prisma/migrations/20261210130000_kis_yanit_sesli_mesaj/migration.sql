-- KİS: mesaja yanıt verme ve sesli mesaj

-- AlterTable
ALTER TABLE "ChatMessage" ADD COLUMN "replyToId" INTEGER;

-- AlterTable
ALTER TABLE "ChatAttachment" ADD COLUMN "isVoice" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "durationSec" INTEGER;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "ChatMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
