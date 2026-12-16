-- Mesai / vardiya tarihçesi: saat değişikliği o günden itibaren geçerli, geçmiş günler eski saatle
CREATE TABLE "PdksShiftHistory" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "effectiveFrom" TEXT NOT NULL,
    "shiftName" TEXT,
    "shiftStartTime" TEXT,
    "shiftEndTime" TEXT,
    "shiftDailyMinutes" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PdksShiftHistory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PdksShiftHistory_userId_effectiveFrom_key" ON "PdksShiftHistory"("userId", "effectiveFrom");

ALTER TABLE "PdksShiftHistory" ADD CONSTRAINT "PdksShiftHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
