-- Cihazların bildirim durumu (izin, kayıt, son hata)
CREATE TABLE "PushDeviceStatus" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "deviceId" TEXT NOT NULL,
    "device" TEXT NOT NULL,
    "iosVersion" TEXT,
    "standalone" BOOLEAN NOT NULL,
    "permission" TEXT NOT NULL,
    "serviceWorker" TEXT NOT NULL,
    "subscribed" BOOLEAN NOT NULL,
    "lastError" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushDeviceStatus_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PushDeviceStatus_userId_deviceId_key" ON "PushDeviceStatus"("userId", "deviceId");
CREATE INDEX "PushDeviceStatus_updatedAt_idx" ON "PushDeviceStatus"("updatedAt");

ALTER TABLE "PushDeviceStatus" ADD CONSTRAINT "PushDeviceStatus_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
