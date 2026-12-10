-- Check-Up formu: yatırım teşvik belgesinin yatırım başlangıç ve bitiş tarihleri
ALTER TABLE "Checkup" ADD COLUMN "investmentIncentiveStartDate" DATE;
ALTER TABLE "Checkup" ADD COLUMN "investmentIncentiveEndDate" DATE;
