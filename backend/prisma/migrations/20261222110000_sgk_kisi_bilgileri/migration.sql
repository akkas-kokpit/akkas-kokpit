-- E-Bildirge kişi bilgileri Personel Kartı'ndan ayrı tabloya (PayrollSgkPerson) taşınır;
-- PayrollPersonnelCard eski hâline döner. Rapor belgesi erişim kaydı kendi tablosunda
-- tutulur; SensitiveField'a eklenen SICK_REPORT_FILE geri alınır.

-- CreateTable
CREATE TABLE "PayrollSgkPerson" (
    "userId" INTEGER NOT NULL,
    "workplaceId" INTEGER,
    "belgeTuru" TEXT,
    "kanunNo" TEXT,
    "professionCode" TEXT,
    "updatedById" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollSgkPerson_pkey" PRIMARY KEY ("userId")
);

-- Karttaki değerleri taşı
INSERT INTO "PayrollSgkPerson" ("userId", "workplaceId", "belgeTuru", "kanunNo", "professionCode", "updatedById", "updatedAt")
SELECT "userId", "sgkWorkplaceId", "sgkBelgeTuru", "sgkKanunNo", "professionCode", "updatedById", CURRENT_TIMESTAMP
FROM "PayrollPersonnelCard"
WHERE "sgkWorkplaceId" IS NOT NULL OR "sgkBelgeTuru" IS NOT NULL OR "sgkKanunNo" IS NOT NULL OR "professionCode" IS NOT NULL;

-- CreateIndex
CREATE INDEX "PayrollSgkPerson_workplaceId_idx" ON "PayrollSgkPerson"("workplaceId");

-- AddForeignKey
ALTER TABLE "PayrollSgkPerson" ADD CONSTRAINT "PayrollSgkPerson_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PayrollSgkPerson" ADD CONSTRAINT "PayrollSgkPerson_workplaceId_fkey" FOREIGN KEY ("workplaceId") REFERENCES "PayrollSgkWorkplace"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PayrollSgkPerson" ADD CONSTRAINT "PayrollSgkPerson_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Personel Kartı eski hâline
ALTER TABLE "PayrollPersonnelCard" DROP CONSTRAINT "PayrollPersonnelCard_sgkWorkplaceId_fkey";
DROP INDEX "PayrollPersonnelCard_sgkWorkplaceId_idx";
ALTER TABLE "PayrollPersonnelCard" DROP COLUMN "sgkWorkplaceId",
DROP COLUMN "sgkBelgeTuru",
DROP COLUMN "sgkKanunNo",
DROP COLUMN "professionCode";

-- CreateTable
CREATE TABLE "PayrollSickReportFileLog" (
    "id" SERIAL NOT NULL,
    "fileId" INTEGER NOT NULL,
    "reportId" INTEGER,
    "targetUserId" INTEGER NOT NULL,
    "viewerId" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "fileName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollSickReportFileLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PayrollSickReportFileLog_targetUserId_idx" ON "PayrollSickReportFileLog"("targetUserId");
CREATE INDEX "PayrollSickReportFileLog_fileId_idx" ON "PayrollSickReportFileLog"("fileId");

-- Eski kayıtları taşı (VIEW, CLEAR → DELETE)
INSERT INTO "PayrollSickReportFileLog" ("fileId", "reportId", "targetUserId", "viewerId", "action", "fileName", "createdAt")
SELECT l."documentId", f."reportId", l."targetUserId", l."viewerId",
       CASE WHEN l."action"::text = 'CLEAR' THEN 'DELETE' ELSE l."action"::text END, f."fileName", l."createdAt"
FROM "SensitiveAccessLog" l
LEFT JOIN "PayrollSickReportFile" f ON f."id" = l."documentId"
WHERE l."field"::text = 'SICK_REPORT_FILE' AND l."documentId" IS NOT NULL;

DELETE FROM "SensitiveAccessLog" WHERE "field"::text = 'SICK_REPORT_FILE';

-- SICK_REPORT_FILE değerini kaldır (PostgreSQL'de enum değeri silinemez: tür yeniden kurulur)
ALTER TYPE "SensitiveField" RENAME TO "SensitiveField_old";
CREATE TYPE "SensitiveField" AS ENUM ('GMAIL_PASSWORD', 'TC_NO', 'IBAN', 'DEPENDENT_TC_NO', 'DOCUMENT', 'OUTLOOK_PASSWORD');
ALTER TABLE "SensitiveAccessLog" ALTER COLUMN "field" TYPE "SensitiveField" USING ("field"::text::"SensitiveField");
DROP TYPE "SensitiveField_old";
