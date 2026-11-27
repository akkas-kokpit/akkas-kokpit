CREATE TYPE "PdksOvertimeStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "PdksOvertimeRequest" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "PdksOvertimeStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" INTEGER,
    "decidedAt" TIMESTAMP(3),
    "sessionId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PdksOvertimeRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PdksOvertimeRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PdksOvertimeRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PdksOvertimeRequest_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "PdksWorkSession"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PdksOvertimeRequest_sessionId_key" ON "PdksOvertimeRequest"("sessionId");
CREATE UNIQUE INDEX "PdksOvertimeRequest_userId_date_key" ON "PdksOvertimeRequest"("userId", "date");
CREATE INDEX "PdksOvertimeRequest_date_status_idx" ON "PdksOvertimeRequest"("date", "status");
