-- WhatsApp cevabını kim gördü (firma penceresi açılınca)
CREATE TABLE "ReceivableReplySeen" (
    "id" SERIAL NOT NULL,
    "replyId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReceivableReplySeen_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReceivableReplySeen_replyId_userId_key" ON "ReceivableReplySeen"("replyId", "userId");

ALTER TABLE "ReceivableReplySeen" ADD CONSTRAINT "ReceivableReplySeen_replyId_fkey" FOREIGN KEY ("replyId") REFERENCES "ReceivableReply"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceivableReplySeen" ADD CONSTRAINT "ReceivableReplySeen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
