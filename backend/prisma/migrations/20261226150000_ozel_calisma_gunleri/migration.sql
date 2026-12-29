-- CreateEnum
CREATE TYPE "PdksSpecialDayBreakMode" AS ENUM ('NONE', 'NORMAL', 'CUSTOM');

-- CreateTable
CREATE TABLE "PdksSpecialDay" (
    "id" SERIAL NOT NULL,
    "date" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "breakMode" "PdksSpecialDayBreakMode" NOT NULL DEFAULT 'NONE',
    "breakStart" TEXT,
    "breakEnd" TEXT,
    "allTeams" BOOLEAN NOT NULL DEFAULT true,
    "teamIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "note" TEXT,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PdksSpecialDay_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PdksSpecialDay_date_idx" ON "PdksSpecialDay"("date");
