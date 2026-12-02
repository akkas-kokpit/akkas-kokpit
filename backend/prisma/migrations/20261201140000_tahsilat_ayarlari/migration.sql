-- CreateEnum
CREATE TYPE "CollectionMode" AS ENUM ('NORMAL', 'NO_MESSAGE', 'CALL_ONLY');

-- CreateEnum
CREATE TYPE "ReminderKind" AS ENUM ('REMIND', 'PROMISE');

-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('ACTIVE', 'PAID', 'BROKEN', 'CANCELLED');

-- CreateTable
CREATE TABLE "ReceivableFirm" (
    "id" SERIAL NOT NULL,
    "firmRef" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "mode" "CollectionMode" NOT NULL DEFAULT 'NORMAL',
    "modeNote" TEXT,
    "monthlyAmount" DECIMAL(16,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReceivableFirm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceivableReminder" (
    "id" SERIAL NOT NULL,
    "firmId" INTEGER NOT NULL,
    "kind" "ReminderKind" NOT NULL,
    "date" DATE,
    "monthlyDay" INTEGER,
    "note" TEXT,
    "status" "ReminderStatus" NOT NULL DEFAULT 'ACTIVE',
    "balanceAtStart" DECIMAL(16,2) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "closedNote" TEXT,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReceivableReminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceivableFirmLog" (
    "id" SERIAL NOT NULL,
    "firmId" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "userId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReceivableFirmLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceivableRuleSetting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "minAmount" DECIMAL(16,2) NOT NULL DEFAULT 5000,
    "minMonths" INTEGER NOT NULL DEFAULT 3,
    "updatedById" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReceivableRuleSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReceivableFirm_firmRef_key" ON "ReceivableFirm"("firmRef");

-- CreateIndex
CREATE INDEX "ReceivableReminder_firmId_status_idx" ON "ReceivableReminder"("firmId", "status");

-- CreateIndex
CREATE INDEX "ReceivableReminder_status_idx" ON "ReceivableReminder"("status");

-- CreateIndex
CREATE INDEX "ReceivableFirmLog_firmId_createdAt_idx" ON "ReceivableFirmLog"("firmId", "createdAt");

-- AddForeignKey
ALTER TABLE "ReceivableReminder" ADD CONSTRAINT "ReceivableReminder_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "ReceivableFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceivableReminder" ADD CONSTRAINT "ReceivableReminder_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceivableFirmLog" ADD CONSTRAINT "ReceivableFirmLog_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "ReceivableFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceivableFirmLog" ADD CONSTRAINT "ReceivableFirmLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Kural rakamları: 5.000 TL ya da 3 aylık birikim (Cari Borçlar → Kurallar'dan değişir)
INSERT INTO "ReceivableRuleSetting" ("id", "minAmount", "minMonths", "updatedAt")
VALUES (1, 5000, 3, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

-- Admin rolüne tahsilat ayarlarını yönetme izni (Admin'in izinleri kutularla saklanıyor)
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'receivables:manage' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;
