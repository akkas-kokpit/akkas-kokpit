-- WhatsApp alıntıyla yanıt: yanıtlanan mesajın wamid'i
ALTER TABLE "ReceivableMessage" ADD COLUMN "replyTo" TEXT;
ALTER TABLE "ReceivableReply" ADD COLUMN "replyTo" TEXT;
