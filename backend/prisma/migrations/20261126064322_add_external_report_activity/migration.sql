-- CreateTable
CREATE TABLE "ExternalReportActivity" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "companyName" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "activityAt" TIMESTAMP(3) NOT NULL,
    "reportDate" DATE NOT NULL,
    "reportId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalReportActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExternalReportActivity_userId_reportDate_reportId_idx" ON "ExternalReportActivity"("userId", "reportDate", "reportId");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalReportActivity_source_sourceId_key" ON "ExternalReportActivity"("source", "sourceId");

-- AddForeignKey
ALTER TABLE "ExternalReportActivity" ADD CONSTRAINT "ExternalReportActivity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalReportActivity" ADD CONSTRAINT "ExternalReportActivity_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "DailyReport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
