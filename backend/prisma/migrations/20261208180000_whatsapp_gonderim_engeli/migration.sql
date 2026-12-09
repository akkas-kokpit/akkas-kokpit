-- Meta gönderimi durdurduğunda (şablon durduruldu / spam koruması / hesap kısıtlaması)
CREATE TABLE "ReceivableSendBlock" (
    "id" SERIAL NOT NULL,
    "template" TEXT,
    "code" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clearedAt" TIMESTAMP(3),
    "clearedById" INTEGER,

    CONSTRAINT "ReceivableSendBlock_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReceivableSendBlock_until_idx" ON "ReceivableSendBlock"("until");
