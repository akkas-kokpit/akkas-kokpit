-- CreateEnum
CREATE TYPE "HazardClass" AS ENUM ('LESS_HAZARDOUS', 'HAZARDOUS', 'VERY_HAZARDOUS');

-- CreateEnum
CREATE TYPE "QualityCertificate" AS ENUM ('ISO_9001', 'ISO_10002', 'ISO_14001', 'ISO_18001', 'ISO_22000', 'ISO_27001', 'HYGIENE', 'HALAL');

-- CreateTable
CREATE TABLE "Checkup" (
    "id" SERIAL NOT NULL,
    "companyName" TEXT NOT NULL,
    "naceCode" TEXT,
    "hazardClass" "HazardClass",
    "address" TEXT,
    "contactPerson" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "employeeCount" INTEGER,
    "engineerCount" INTEGER,
    "kosgebMember" BOOLEAN,
    "kosgebMemberNote" TEXT,
    "kosgebSupport" BOOLEAN,
    "kosgebSupportNote" TEXT,
    "kosgebProject" BOOLEAN,
    "kosgebProjectNote" TEXT,
    "tubitakProject" BOOLEAN,
    "tubitakProjectNote" TEXT,
    "developmentAgencyProject" BOOLEAN,
    "developmentAgencyProjectNote" TEXT,
    "hasDesignRegistration" BOOLEAN,
    "designRegistrationCount" INTEGER,
    "hasPatent" BOOLEAN,
    "patentCount" INTEGER,
    "hasUtilityModel" BOOLEAN,
    "utilityModelCount" INTEGER,
    "legalConsulting" BOOLEAN,
    "legalConsultingNote" TEXT,
    "hasDomesticTrademark" BOOLEAN,
    "domesticTrademarkNote" TEXT,
    "hasForeignTrademark" BOOLEAN,
    "foreignTrademarkNote" TEXT,
    "exports" BOOLEAN,
    "exportsNote" TEXT,
    "exportCountries" TEXT,
    "foreignTradeSupport" BOOLEAN,
    "foreignTradeSupportNote" TEXT,
    "foreignCustomerVisits" BOOLEAN,
    "foreignCustomerVisitsNote" TEXT,
    "fairParticipation" BOOLEAN,
    "fairParticipationNote" TEXT,
    "qualityCertificates" "QualityCertificate"[] DEFAULT ARRAY[]::"QualityCertificate"[],
    "hasCapacityReport" BOOLEAN,
    "capacityReportNote" TEXT,
    "capacityReportExpiresAt" DATE,
    "hasIndustryRegistry" BOOLEAN,
    "industryRegistryNote" TEXT,
    "hasInvestmentIncentive" BOOLEAN,
    "investmentIncentiveNote" TEXT,
    "kitchenHygieneCertificate" BOOLEAN,
    "kitchenHygieneCertificateNote" TEXT,
    "foreignEmployees" BOOLEAN,
    "foreignEmployeesNote" TEXT,
    "kvkCompliance" BOOLEAN,
    "kvkComplianceNote" TEXT,
    "totalAssets" TEXT,
    "annualRevenue" TEXT,
    "insuranceIncentive" BOOLEAN,
    "insuranceIncentiveNote" TEXT,
    "employmentSupport" BOOLEAN,
    "employmentSupportNote" TEXT,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Checkup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Checkup_companyName_idx" ON "Checkup"("companyName");

-- CreateIndex
CREATE INDEX "Checkup_updatedAt_idx" ON "Checkup"("updatedAt");

-- AddForeignKey
ALTER TABLE "Checkup" ADD CONSTRAINT "Checkup_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checkup" ADD CONSTRAINT "Checkup_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
