-- İSG: uzmanın aylık planını yöneticiye göndermesi ve yöneticinin gördüğü an

-- CreateTable
CREATE TABLE "IsgMonthPlan" (
    "id" SERIAL NOT NULL,
    "expertId" INTEGER NOT NULL,
    "month" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL,
    "submitCount" INTEGER NOT NULL DEFAULT 1,
    "note" TEXT,
    "lastChangeAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IsgMonthPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IsgPlanSeen" (
    "userId" INTEGER NOT NULL,
    "planId" INTEGER NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IsgPlanSeen_pkey" PRIMARY KEY ("userId","planId")
);

-- CreateIndex
CREATE INDEX "IsgMonthPlan_month_idx" ON "IsgMonthPlan"("month");

-- CreateIndex
CREATE UNIQUE INDEX "IsgMonthPlan_expertId_month_key" ON "IsgMonthPlan"("expertId", "month");

-- AddForeignKey
ALTER TABLE "IsgMonthPlan" ADD CONSTRAINT "IsgMonthPlan_expertId_fkey" FOREIGN KEY ("expertId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgPlanSeen" ADD CONSTRAINT "IsgPlanSeen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgPlanSeen" ADD CONSTRAINT "IsgPlanSeen_planId_fkey" FOREIGN KEY ("planId") REFERENCES "IsgMonthPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
