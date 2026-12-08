-- CreateEnum
CREATE TYPE "SwitchboardCallOutcome" AS ENUM ('CONNECTED', 'CALLBACK', 'HANDLED');

-- AlterEnum
ALTER TYPE "AuditModule" ADD VALUE 'SWITCHBOARD_CALL';

-- CreateTable
CREATE TABLE "SwitchboardCall" (
    "id" SERIAL NOT NULL,
    "calledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "companyName" TEXT,
    "customerId" INTEGER,
    "callerName" TEXT,
    "callerPhone" TEXT,
    "outcome" "SwitchboardCallOutcome" NOT NULL,
    "employeeId" INTEGER,
    "note" TEXT,
    "callbackAt" TIMESTAMP(3),
    "callbackById" INTEGER,
    "callbackNote" TEXT,
    "employeeSeenAt" TIMESTAMP(3),
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SwitchboardCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SwitchboardCall_calledAt_idx" ON "SwitchboardCall"("calledAt");

-- CreateIndex
CREATE INDEX "SwitchboardCall_employeeId_calledAt_idx" ON "SwitchboardCall"("employeeId", "calledAt");

-- CreateIndex
CREATE INDEX "SwitchboardCall_outcome_callbackAt_idx" ON "SwitchboardCall"("outcome", "callbackAt");

-- CreateIndex
CREATE INDEX "SwitchboardCall_customerId_idx" ON "SwitchboardCall"("customerId");

-- AddForeignKey
ALTER TABLE "SwitchboardCall" ADD CONSTRAINT "SwitchboardCall_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwitchboardCall" ADD CONSTRAINT "SwitchboardCall_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwitchboardCall" ADD CONSTRAINT "SwitchboardCall_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwitchboardCall" ADD CONSTRAINT "SwitchboardCall_callbackById_fkey" FOREIGN KEY ("callbackById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
