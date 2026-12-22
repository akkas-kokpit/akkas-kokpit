-- Kıdem, İhbar Tazminatı Fişleri (DİA PER1030): yeni tablo, başka tabloya dokunmaz.

CREATE TABLE "PayrollSeverancePayment" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "monthlyGross" DECIMAL(14,2) NOT NULL,
    "otherPayments" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cumulativeTaxBase" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "unpaidLeaveDays" INTEGER NOT NULL DEFAULT 0,
    "extraDays" INTEGER NOT NULL DEFAULT 0,
    "includeNotice" BOOLEAN NOT NULL,
    "includeSeverance" BOOLEAN NOT NULL,
    "ledgerDate" DATE,
    "accountingDate" DATE,
    "muhsgkPeriod" TEXT NOT NULL DEFAULT 'EXIT',
    "includeInMuhsgk" BOOLEAN NOT NULL DEFAULT true,
    "totalDays" INTEGER NOT NULL,
    "noticeDays" INTEGER NOT NULL,
    "severanceBase" DECIMAL(14,2) NOT NULL,
    "severanceGross" DECIMAL(14,2) NOT NULL,
    "severanceStampTax" DECIMAL(14,2) NOT NULL,
    "severanceNet" DECIMAL(14,2) NOT NULL,
    "noticeGross" DECIMAL(14,2) NOT NULL,
    "noticeIncomeTax" DECIMAL(14,2) NOT NULL,
    "noticeStampTax" DECIMAL(14,2) NOT NULL,
    "noticeNet" DECIMAL(14,2) NOT NULL,
    "createdById" INTEGER,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollSeverancePayment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PayrollSeverancePayment_userId_idx" ON "PayrollSeverancePayment"("userId");
CREATE INDEX "PayrollSeverancePayment_endDate_idx" ON "PayrollSeverancePayment"("endDate");

ALTER TABLE "PayrollSeverancePayment" ADD CONSTRAINT "PayrollSeverancePayment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PayrollSeverancePayment" ADD CONSTRAINT "PayrollSeverancePayment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PayrollSeverancePayment" ADD CONSTRAINT "PayrollSeverancePayment_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
