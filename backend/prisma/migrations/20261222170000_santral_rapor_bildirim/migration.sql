-- Akşam raporunun Koqpit bildirimi (zil): kime gitti, kim gördü
ALTER TABLE "SwitchboardDailyReport" ADD COLUMN "recipientIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN "seenByIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
