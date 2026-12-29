-- Kıdem-İhbar: hesaba esas ücretin kaynağı (CARD: ücret kartı, DEMO: demo maaş)
ALTER TABLE "PayrollSeverancePayment" ADD COLUMN "wageSource" TEXT NOT NULL DEFAULT 'CARD';
