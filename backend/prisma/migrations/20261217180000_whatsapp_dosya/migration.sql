-- Cari Borçlar: Kokpit'ten WhatsApp ile gönderilen dosya (görsel / belge)
ALTER TABLE "ReceivableMessage" ADD COLUMN "mediaType" TEXT;
ALTER TABLE "ReceivableMessage" ADD COLUMN "mediaMime" TEXT;
ALTER TABLE "ReceivableMessage" ADD COLUMN "mediaName" TEXT;
ALTER TABLE "ReceivableMessage" ADD COLUMN "mediaStoredName" TEXT;
