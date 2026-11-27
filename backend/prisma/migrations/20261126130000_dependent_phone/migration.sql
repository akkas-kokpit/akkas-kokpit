-- Aile (eş/çocuk): TC kimlik no yerine telefon. Eski TC kayıtları silinmez.
ALTER TABLE "Dependent" ADD COLUMN "phone" TEXT;
