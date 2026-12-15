-- Yazılım talepleri: yeni yanıt bildirimi (kişinin talebi en son açtığı zaman)

-- CreateTable
CREATE TABLE "RequestRead" (
    "requestId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestRead_pkey" PRIMARY KEY ("requestId","userId")
);

-- CreateIndex
CREATE INDEX "RequestRead_userId_idx" ON "RequestRead"("userId");

-- AddForeignKey
ALTER TABLE "RequestRead" ADD CONSTRAINT "RequestRead_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestRead" ADD CONSTRAINT "RequestRead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Mevcut yanıtlar "yeni" sayılmasın: talebin ilgilileri bugüne kadar okumuş kabul edilir
INSERT INTO "RequestRead" ("requestId", "userId", "lastSeenAt")
SELECT r."id", r."requesterId", CURRENT_TIMESTAMP FROM "Request" r
UNION
SELECT r."id", r."assigneeId", CURRENT_TIMESTAMP FROM "Request" r WHERE r."assigneeId" IS NOT NULL
UNION
SELECT f."requestId", f."userId", CURRENT_TIMESTAMP FROM "RequestFollower" f
ON CONFLICT DO NOTHING;
