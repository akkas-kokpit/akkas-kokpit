-- AlterEnum
ALTER TYPE "ReminderStatus" ADD VALUE 'SENT';

-- CreateEnum
CREATE TYPE "OutboundStatus" AS ENUM ('SENT', 'DELIVERED', 'READ', 'FAILED');

-- CreateEnum
CREATE TYPE "ReplyAction" AS ENUM ('PAID_CLAIM', 'CALL_ME', 'STATEMENT');

-- AlterTable
ALTER TABLE "ReceivableRuleSetting" ADD COLUMN "resendDays" INTEGER NOT NULL DEFAULT 15;

-- CreateTable
CREATE TABLE "ReceivableMessage" (
    "id" SERIAL NOT NULL,
    "firmId" INTEGER NOT NULL,
    "phone" TEXT NOT NULL,
    "templateName" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "balance" DECIMAL(16,2) NOT NULL,
    "reminderId" INTEGER,
    "wamid" TEXT,
    "status" "OutboundStatus" NOT NULL,
    "error" TEXT,
    "sentById" INTEGER,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),

    CONSTRAINT "ReceivableMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceivableReply" (
    "id" SERIAL NOT NULL,
    "firmId" INTEGER,
    "phone" TEXT NOT NULL,
    "wamid" TEXT NOT NULL,
    "text" TEXT,
    "buttonText" TEXT,
    "action" "ReplyAction",
    "conversationId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handledAt" TIMESTAMP(3),
    "handledById" INTEGER,

    CONSTRAINT "ReceivableReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReceivableMessage_wamid_key" ON "ReceivableMessage"("wamid");

-- CreateIndex
CREATE INDEX "ReceivableMessage_firmId_sentAt_idx" ON "ReceivableMessage"("firmId", "sentAt");

-- CreateIndex
CREATE INDEX "ReceivableMessage_phone_sentAt_idx" ON "ReceivableMessage"("phone", "sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReceivableReply_wamid_key" ON "ReceivableReply"("wamid");

-- CreateIndex
CREATE INDEX "ReceivableReply_firmId_handledAt_idx" ON "ReceivableReply"("firmId", "handledAt");

-- CreateIndex
CREATE INDEX "ReceivableReply_handledAt_idx" ON "ReceivableReply"("handledAt");

-- AddForeignKey
ALTER TABLE "ReceivableMessage" ADD CONSTRAINT "ReceivableMessage_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "ReceivableFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceivableMessage" ADD CONSTRAINT "ReceivableMessage_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceivableReply" ADD CONSTRAINT "ReceivableReply_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "ReceivableFirm"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceivableReply" ADD CONSTRAINT "ReceivableReply_handledById_fkey" FOREIGN KEY ("handledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Admin rolüne WhatsApp gönderme izni (Admin'in izinleri kutularla saklanıyor)
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'receivables:send' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;
