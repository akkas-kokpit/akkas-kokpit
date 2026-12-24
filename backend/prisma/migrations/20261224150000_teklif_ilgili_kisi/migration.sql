-- Teklif: firmada görüşülen kişi, telefon ve e-posta (isteğe bağlı)
ALTER TABLE "Offer" ADD COLUMN "contactName" TEXT,
ADD COLUMN "contactPhone" TEXT,
ADD COLUMN "contactEmail" TEXT;