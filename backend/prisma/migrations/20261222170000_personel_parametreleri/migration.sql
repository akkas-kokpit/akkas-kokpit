-- Personel Parametreleri (DİA PER3000/PER3001): bordronun yasal rakamları koddan veritabanına.
-- 2026 GENEL tanımı, koddaki eski değerler ve DİA demo firmasının PER3001 ekranıyla aynı.

ALTER TYPE "AuditModule" ADD VALUE IF NOT EXISTS 'PAYROLL';

CREATE TABLE "PayrollParameterSet" (
    "id" SERIAL NOT NULL,
    "year" INTEGER NOT NULL,
    "companyId" INTEGER,
    "workplaceId" INTEGER,
    "department" TEXT,
    "description" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "values" JSONB NOT NULL,
    "incomeTax" JSONB NOT NULL,
    "insurance" JSONB NOT NULL,
    "notice" JSONB NOT NULL,
    "allowances" JSONB NOT NULL,
    "social" JSONB NOT NULL,
    "createdById" INTEGER,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollParameterSet_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PayrollParameterSet_year_idx" ON "PayrollParameterSet"("year");

ALTER TABLE "PayrollParameterSet" ADD CONSTRAINT "PayrollParameterSet_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "GroupCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PayrollParameterSet" ADD CONSTRAINT "PayrollParameterSet_workplaceId_fkey" FOREIGN KEY ("workplaceId") REFERENCES "PayrollSgkWorkplace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PayrollParameterSet" ADD CONSTRAINT "PayrollParameterSet_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PayrollParameterSet" ADD CONSTRAINT "PayrollParameterSet_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "PayrollParameterSet" ("year", "description", "isActive", "values", "incomeTax", "insurance", "notice", "allowances", "social", "updatedAt")
VALUES (2026, 'GENEL 2026 (yasal parametreler)', true,
  '{"dailyWorkHours": "7.5", "monthDays": "30", "overtimeLimitHours": "90", "hazardClass": "1", "minimumWageH1": "33030.00", "minimumWageH2": "33030.00", "minimumWageUnder16": "33030.00", "stampTaxRate": "0.00759", "employerPaidSickDays": "0", "sgkCeilingH1": "297270.00", "severanceCeilingH1": "64948.77", "holidayOvertimeFactor": "2", "weekendOvertimeFactor": "2.5", "nightOvertimeFactor": "1.5", "overtime1Factor": "1.5", "argeMinimumWageMultiple": "40", "holidayOvertimeAddsToOvertime": true, "shortTermRateFromBranch": false, "sgkCeilingH2": "297270.00", "severanceCeilingH2": "73729.87", "besRate": "3", "yearlyOvertimeLimitHours": "270", "overtimeBy4691": false, "overtime2Factor": "1.5", "weekendAddsToOvertime": true, "nightAddsToOvertime": true, "minimumWageExemptionByArgeDays": false, "treasuryDiscountRate": "2", "treasuryDiscountRateManufacturing": "5"}'::jsonb,
  '[{"label": "1.Grup", "from": "0", "to": "190000", "rate": "15"}, {"label": "2.Grup", "from": "190000", "to": "400000", "rate": "20"}, {"label": "3.Grup", "from": "400000", "to": "1500000", "rate": "27"}, {"label": "4.Grup", "from": "1500000", "to": "5300000", "rate": "35"}, {"label": "5.Grup", "from": "5300000", "to": null, "rate": "40"}]'::jsonb,
  '[{"group": "SIGORTA_YOK", "employeeUnemployment": null, "employerUnemployment": null, "shortTerm": null, "longTermEmployer": null, "longTermEmployee": null, "longTermState": null, "gssEmployer": null, "gssEmployee": null, "gssState": null, "stateIncentive": null}, {"group": "SIGORTALI", "employeeUnemployment": "1", "employerUnemployment": "2", "shortTerm": "2.25", "longTermEmployer": "12", "longTermEmployee": "9", "longTermState": null, "gssEmployer": "7.5", "gssEmployee": "5", "gssState": null, "stateIncentive": null}, {"group": "EMEKLI", "employeeUnemployment": null, "employerUnemployment": null, "shortTerm": "2.25", "longTermEmployer": null, "longTermEmployee": null, "longTermState": null, "gssEmployer": "22.5", "gssEmployee": "7.5", "gssState": null, "stateIncentive": null}, {"group": "STAJYER_CIRAK", "employeeUnemployment": null, "employerUnemployment": null, "shortTerm": null, "longTermEmployer": null, "longTermEmployee": null, "longTermState": null, "gssEmployer": null, "gssEmployee": null, "gssState": null, "stateIncentive": null}, {"group": "YABANCI", "employeeUnemployment": null, "employerUnemployment": null, "shortTerm": null, "longTermEmployer": null, "longTermEmployee": null, "longTermState": null, "gssEmployer": null, "gssEmployee": null, "gssState": null, "stateIncentive": null}, {"group": "DIGER", "employeeUnemployment": null, "employerUnemployment": null, "shortTerm": null, "longTermEmployer": null, "longTermEmployee": null, "longTermState": null, "gssEmployer": null, "gssEmployee": null, "gssState": null, "stateIncentive": null}]'::jsonb,
  '[{"fromMonth": 0, "toMonth": 6, "days": 14}, {"fromMonth": 6, "toMonth": 18, "days": 28}, {"fromMonth": 18, "toMonth": 36, "days": 42}, {"fromMonth": 36, "toMonth": 9999, "days": 56}]'::jsonb,
  '{"agiSelf": "50", "agiSpouse": "10", "agiFirstTwoChildren": "7.5", "agiThirdChild": "10", "agiFourthChild": "5", "disability1": "12000", "disability2": "7000", "disability3": "3000", "educationAllowanceCeiling": "878.49"}'::jsonb,
  '{"mealSgkDaily": "300", "mealGvDaily": "300", "mealDvDaily": "300", "childSgkMonthly": "660.60", "childGvUnderSix": "787.76", "childGvMonthly": "393.88", "familySgkMonthly": "3303", "familyGvMonthly": "3581.14", "besGvPercent": "10", "lifeInsuranceGvPercent": "15", "healthInsuranceGvPercent": "15", "employerHealthInsuranceGvPercent": "15"}'::jsonb,
  CURRENT_TIMESTAMP);
