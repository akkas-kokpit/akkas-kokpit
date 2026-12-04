-- Haftada 2'den fazla geç kalma bildirimi (Erkan Bey + bölüm yöneticisi), uygulama içi
CREATE TABLE "PdksLateNotice" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "weekStart" TEXT NOT NULL,
    "notifiedCount" INTEGER NOT NULL,
    "notifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PdksLateNotice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PdksLateNotice_userId_weekStart_key" ON "PdksLateNotice"("userId", "weekStart");

ALTER TABLE "PdksLateNotice" ADD CONSTRAINT "PdksLateNotice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PdksLateAlert" (
    "id" SERIAL NOT NULL,
    "recipientId" INTEGER NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "weekStart" TEXT NOT NULL,
    "lateCount" INTEGER NOT NULL,
    "days" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3),

    CONSTRAINT "PdksLateAlert_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PdksLateAlert_recipientId_seenAt_idx" ON "PdksLateAlert"("recipientId", "seenAt");

ALTER TABLE "PdksLateAlert" ADD CONSTRAINT "PdksLateAlert_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PdksLateAlert" ADD CONSTRAINT "PdksLateAlert_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
