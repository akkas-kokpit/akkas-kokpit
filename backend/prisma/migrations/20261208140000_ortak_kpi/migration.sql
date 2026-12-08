-- Ortak KPI'lar: tüm çalışanlar için 7 kriter, 100 üzerinden ağırlıklı puan

-- AlterTable
ALTER TABLE "PerformanceCompetency" ADD COLUMN "weight" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PerformanceReview" ADD COLUMN "scoreScale" INTEGER NOT NULL DEFAULT 5,
ALTER COLUMN "averageScore" SET DATA TYPE DECIMAL(5,2);

-- Eski yönetici / öz değerlendirme maddeleri bu formlardan çıkar (eski cevaplar karnede kalır).
-- Departmanlar arası ya da departman formunda da sorulmayanlar pasife alınır.
UPDATE "PerformanceCompetency" SET "forManager" = false, "forSelf" = false;
UPDATE "PerformanceCompetency" SET "isActive" = false
WHERE "forPeer" = false AND "forDepartment" = false;

-- Ortak KPI'lar (ağırlıklar toplamı 100)
INSERT INTO "PerformanceCompetency" ("name", "description", "forManager", "forPeer", "forSelf", "forDepartment", "weight", "sortOrder", "updatedAt") VALUES
  ('İş tamamlama oranı', 'Zamanında tamamlanan iş / toplam iş', true, false, true, false, 20, 1, CURRENT_TIMESTAMP),
  ('İş kalitesi', 'Hatalı, eksik veya tekrar yapılan iş oranı (ne kadar az, o kadar iyi)', true, false, true, false, 20, 2, CURRENT_TIMESTAMP),
  ('Verimlilik', 'Harcanan süre / planlanan süre', true, false, true, false, 15, 3, CURRENT_TIMESTAMP),
  ('Sorumluluk ve takip', 'Üstlenilen işlerin takibi ve sonuçlandırılması', true, false, true, false, 15, 4, CURRENT_TIMESTAMP),
  ('Ekip çalışması', 'İş birliği ve departmanlar arası koordinasyon', true, false, true, false, 10, 5, CURRENT_TIMESTAMP),
  ('İnisiyatif ve çözüm üretme', 'Sorunları fark etme ve çözüm geliştirme', true, false, true, false, 10, 6, CURRENT_TIMESTAMP),
  ('Raporlama ve iletişim', 'Günlük / haftalık raporlama, bilgi paylaşımı', true, false, true, false, 10, 7, CURRENT_TIMESTAMP);

-- Henüz gönderilmemiş yönetici / öz formları yeni ölçeğe geçer; eski maddelere girilmiş taslak cevaplar silinir.
-- Gönderilmiş formlar 1-5 ölçeğinde kalır (karnede 100'lük puana çevrilerek gösterilir).
DELETE FROM "PerformanceReviewAnswer" a
USING "PerformanceReview" r
WHERE a."reviewId" = r."id" AND r."status" = 'PENDING' AND r."type" IN ('MANAGER', 'SELF');

UPDATE "PerformanceReview" SET "scoreScale" = 100
WHERE "status" = 'PENDING' AND "type" IN ('MANAGER', 'SELF');
