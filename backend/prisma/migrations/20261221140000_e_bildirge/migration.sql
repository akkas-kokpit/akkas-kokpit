-- E-Bildirge Hazırlama (DİA)

-- CreateTable
CREATE TABLE "PayrollSgkDocument" (
    "id" SERIAL NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "branch" TEXT,
    "documentType" TEXT NOT NULL,
    "belgeTuru" TEXT NOT NULL,
    "kanunNo" TEXT NOT NULL,
    "rows" JSONB NOT NULL,
    "totals" JSONB NOT NULL,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollSgkDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayrollSgkDocument_year_month_idx" ON "PayrollSgkDocument"("year", "month");

-- AddForeignKey
ALTER TABLE "PayrollSgkDocument" ADD CONSTRAINT "PayrollSgkDocument_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
