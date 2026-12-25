-- Yazılım talebinden oluşan görev: talebe bağlantı (Request tablosu değişmez)
ALTER TABLE "WorkTask" ADD COLUMN "requestId" INTEGER;

CREATE UNIQUE INDEX "WorkTask_requestId_key" ON "WorkTask"("requestId");

ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE SET NULL ON UPDATE CASCADE;
