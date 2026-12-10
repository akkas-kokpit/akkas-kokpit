-- KİS: grup fotoğrafı ve açıklaması, sessize alma, sabitleme, iletilen mesaj

-- AlterTable
ALTER TABLE "ChatConversation" ADD COLUMN "description" TEXT,
ADD COLUMN "photoStoredName" TEXT;

-- AlterTable
ALTER TABLE "ChatMember" ADD COLUMN "muted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "pinnedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ChatMessage" ADD COLUMN "forwarded" BOOLEAN NOT NULL DEFAULT false;
