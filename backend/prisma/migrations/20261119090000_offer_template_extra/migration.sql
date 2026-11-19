-- Teklif şablonlarına "Ek belge" türü (ör. Mail Order formu).
-- Ayrı migration: Postgres yeni enum değerinin aynı işlemde kullanılmasına izin vermiyor.
ALTER TYPE "OfferTemplateKind" ADD VALUE 'EXTRA';
