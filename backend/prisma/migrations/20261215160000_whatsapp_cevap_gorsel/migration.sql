-- WhatsApp cevabında görsel / belge: türü, medya kimliği, dosya türü ve adı
ALTER TABLE "ReceivableReply" ADD COLUMN "mediaType" TEXT,
ADD COLUMN "mediaId" TEXT,
ADD COLUMN "mediaMime" TEXT,
ADD COLUMN "mediaName" TEXT;
