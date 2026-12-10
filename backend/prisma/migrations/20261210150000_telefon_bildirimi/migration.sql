-- Telefon bildirimi (Web Push) abonelikleri ve günlük rapor hatırlatmaları
CREATE TABLE "PushSubscription" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DailyReportReminder" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "reportDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "devices" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyReportReminder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DailyReportReminder_userId_reportDate_key" ON "DailyReportReminder"("userId", "reportDate");
CREATE INDEX "DailyReportReminder_reportDate_idx" ON "DailyReportReminder"("reportDate");

ALTER TABLE "DailyReportReminder" ADD CONSTRAINT "DailyReportReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
