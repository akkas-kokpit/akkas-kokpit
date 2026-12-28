-- Bordro: SGK teşvik indirimi (06111, 14857). Hazine indiriminden ayrı tutulur.
ALTER TABLE "PayrollSlip" ADD COLUMN "incentiveCode" TEXT;
ALTER TABLE "PayrollSlip" ADD COLUMN "incentiveDiscount" DECIMAL(14,2) NOT NULL DEFAULT 0;
