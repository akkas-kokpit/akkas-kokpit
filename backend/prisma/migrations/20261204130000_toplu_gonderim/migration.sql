-- Toplu WhatsApp gönderimi arka planda (iş), günlük WhatsApp sınırı
ALTER TABLE "ReceivableRuleSetting" ADD COLUMN "dailyLimit" INTEGER NOT NULL DEFAULT 250;

CREATE TYPE "SendJobStatus" AS ENUM ('RUNNING', 'DONE', 'STOPPED', 'LIMIT', 'FAILED');

CREATE TABLE "ReceivableSendJob" (
    "id" SERIAL NOT NULL,
    "status" "SendJobStatus" NOT NULL DEFAULT 'RUNNING',
    "firmRefs" JSONB NOT NULL,
    "units" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "cursor" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "results" JSONB NOT NULL DEFAULT '[]',
    "stopRequested" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ReceivableSendJob_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReceivableSendJob_status_idx" ON "ReceivableSendJob"("status");

ALTER TABLE "ReceivableSendJob" ADD CONSTRAINT "ReceivableSendJob_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
